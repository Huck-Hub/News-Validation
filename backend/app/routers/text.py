from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException

from app.config import (
    GEMINI_API_KEY,
    GEMINI_MODEL,
    GROQ_API_KEY,
    GROQ_MODEL,
    MONGODB_URI,
)
from app.schemas import TextValidateRequest, ValidationResponse
from app.services.cache import validation_cache
from app.services.db import mongo_store
from app.services.extractor import ExtractedArticle
from app.services.pipeline import run_validation_pipeline

router = APIRouter(tags=["Text Validation"])


@router.post("/validate/text", response_model=ValidationResponse, summary="Validate raw text")
def validate_text(body: TextValidateRequest) -> ValidationResponse:
    """
    Submit plain text for hybrid multi-stage validation
    (Groq fast triage/claim extraction + Gemini Google-grounded verification).
    """
    article = ExtractedArticle(
        text=body.text,
        title=body.title,
        word_count=len(body.text.split()),
        extraction_method="raw_text",
    )
    return run_validation_pipeline(
        article=article,
        url="",
        validator_override=body.validator,
        skip_cache=body.skip_cache,
    )


@router.get("/reports/{report_id}", response_model=ValidationResponse, summary="Fetch saved validation report")
def get_report(report_id: str) -> ValidationResponse:
    """Retrieve a previously saved validation report by its short report_id."""
    payload = mongo_store.get_report(report_id) or validation_cache.get_report(report_id)
    if not payload:
        raise HTTPException(
            status_code=404,
            detail={"error": f"Report '{report_id}' not found or expired."},
        )
    return ValidationResponse.model_validate(payload)


@router.get("/health", summary="Health check")
def health():
    return {
        "status": "ok",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "pipeline": "hybrid_groq_gemini_grounded",
        "providers": {
            "groq_configured": bool(GROQ_API_KEY),
            "groq_model": GROQ_MODEL,
            "gemini_configured": bool(GEMINI_API_KEY),
            "gemini_model": GEMINI_MODEL,
        },
        "storage": {
            "mongodb_configured": bool(MONGODB_URI),
            "mongodb_connected": mongo_store.connected,
        },
    }
