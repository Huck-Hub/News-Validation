from datetime import datetime, timezone
import re
import uuid
from typing import Any, Optional
from urllib.parse import urlparse

from fastapi import HTTPException

from app.config import CACHE_TTL_SECONDS, GEMINI_MODEL, GROQ_MODEL
from app.schemas import (
    Category,
    ClaimComparison,
    ClaimMatch,
    EntityConsistency,
    EntityDiscrepancy,
    EvidenceSource,
    HeadlineCheck,
    KeySignal,
    MissingContextItem,
    NarrativeDetails,
    OriginalArticle,
    ProgressStep,
    PublicationTimeline,
    ValidationDetails,
    ValidationResponse,
    XRayHighlight,
)
from app.services.cache import validation_cache
from app.services.db import mongo_store
from app.services.extractor import ExtractedArticle
from app.services.gemini_stage import (
    run_gemini_grounded_verification,
    run_gemini_triage_fallback,
)
from app.services.groq_stage import (
    run_groq_fallback_verification,
    run_groq_triage,
)
from app.services.web_search import search_google_news_rss


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _clamp_int(val: Any, low: int = 0, high: int = 100, default: int = 50) -> int:
    try:
        n = int(round(float(val)))
        return max(low, min(high, n))
    except (TypeError, ValueError):
        return default


def _normalize_ws(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def _match_verbatim_quote(quote: str, source_text: str) -> Optional[str]:
    """
    Verify that a highlight quote actually appears in the article text
    (whitespace- and smart-quote-tolerant) and return the clean substring.
    """
    if not quote or not source_text:
        return None

    clean_quote = _normalize_ws(quote).strip("\"'“”‘’ ")
    if len(clean_quote) < 16:
        return None

    # Direct case-insensitive substring check on normalized whitespace
    norm_source = _normalize_ws(source_text)
    idx = norm_source.lower().find(clean_quote.lower())
    if idx != -1:
        return norm_source[idx : idx + len(clean_quote)]

    # Try matching first 60% of quote (handles occasional trailing punctuation drift)
    words = clean_quote.split()
    if len(words) >= 6:
        shorter = " ".join(words[: max(6, int(len(words) * 0.75))])
        idx = norm_source.lower().find(shorter.lower())
        if idx != -1:
            return norm_source[idx : idx + len(shorter)]

    return None


def _host_from_url(url: str) -> str:
    try:
        return (urlparse(url).hostname or "").lower().replace("www.", "")
    except Exception:
        return ""


def _build_sources(
    verification: dict[str, Any],
    grounded_sources: list[dict[str, str]],
    original_url: str,
) -> list[EvidenceSource]:
    orig_host = _host_from_url(original_url)
    results: list[EvidenceSource] = []
    seen_keys: set[str] = set()

    # Map grounded chunks by domain/title so we can enrich assessments with real URLs
    grounded_by_key: dict[str, dict[str, str]] = {}
    for g in grounded_sources:
        label_key = (g.get("label") or "").lower()
        title_key = (g.get("title") or "").lower()
        if label_key:
            grounded_by_key[label_key] = g
        if title_key:
            grounded_by_key[title_key] = g

    assessments = verification.get("source_assessments") or []
    for item in assessments:
        if not isinstance(item, dict):
            continue
        url = (item.get("url") or "").strip()
        label = (item.get("label") or "").strip()
        title = (item.get("title") or label or "").strip()
        snippet = (item.get("snippet") or "").strip()

        # Prefer real grounded URL if model omitted or returned a non-http placeholder
        if not url.startswith(("http://", "https://")):
            matched_g = grounded_by_key.get(label.lower()) or grounded_by_key.get(title.lower())
            if matched_g:
                url = matched_g["url"]

        if not url.startswith(("http://", "https://")):
            continue

        host = _host_from_url(url)
        if orig_host and host and host == orig_host:
            continue

        dedupe_key = (host + "|" + title.lower()[:40]) if host else url
        if dedupe_key in seen_keys:
            continue
        seen_keys.add(dedupe_key)

        sim = item.get("similarity_to_original")
        sim_val: Optional[float] = None
        if sim is not None:
            try:
                f = float(sim)
                sim_val = round(f * 100, 1) if 0 < f <= 1.0 else round(max(0.0, min(100.0, f)), 1)
            except (TypeError, ValueError):
                sim_val = None

        results.append(
            EvidenceSource(
                label=label or host or "Web Source",
                source=url,
                title=title or label or host,
                snippet=snippet or None,
                similarity_to_original=sim_val,
                supports=item.get("supports"),
                fetch_status="grounded_search",
                evidence_strength=str(item.get("evidence_strength") or "strong"),
                extraction_method="google_search_grounding",
            )
        )

    # Append any additional real Google Search grounded sources not already listed
    for g in grounded_sources:
        url = g["url"]
        title = g["title"]
        label = g["label"]
        host = _host_from_url(url)
        if orig_host and (host == orig_host or title.lower().replace("www.", "") == orig_host):
            continue
        if any(s.source == url or (s.label.lower() == label.lower()) for s in results):
            continue
        if len(results) >= 6:
            break
        results.append(
            EvidenceSource(
                label=label,
                source=url,
                title=title,
                snippet="Referenced via live Google Search grounding during claim verification.",
                similarity_to_original=None,
                supports=None,
                fetch_status="grounded_search",
                evidence_strength="moderate",
                extraction_method="google_search_grounding",
            )
        )

    return results[:6]


def _build_xray_highlights(
    source_text: str,
    triage: dict[str, Any],
    claim_verdicts: list[dict[str, Any]],
) -> list[XRayHighlight]:
    highlights: list[XRayHighlight] = []
    used_quotes: list[str] = []

    def _is_overlapping(candidate: str) -> bool:
        c_low = candidate.lower()
        for existing in used_quotes:
            e_low = existing.lower()
            if c_low in e_low or e_low in c_low:
                return True
        return False

    # Map triage quotes by claim id as fallback in case stage 2 altered a quote
    triage_quotes = {
        str(c.get("id")): str(c.get("quote") or "")
        for c in (triage.get("claims") or [])
        if isinstance(c, dict)
    }

    label_map = {
        "corroborated": "Corroborated",
        "contradicted": "Contradicted",
        "unverified": "Unverified Claim",
        "framing": "Loaded Framing",
    }

    # 1. Fact-checked claim highlights
    for idx, cv in enumerate(claim_verdicts, start=1):
        if not isinstance(cv, dict):
            continue
        raw_status = str(cv.get("status") or "unverified").lower()
        status = raw_status if raw_status in ("corroborated", "contradicted", "unverified") else "unverified"

        cid = str(cv.get("id") or f"claim_{idx}")
        raw_quote = str(cv.get("quote") or triage_quotes.get(cid) or "")
        matched = _match_verbatim_quote(raw_quote, source_text)
        if not matched and cid in triage_quotes:
            matched = _match_verbatim_quote(triage_quotes[cid], source_text)
        if not matched or _is_overlapping(matched):
            continue

        used_quotes.append(matched)
        highlights.append(
            XRayHighlight(
                id=f"xray-{cid}",
                quote=matched,
                status=status,  # type: ignore[arg-type]
                label=label_map[status],
                explanation=str(cv.get("explanation") or cv.get("claim") or ""),
                confidence=_clamp_int(cv.get("confidence"), 0, 100, 75),
                source_title=cv.get("source_title"),
                source_url=cv.get("source_url") if str(cv.get("source_url") or "").startswith("http") else None,
            )
        )

    # 2. Loaded framing highlights from Stage 1 (Groq)
    for idx, fh in enumerate(triage.get("framing_highlights") or [], start=1):
        if not isinstance(fh, dict):
            continue
        matched = _match_verbatim_quote(str(fh.get("quote") or ""), source_text)
        if not matched or _is_overlapping(matched):
            continue
        used_quotes.append(matched)
        highlights.append(
            XRayHighlight(
                id=f"xray-framing-{idx}",
                quote=matched,
                status="framing",
                label="Loaded Framing",
                explanation=str(fh.get("explanation") or "Uses emotionally loaded or sensational phrasing."),
                confidence=78,
            )
        )

    return highlights[:8]


def _score_level(value: float, good_min: float = 75, warn_min: float = 45) -> str:
    if value >= good_min:
        return "good"
    if value >= warn_min:
        return "warning"
    return "bad"


def run_validation_pipeline(
    article: ExtractedArticle,
    url: str = "",
    validator_override: Optional[str] = None,
    skip_cache: bool = False,
) -> ValidationResponse:
    cache_kind = "url" if url else "text"
    cache_input = url if url else article.text
    cache_key = validation_cache.make_key(cache_kind, cache_input)

    if not skip_cache:
        cached = validation_cache.get(cache_key) or mongo_store.get_cached(cache_key)
        if cached:
            cached_copy = ValidationResponse.model_validate(cached)
            cached_copy.details.cached = True
            return cached_copy

    progress: list[ProgressStep] = []
    engine_info: dict[str, str] = {}

    # ── Stage 1: Content extraction recorded ──────────────────────────────────
    progress.append(
        ProgressStep(
            step="extracting",
            status="done",
            detail=f"Extracted {article.word_count} words via {article.extraction_method}",
            ts=_now_iso(),
        )
    )

    # ── Stage 2: Fast Triage & Claim Extraction (Groq primary, Gemini fallback)
    triage: dict[str, Any] = {}
    try:
        triage = run_groq_triage(content=article.text, title=article.title, url=url)
        engine_info["stage_1_triage"] = f"groq:{GROQ_MODEL}"
        progress.append(
            ProgressStep(
                step="triage",
                status="done",
                detail=f"Classified as {triage.get('category', 'general_news')} with {len(triage.get('claims', []))} claims via Groq",
                ts=_now_iso(),
            )
        )
    except Exception as groq_exc:
        try:
            triage = run_gemini_triage_fallback(content=article.text, title=article.title, url=url)
            engine_info["stage_1_triage"] = f"gemini-fallback:{GEMINI_MODEL}"
            progress.append(
                ProgressStep(
                    step="triage",
                    status="done",
                    detail=f"Groq unavailable ({type(groq_exc).__name__}); triaged via Gemini fallback",
                    ts=_now_iso(),
                )
            )
        except Exception as gem_exc:
            raise HTTPException(
                status_code=502,
                detail={"error": f"Stage 1 triage failed on both Groq and Gemini: {gem_exc}"},
            )

    primary_query = str(triage.get("search_query") or article.title or "").strip()

    # ── Stage 3: Live Grounded Verification (Gemini + Google Search, Groq fallback)
    grounded_sources: list[dict[str, str]] = []
    search_queries: list[str] = []
    used_live_search = False

    try:
        verification, grounded_sources, search_queries = run_gemini_grounded_verification(
            content=article.text,
            triage=triage,
            title=article.title,
            url=url,
            publish_date=article.publish_date,
        )
        used_live_search = True
        engine_info["stage_2_verification"] = f"gemini-grounded:{GEMINI_MODEL}"
        query_label = search_queries[0] if search_queries else primary_query
        progress.append(
            ProgressStep(
                step="validating",
                status="done",
                detail=f'Query: "{query_label}"' if query_label else "Live Google Search verification completed",
                ts=_now_iso(),
            )
        )
    except Exception as gem_exc:
        # Automatic live-news search fallback (Google News RSS + Groq verifier)
        fallback_queries = [
            q
            for q in [
                primary_query,
                *[str(c.get("search_query") or "") for c in (triage.get("claims") or [])[:2] if isinstance(c, dict)],
            ]
            if q
        ]
        rss_results = search_google_news_rss(fallback_queries, max_results=6)
        grounded_sources = [
            {
                "url": r["url"],
                "title": r["title"],
                "label": r["label"],
            }
            for r in rss_results
        ]
        if rss_results:
            used_live_search = True
            search_queries = fallback_queries[:1]

        try:
            verification = run_groq_fallback_verification(
                content=article.text,
                triage=triage,
                title=article.title,
                url=url,
                live_news_results=rss_results,
            )
            engine_info["stage_2_verification"] = (
                f"groq+news-rss-fallback:{GROQ_MODEL}"
                if rss_results
                else f"groq-ungrounded-fallback:{GROQ_MODEL}"
            )
            query_label = fallback_queries[0] if fallback_queries else ""
            progress.append(
                ProgressStep(
                    step="validating",
                    status="done",
                    detail=(
                        f'Query: "{query_label}" (Gemini quota fallback -> Google News RSS + Groq)'
                        if query_label
                        else f"Gemini unavailable ({type(gem_exc).__name__}); verified via Groq fallback"
                    ),
                    ts=_now_iso(),
                )
            )
        except Exception as fallback_exc:
            raise HTTPException(
                status_code=502,
                detail={"error": f"Verification stage failed: {fallback_exc}"},
            )

    # ── Stage 4: Deterministic Aggregation, Signals & X-Ray Builder ───────────
    claim_verdicts_raw = verification.get("claim_verdicts") or []
    corroborated: list[ClaimMatch] = []
    contradicted: list[ClaimMatch] = []
    unique_claims: list[ClaimMatch] = []

    for cv in claim_verdicts_raw:
        if not isinstance(cv, dict):
            continue
        status = str(cv.get("status") or "unverified").lower()
        match_obj = ClaimMatch(
            claim=str(cv.get("claim") or ""),
            quote=cv.get("quote"),
            source=cv.get("source_title"),
            source_url=cv.get("source_url") if str(cv.get("source_url") or "").startswith("http") else None,
            similarity=_clamp_int(cv.get("confidence"), 0, 100, 70),
            note=str(cv.get("explanation") or ""),
        )
        if status == "corroborated":
            corroborated.append(match_obj)
        elif status == "contradicted":
            contradicted.append(match_obj)
        else:
            unique_claims.append(match_obj)

    total_claims = len(corroborated) + len(contradicted) + len(unique_claims)
    corroboration_pct = (
        round((len(corroborated) / total_claims) * 100) if total_claims > 0 else 50
    )

    sources = _build_sources(verification, grounded_sources, url)

    # Headline check
    raw_hc = triage.get("headline_check") if isinstance(triage.get("headline_check"), dict) else {}
    hc_status = str(raw_hc.get("status") or "unavailable").lower()
    if hc_status not in ("aligned", "exaggerated", "misleading", "unavailable"):
        hc_status = "unavailable"
    headline_check = HeadlineCheck(
        headline=article.title,
        alignment_score=_clamp_int(raw_hc.get("alignment_score"), 0, 100, 80)
        if raw_hc.get("alignment_score") is not None
        else None,
        status=hc_status,  # type: ignore[arg-type]
        explanation=raw_hc.get("explanation"),
    )

    # Missing context ("What They Left Out")
    missing_context: list[MissingContextItem] = []
    for mc in verification.get("missing_context") or []:
        if not isinstance(mc, dict) or not mc.get("detail"):
            continue
        imp = str(mc.get("importance") or "medium").lower()
        if imp not in ("high", "medium", "low"):
            imp = "medium"
        missing_context.append(
            MissingContextItem(
                topic=str(mc.get("topic") or "Additional Context"),
                detail=str(mc.get("detail") or ""),
                importance=imp,  # type: ignore[arg-type]
                source_label=mc.get("source_label"),
                source_url=mc.get("source_url") if str(mc.get("source_url") or "").startswith("http") else None,
            )
        )

    # Entity discrepancies
    discrepancies: list[EntityDiscrepancy] = []
    for d in verification.get("entity_discrepancies") or []:
        if not isinstance(d, dict):
            continue
        discrepancies.append(
            EntityDiscrepancy(
                type=str(d.get("type") or "fact_drift"),
                entity=d.get("entity"),
                article_value=d.get("article_value"),
                source_value=d.get("source_value"),
                severity=str(d.get("severity") or "medium"),
                note=str(d.get("note") or ""),
            )
        )

    # X-Ray inline highlights
    xray_highlights = _build_xray_highlights(article.text, triage, claim_verdicts_raw)

    # Score calibration (blend LLM assessment with deterministic claim/contradiction guardrails)
    llm_score = _clamp_int(verification.get("overall_credibility_score"), 0, 100, 55)
    score = llm_score
    if len(contradicted) >= 2 and score > 45:
        score = min(score, 42)
    elif len(contradicted) == 1 and score > 68:
        score = min(score, 65)
    if not used_live_search:
        score = min(score, 74)  # Cap confidence when ungrounded

    # Verdict
    verdict = str(verification.get("verdict") or "").strip().lower()
    if not verdict:
        if len(contradicted) > 0:
            verdict = "contradicted" if score < 40 else "conflicting_details"
        elif score >= 80:
            verdict = "corroborated"
        elif score >= 55:
            verdict = "partially_supported"
        else:
            verdict = "unverified"

    confidence_level = str(verification.get("confidence_level") or "moderate").lower()
    if not used_live_search and confidence_level in ("high", "very_high"):
        confidence_level = "low"

    # Key Signals (strictly matching SignalCard.tsx fields: key, label, value, level, detail)
    key_signals: list[KeySignal] = [
        KeySignal(
            key="claim_corroboration",
            label="Claim Corroboration",
            value=corroboration_pct,
            level=_score_level(corroboration_pct, 75, 45),  # type: ignore[arg-type]
            detail=(
                f"{len(corroborated)} of {total_claims} extracted claims corroborated by independent sources."
                if total_claims > 0
                else "No concrete checkable factual claims were extracted."
            ),
        ),
        KeySignal(
            key="contradictions",
            label="Contradictions Found",
            value=len(contradicted),
            level="good" if len(contradicted) == 0 else ("warning" if len(contradicted) == 1 else "bad"),
            detail=(
                "No direct factual contradictions detected across checked sources."
                if len(contradicted) == 0
                else f"{len(contradicted)} claim(s) conflicted with independent reporting."
            ),
        ),
        KeySignal(
            key="evidence_sources",
            label="Independent Sources",
            value=f"{len(sources)} found",
            level="good" if len(sources) >= 2 else ("warning" if len(sources) == 1 else "bad"),
            detail=(
                f"Cross-checked against {len(sources)} independent web source(s) via "
                + (
                    "Google Search grounding."
                    if "gemini-grounded" in engine_info.get("stage_2_verification", "")
                    else "live news search."
                )
                if used_live_search
                else "Live web search was unavailable; scored using ungrounded fallback analysis."
            ),
        ),
    ]

    if headline_check.alignment_score is not None:
        key_signals.append(
            KeySignal(
                key="headline_alignment",
                label="Headline Accuracy",
                value=headline_check.alignment_score,
                level=_score_level(headline_check.alignment_score, 75, 50),  # type: ignore[arg-type]
                detail=headline_check.explanation or f"Headline appears {headline_check.status} compared to article body.",
            )
        )
    else:
        framing_count = sum(1 for h in xray_highlights if h.status == "framing")
        key_signals.append(
            KeySignal(
                key="framing_tone",
                label="Writing Tone",
                value=str(triage.get("tone") or "neutral").capitalize(),
                level="good" if framing_count == 0 else ("warning" if framing_count <= 2 else "bad"),
                detail=(
                    "Objective, low-sensationalism tone detected."
                    if framing_count == 0
                    else f"{framing_count} emotionally loaded or speculative phrasing instance(s) flagged."
                ),
            )
        )

    # Badges
    badges = [str(b).strip() for b in (verification.get("badges") or []) if str(b).strip()][:5]
    if not used_live_search and "Ungrounded Fallback" not in badges:
        badges.insert(0, "Ungrounded Fallback")
    if missing_context and not any("context" in b.lower() for b in badges):
        badges.append(f"{len(missing_context)} Omitted Context Note(s)")
    if xray_highlights:
        badges.append(f"{len(xray_highlights)} X-Ray Highlights")

    # Narrative
    raw_narr = verification.get("narrative") if isinstance(verification.get("narrative"), dict) else {}
    narrative = NarrativeDetails(
        verdict=verdict,
        overall_similarity=_clamp_int(raw_narr.get("overall_similarity"), 0, 100, corroboration_pct)
        if raw_narr.get("overall_similarity") is not None
        else corroboration_pct,
        shared_message=raw_narr.get("shared_message") or triage.get("core_message"),
        alignment=raw_narr.get("alignment"),
        divergence_points=[str(x) for x in (raw_narr.get("divergence_points") or []) if x],
    )

    progress.append(
        ProgressStep(
            step="scoring",
            status="done",
            detail=f"Final score {score}/100 ({verdict}) with {len(xray_highlights)} inline X-Ray highlights",
            ts=_now_iso(),
        )
    )

    report_id = uuid.uuid4().hex[:12]
    validator_type = validator_override or str(triage.get("validator") or "general_news")
    response = ValidationResponse(
        status="done",
        validator=validator_type,
        url=url,
        score=score,
        verdict=verdict,
        confidence_level=confidence_level,
        summary=str(verification.get("summary") or triage.get("core_message") or ""),
        badges=badges[:6],
        key_signals=key_signals,
        category=Category(
            category=str(triage.get("category") or "general_news"),
            subcategory=str(triage.get("subcategory") or "general"),
            confidence=float(triage.get("category_confidence") or 0.8),
            subcategory_confidence=float(triage.get("category_confidence") or 0.75),
            method="hybrid_groq_gemini",
            model=f"{GROQ_MODEL} + {GEMINI_MODEL}",
        ),
        source_strategy="hybrid_groq_gemini_grounded" if used_live_search else "groq_fallback",
        details=ValidationDetails(
            report_id=report_id,
            analyzed_at=_now_iso(),
            pipeline_engine=engine_info,
            cached=False,
            original=OriginalArticle(
                source=url or "user_text",
                title=article.title,
                author=article.author,
                publish_date=article.publish_date,
                tone=triage.get("tone"),
                word_count=article.word_count,
                core_message=triage.get("core_message"),
                hedge_analysis={"hedging_level": triage.get("hedging_level")},
            ),
            sources=sources,
            claim_comparison=ClaimComparison(
                summary=f"{len(corroborated)} corroborated, {len(contradicted)} contradicted, {len(unique_claims)} unverified.",
                corroboration_score=corroboration_pct,
                corroborated=corroborated,
                contradicted=contradicted,
                unique=unique_claims,
            ),
            entity_consistency=EntityConsistency(
                discrepancies=discrepancies,
                consistency_score=100 if not discrepancies else max(30, 100 - len(discrepancies) * 20),
                summary=(
                    "No entity or number drift detected across sources."
                    if not discrepancies
                    else f"Detected {len(discrepancies)} factual/numeric discrepancy(ies)."
                ),
            ),
            missing_context=missing_context,
            headline_check=headline_check,
            xray_highlights=xray_highlights,
            publication_timeline=PublicationTimeline(
                summary=f"Article publish date: {article.publish_date}" if article.publish_date else None,
            ),
            narrative=narrative,
            progress=progress,
        ),
        error=None,
    )

    payload_dict = response.model_dump()
    validation_cache.set(cache_key, payload_dict)
    mongo_store.save_validation(
        cache_key=cache_key,
        report_id=report_id,
        payload=payload_dict,
        ttl_seconds=CACHE_TTL_SECONDS,
    )
    return response
