import json
import re
from typing import Any, Optional

from groq import Groq

from app.config import GROQ_API_KEY, GROQ_MODEL


_client: Optional[Groq] = (
    Groq(api_key=GROQ_API_KEY, timeout=25.0, max_retries=1) if GROQ_API_KEY else None
)


STAGE1_SYSTEM_PROMPT = """You are Stage 1 of a multi-stage news verification pipeline (fast triage, framing analysis, and claim extraction).
Analyze the supplied article or text and return ONLY a single valid JSON object (no markdown, no code fences).

Required JSON schema:
{
  "category": "hard_news" | "politics" | "business" | "science_tech" | "health" | "sports" | "entertainment" | "opinion" | "general_news",
  "subcategory": string,
  "category_confidence": number (0.0 to 1.0),
  "validator": "hard_news" | "sports" | "entertainment" | "opinion" | "general_news",
  "tone": "neutral" | "analytical" | "sensational" | "opinionated" | "alarmist" | "promotional",
  "core_message": string (1-2 concise sentences summarizing the central claim),
  "hedging_level": "low" | "moderate" | "high",
  "headline_check": {
    "alignment_score": number (0-100) | null,
    "status": "aligned" | "exaggerated" | "misleading" | "unavailable",
    "explanation": string
  },
  "search_query": string (the single best concise web search query to fact-check the main story),
  "claims": [
    {
      "id": "claim_1",
      "claim": string (concise normalized statement of the factual claim),
      "quote": string (EXACT verbatim substring copied word-for-word from the article body, 8 to 28 words, single sentence or clause, NO ellipses, NO paraphrasing),
      "search_query": string (targeted search query to verify this claim),
      "importance": "high" | "medium"
    }
  ],
  "framing_highlights": [
    {
      "quote": string (EXACT verbatim substring from the article showing loaded/emotional language, clickbait exaggeration, or unattributed sweeping speculation, 6 to 24 words),
      "explanation": string (1 short sentence explaining why this phrasing is loaded or speculative)
    }
  ]
}

Critical rules:
- Extract 3 to 5 concrete, checkable factual claims in "claims" (prioritize statistics, dates, quotes, policy actions, scientific findings, or major events).
- Every "quote" MUST be copied verbatim from the provided text so a browser highlighter can find it directly on the page. Do not alter punctuation or words.
- Keep "framing_highlights" to 0-3 items; only include genuine loaded framing or unsupported hype (return [] if the writing is neutral and objective).
- If no headline is provided, set headline_check.status to "unavailable" and alignment_score to null.
- Return ONLY valid JSON."""


def _parse_json(raw: str) -> dict[str, Any]:
    text = raw.strip()
    text = re.sub(r"^```(?:json)?\s*", "", text)
    text = re.sub(r"\s*```$", "", text)
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end != -1:
        text = text[start : end + 1]
    return json.loads(text)


def run_groq_triage(
    content: str,
    title: Optional[str] = None,
    url: str = "",
) -> dict[str, Any]:
    """
    Stage 1 (Groq): Ultra-fast classification, headline-vs-body check,
    loaded framing detection, and verbatim claim extraction.
    """
    if _client is None:
        raise RuntimeError("GROQ_API_KEY is not configured")

    user_prompt = (
        f"URL: {url or 'not provided'}\n"
        f"HEADLINE: {title or 'not provided'}\n\n"
        f"ARTICLE TEXT:\n\"\"\"\n{content}\n\"\"\""
    )

    response = _client.chat.completions.create(
        model=GROQ_MODEL,
        temperature=0.1,
        max_tokens=1800,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": STAGE1_SYSTEM_PROMPT},
            {"role": "user", "content": user_prompt},
        ],
    )

    raw = response.choices[0].message.content or "{}"
    return _parse_json(raw)


def run_groq_fallback_verification(
    content: str,
    triage: dict[str, Any],
    title: Optional[str] = None,
    url: str = "",
    live_news_results: Optional[list[dict[str, Any]]] = None,
) -> dict[str, Any]:
    """
    Fallback Stage 2 verifier powered by Groq.
    When live_news_results from Google News RSS are supplied, verifies claims
    against those real independent articles (never fabricating URLs).
    """
    if _client is None:
        raise RuntimeError("GROQ_API_KEY is not configured")

    claims_json = json.dumps(triage.get("claims", []), indent=2, ensure_ascii=False)
    live_news = live_news_results or []
    news_block = (
        json.dumps(live_news, indent=2, ensure_ascii=False)
        if live_news
        else "No live external news results returned."
    )

    mode_note = (
        "You have real live independent news search results below from Google News RSS. "
        "Cross-check each claim using BOTH the live news results AND established authoritative factual knowledge: "
        "mark well-established facts or news-confirmed claims as 'corroborated', demonstrably false/hoax/debunked claims as 'contradicted', "
        "and genuinely unconfirmed recent claims as 'unverified'. "
        "ONLY cite URLs that appear verbatim in LIVE INDEPENDENT NEWS RESULTS below; never invent URLs."
        if live_news
        else "You are operating WITHOUT live internet search. Mark well-established facts as 'corroborated', demonstrably false claims as 'contradicted', and recent unconfirmed claims as 'unverified'. Leave source_assessments empty [] and never invent URLs."
    )

    prompt = f"""You are Stage 2 of a multi-stage fact-checking pipeline.
{mode_note}

URL: {url or 'not provided'}
HEADLINE: {title or 'not provided'}
CORE MESSAGE: {triage.get('core_message', '')}

EXTRACTED CLAIMS TO VERIFY (preserve each exact verbatim "quote"):
{claims_json}

LIVE INDEPENDENT NEWS RESULTS:
{news_block}

ARTICLE TEXT:
\"\"\"
{content[:4500]}
\"\"\"

Return ONLY valid JSON matching:
{{
  "verdict": "corroborated" | "partially_supported" | "conflicting_details" | "unverified" | "contradicted" | "subjective_opinion",
  "overall_credibility_score": number (0-100),
  "confidence_level": "very_low" | "low" | "moderate" | "high",
  "summary": string (2-3 crisp objective sentences summarizing findings),
  "badges": [string] (3-5 short tags),
  "claim_verdicts": [
    {{
      "id": string,
      "claim": string,
      "quote": string (EXACT verbatim quote from input),
      "status": "corroborated" | "unverified" | "contradicted",
      "confidence": number (0-100),
      "explanation": string (1-2 specific sentences),
      "source_title": string | null,
      "source_url": string | null
    }}
  ],
  "missing_context": [
    {{
      "topic": string,
      "detail": string,
      "importance": "high" | "medium" | "low",
      "source_label": string | null,
      "source_url": string | null
    }}
  ],
  "entity_discrepancies": [
    {{
      "type": "number_mismatch" | "date_mismatch" | "quote_drift" | "attribution_error" | "fact_drift",
      "entity": string,
      "article_value": string,
      "source_value": string,
      "severity": "high" | "medium" | "low",
      "note": string
    }}
  ],
  "narrative": {{
    "alignment": "aligned" | "partially_aligned" | "divergent" | "insufficient_sources",
    "overall_similarity": number (0-100),
    "shared_message": string,
    "divergence_points": [string]
  }},
  "source_assessments": [
    {{
      "label": string,
      "title": string,
      "url": string (ONLY real URLs copied verbatim from LIVE INDEPENDENT NEWS RESULTS),
      "snippet": string,
      "similarity_to_original": number (0-100),
      "supports": boolean,
      "evidence_strength": "strong" | "moderate" | "limited"
    }}
  ]
}}"""

    response = _client.chat.completions.create(
        model=GROQ_MODEL,
        temperature=0.15,
        max_tokens=2600,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": "Return ONLY valid JSON. Never fabricate URLs."},
            {"role": "user", "content": prompt},
        ],
    )
    raw = response.choices[0].message.content or "{}"
    return _parse_json(raw)
