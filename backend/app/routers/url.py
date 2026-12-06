from fastapi import APIRouter

from app.schemas import UrlValidateRequest, ValidationResponse
from app.services.extractor import extract_from_url
from app.services.pipeline import run_validation_pipeline

router = APIRouter(tags=["URL Validation"])


@router.post("/validate", response_model=ValidationResponse, summary="Validate content from a URL")
def validate_url(body: UrlValidateRequest) -> ValidationResponse:
    """
    Extract article text & metadata via trafilatura (with optional browser DOM fallback),
    then run the hybrid Groq + Gemini grounded verification pipeline.
    """
    article = extract_from_url(
        url=body.url,
        fallback_text=body.content,
        fallback_title=body.title,
    )
    return run_validation_pipeline(
        article=article,
        url=body.url,
        validator_override=body.validator,
        skip_cache=body.skip_cache,
    )
