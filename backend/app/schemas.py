from typing import Any, Literal, Optional
from pydantic import BaseModel, Field, field_validator


# ── Requests ──────────────────────────────────────────────────────────────────

class TextValidateRequest(BaseModel):
    text: str
    source: Optional[str] = "user_text"
    title: Optional[str] = None
    validator: Optional[str] = None
    skip_cache: bool = False

    @field_validator("text")
    @classmethod
    def text_must_not_be_empty(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("'text' must not be empty")
        return v.strip()


class UrlValidateRequest(BaseModel):
    url: str
    title: Optional[str] = None
    content: Optional[str] = None  # Optional DOM fallback from browser extension
    validator: Optional[str] = None
    skip_cache: bool = False

    @field_validator("url")
    @classmethod
    def url_must_not_be_empty(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("'url' must not be empty")
        v = v.strip()
        if not (v.startswith("http://") or v.startswith("https://")):
            raise ValueError("'url' must start with http:// or https://")
        return v


# ── Response Components ───────────────────────────────────────────────────────

ValidationState = Literal["good", "warning", "bad"]
HighlightStatus = Literal["corroborated", "unverified", "contradicted", "framing"]


class Category(BaseModel):
    category: str = "general_news"
    subcategory: str = "general"
    confidence: float = 0.75
    subcategory_confidence: float = 0.7
    method: str = "hybrid_llm"
    model: Optional[str] = None
    note: Optional[str] = None


class KeySignal(BaseModel):
    key: str
    label: str
    value: int | float | str | bool | None
    level: ValidationState
    detail: str


class EvidenceSource(BaseModel):
    label: str
    source: str
    title: Optional[str] = None
    snippet: Optional[str] = None
    similarity_to_original: Optional[float] = None  # 0-100 scale expected by UI
    supports: Optional[bool] = None
    tone: Optional[str] = None
    word_count: Optional[int] = None
    fetch_status: str = "grounded_search"
    evidence_strength: str = "strong"
    extraction_method: str = "google_search_grounding"


class ClaimMatch(BaseModel):
    claim: str
    quote: Optional[str] = None
    source: Optional[str] = None
    source_url: Optional[str] = None
    similarity: Optional[float] = None
    note: Optional[str] = None


class ClaimComparison(BaseModel):
    summary: Optional[str] = None
    corroboration_score: Optional[float] = None
    corroborated: list[ClaimMatch] = Field(default_factory=list)
    contradicted: list[ClaimMatch] = Field(default_factory=list)
    unique: list[ClaimMatch] = Field(default_factory=list)


class EntityDiscrepancy(BaseModel):
    type: str = "fact_drift"
    entity: Optional[str] = None
    article_value: Optional[str] = None
    source_value: Optional[str] = None
    severity: str = "medium"
    note: str = ""


class EntityConsistency(BaseModel):
    discrepancies: list[EntityDiscrepancy] = Field(default_factory=list)
    consistency_score: Optional[float] = None
    summary: Optional[str] = None


class MissingContextItem(BaseModel):
    topic: str
    detail: str
    importance: Literal["high", "medium", "low"] = "medium"
    source_label: Optional[str] = None
    source_url: Optional[str] = None


class HeadlineCheck(BaseModel):
    headline: Optional[str] = None
    alignment_score: Optional[int] = None  # 0-100
    status: Literal["aligned", "exaggerated", "misleading", "unavailable"] = "unavailable"
    explanation: Optional[str] = None


class XRayHighlight(BaseModel):
    id: str
    quote: str  # Exact verbatim snippet from the article/text
    status: HighlightStatus
    label: str
    explanation: str
    confidence: int = 75
    source_title: Optional[str] = None
    source_url: Optional[str] = None


class PublicationTimelineItem(BaseModel):
    label: str
    source: str
    publish_date: Optional[str] = None
    position: Optional[int] = None
    gap_from_previous_minutes: Optional[float] = None
    gap_from_previous_label: Optional[str] = None


class PublicationTimeline(BaseModel):
    summary: Optional[str] = None
    coordination: Optional[dict[str, Any]] = None
    timeline: list[PublicationTimelineItem] = Field(default_factory=list)


class NarrativeDetails(BaseModel):
    verdict: Optional[str] = None
    overall_similarity: Optional[float] = None
    shared_message: Optional[str] = None
    alignment: Optional[str] = None
    divergence_points: list[str] = Field(default_factory=list)
    pairwise_scores: dict[str, float] = Field(default_factory=dict)


class ProgressStep(BaseModel):
    step: str
    status: str = "done"
    detail: Optional[str] = None
    ts: Optional[str] = None


class OriginalArticle(BaseModel):
    source: str = ""
    title: Optional[str] = None
    author: Optional[str] = None
    publish_date: Optional[str] = None
    tone: Optional[str] = None
    word_count: Optional[int] = None
    core_message: Optional[str] = None
    hedge_analysis: Optional[dict[str, Any]] = None


class ValidationDetails(BaseModel):
    report_id: Optional[str] = None
    analyzed_at: str
    pipeline_engine: dict[str, str] = Field(default_factory=dict)
    cached: bool = False
    original: OriginalArticle
    sources: list[EvidenceSource] = Field(default_factory=list)
    claim_comparison: ClaimComparison = Field(default_factory=ClaimComparison)
    entity_consistency: EntityConsistency = Field(default_factory=EntityConsistency)
    missing_context: list[MissingContextItem] = Field(default_factory=list)
    headline_check: HeadlineCheck = Field(default_factory=HeadlineCheck)
    xray_highlights: list[XRayHighlight] = Field(default_factory=list)
    publication_timeline: PublicationTimeline = Field(default_factory=PublicationTimeline)
    narrative: NarrativeDetails = Field(default_factory=NarrativeDetails)
    progress: list[ProgressStep] = Field(default_factory=list)


class ValidationResponse(BaseModel):
    status: str = "done"
    validator: str = "general_news"
    url: str = ""
    score: int = 50
    verdict: str = "unverified"
    confidence_level: str = "moderate"
    summary: str = ""
    badges: list[str] = Field(default_factory=list)
    key_signals: list[KeySignal] = Field(default_factory=list)
    category: Category = Field(default_factory=Category)
    source_strategy: str = "hybrid_groq_gemini_grounded"
    details: ValidationDetails
    error: Optional[str] = None
