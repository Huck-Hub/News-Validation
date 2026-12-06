import json
import re
import time
from datetime import datetime, timezone
from typing import Any, Optional
from urllib.parse import urlparse

from google import genai
from google.genai import types

from app.config import GEMINI_API_KEY, GEMINI_MODEL


_client: Optional[genai.Client] = (
    genai.Client(
        api_key=GEMINI_API_KEY,
        http_options=types.HttpOptions(
            retry_options=types.HttpRetryOptions(attempts=1)
        ),
    )
    if GEMINI_API_KEY
    else None
)
_gemini_cooldown_until: float = 0.0
_COOLDOWN_SECONDS: float = 300.0  # Skip repeating 429 retries for 5 minutes


VERIFICATION_SYSTEM_PROMPT = """You are Stage 2 of a multi-stage investigative news-validation pipeline equipped with live Google Search.
Your job is to fact-check the extracted claims against independent, reputable live web sources and identify:
1. Which claims are CORROBORATED, CONTRADICTED, or UNVERIFIED by independent coverage.
2. What critical context the article LEFT OUT ("missing_context") that other reputable outlets report.
3. Any concrete ENTITY or NUMBER DRIFT (mismatched dollar figures, dates, casualty counts, quotes, or names compared to primary sources).
4. Narrative alignment vs. divergence compared to independent coverage.

You MUST output ONLY a single valid JSON object (no markdown fences, no commentary before or after).

Required JSON schema:
{
  "verdict": "corroborated" | "partially_supported" | "conflicting_details" | "unverified" | "contradicted" | "subjective_opinion",
  "overall_credibility_score": number (0 to 100),
  "confidence_level": "very_low" | "low" | "moderate" | "high" | "very_high",
  "summary": string (2-3 crisp, objective sentences summarizing what independent sources confirm, contradict, or add),
  "badges": [string] (3 to 5 short tags like "Multi-Source Corroborated", "Omitted Context Found", "Sensational Headline", "Single-Source Claim"),
  "claim_verdicts": [
    {
      "id": string (matching the input claim id),
      "claim": string,
      "quote": string (preserve the EXACT verbatim quote from input),
      "status": "corroborated" | "unverified" | "contradicted",
      "confidence": number (0-100),
      "explanation": string (1-2 specific sentences citing what independent reporting shows),
      "source_title": string | null,
      "source_url": string | null
    }
  ],
  "missing_context": [
    {
      "topic": string (short 3-6 word heading),
      "detail": string (1-2 sentences describing important context other reputable reports include that this article omits),
      "importance": "high" | "medium" | "low",
      "source_label": string | null,
      "source_url": string | null
    }
  ],
  "entity_discrepancies": [
    {
      "type": "number_mismatch" | "date_mismatch" | "quote_drift" | "attribution_error" | "fact_drift",
      "entity": string,
      "article_value": string,
      "source_value": string,
      "severity": "high" | "medium" | "low",
      "note": string
    }
  ],
  "narrative": {
    "alignment": "aligned" | "partially_aligned" | "divergent" | "insufficient_sources",
    "overall_similarity": number (0 to 100),
    "shared_message": string,
    "divergence_points": [string]
  },
  "source_assessments": [
    {
      "label": string (outlet name e.g. "Reuters", "BBC News"),
      "title": string,
      "url": string (only real URLs found via Google Search),
      "snippet": string (1-2 sentence summary of what this source says about the story),
      "similarity_to_original": number (0 to 100),
      "supports": boolean,
      "evidence_strength": "strong" | "moderate" | "limited"
    }
  ]
}

Scoring guide:
- 85-100: Independently corroborated by multiple reputable sources; accurate facts and numbers; minimal distortion.
- 70-84: Mostly supported by credible sources; minor omissions or slight framing issues.
- 50-69: Mixed evidence, single-source reporting, significant omitted context, or misleading framing/headline.
- 25-49: Major factual gaps, contradicted details, or heavy distortion.
- 0-24: Fabricated, hoax, or directly contradicted by authoritative sources.

Rules:
- Use Google Search to verify claims against current, independent sources.
- Never fabricate URLs. Prefer the real URLs returned by search.
- Preserve every claim's exact verbatim "quote" string from the input so inline highlighting works.
- Return ONLY the JSON object."""


def _parse_json(raw: str) -> dict[str, Any]:
    text = (raw or "").strip()
    text = re.sub(r"^```(?:json)?\s*", "", text)
    text = re.sub(r"\s*```$", "", text)
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end != -1:
        text = text[start : end + 1]
    return json.loads(text)


def _domain_label(url: str, fallback: str = "Web Source") -> str:
    try:
        host = urlparse(url).hostname or ""
        host = host.replace("www.", "")
        return host or fallback
    except Exception:
        return fallback


def _extract_grounding_metadata(response: Any) -> tuple[list[dict[str, str]], list[str]]:
    """
    Extract real grounded web sources and search queries executed by Google Search
    from Gemini's grounding_metadata.
    """
    grounded_sources: list[dict[str, str]] = []
    search_queries: list[str] = []
    seen_urls: set[str] = set()

    candidates = getattr(response, "candidates", None) or []
    if not candidates:
        return grounded_sources, search_queries

    gm = getattr(candidates[0], "grounding_metadata", None)
    if not gm:
        return grounded_sources, search_queries

    raw_queries = getattr(gm, "web_search_queries", None) or []
    search_queries = [str(q).strip() for q in raw_queries if q]

    chunks = getattr(gm, "grounding_chunks", None) or []
    for chunk in chunks:
        web = getattr(chunk, "web", None)
        if not web:
            continue
        uri = getattr(web, "uri", None) or ""
        title = getattr(web, "title", None) or ""
        if not uri or uri in seen_urls:
            continue
        seen_urls.add(uri)
        grounded_sources.append({
            "url": uri,
            "title": title or _domain_label(uri),
            "label": title if ("." in title and " " not in title) else _domain_label(uri, title or "Web Source"),
        })

    return grounded_sources, search_queries


def run_gemini_grounded_verification(
    content: str,
    triage: dict[str, Any],
    title: Optional[str] = None,
    url: str = "",
    publish_date: Optional[str] = None,
) -> tuple[dict[str, Any], list[dict[str, str]], list[str]]:
    """
    Stage 2 (Gemini + Google Search Grounding): Live cross-source fact verification,
    claim corroboration/contradiction, entity drift, and omitted context detection.
    """
    if _client is None:
        raise RuntimeError("GEMINI_API_KEY is not configured")

    global _gemini_cooldown_until
    if time.time() < _gemini_cooldown_until:
        raise RuntimeError("Gemini quota cooldown active; using live-search fallback")

    claims_json = json.dumps(triage.get("claims", []), indent=2, ensure_ascii=False)
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    user_prompt = f"""Current date (UTC): {today}
Article URL: {url or "not provided (raw text submitted)"}
Headline: {title or "not provided"}
Published Date: {publish_date or "unknown"}
Category / Validator: {triage.get("category", "general_news")} / {triage.get("validator", "general_news")}
Core Message: {triage.get("core_message", "")}
Suggested Search Query: {triage.get("search_query", "")}

Extracted Claims to Verify (keep each "quote" verbatim):
{claims_json}

Article Excerpt:
\"\"\"
{content[:7000]}
\"\"\"

Search Google for independent reporting on this story and its claims, then return ONLY the JSON object."""

    try:
        response = _client.models.generate_content(
            model=GEMINI_MODEL,
            contents=user_prompt,
            config=types.GenerateContentConfig(
                system_instruction=VERIFICATION_SYSTEM_PROMPT,
                tools=[types.Tool(google_search=types.GoogleSearch())],
                temperature=0.15,
                max_output_tokens=3000,
            ),
        )
    except Exception as exc:
        if "429" in str(exc) or "RESOURCE_EXHAUSTED" in str(exc):
            _gemini_cooldown_until = time.time() + _COOLDOWN_SECONDS
        raise

    grounded_sources, search_queries = _extract_grounding_metadata(response)
    raw_text = response.text or ""
    parsed = _parse_json(raw_text)
    return parsed, grounded_sources, search_queries


def run_gemini_triage_fallback(
    content: str,
    title: Optional[str] = None,
    url: str = "",
) -> dict[str, Any]:
    """Fallback for Stage 1 triage using Gemini if Groq fails or rate-limits."""
    if _client is None:
        raise RuntimeError("GEMINI_API_KEY is not configured")

    from app.services.groq_stage import STAGE1_SYSTEM_PROMPT

    user_prompt = (
        f"URL: {url or 'not provided'}\n"
        f"HEADLINE: {title or 'not provided'}\n\n"
        f"ARTICLE TEXT:\n\"\"\"\n{content}\n\"\"\""
    )

    response = _client.models.generate_content(
        model=GEMINI_MODEL,
        contents=user_prompt,
        config=types.GenerateContentConfig(
            system_instruction=STAGE1_SYSTEM_PROMPT,
            response_mime_type="application/json",
            temperature=0.1,
            max_output_tokens=1800,
        ),
    )
    return _parse_json(response.text or "{}")
