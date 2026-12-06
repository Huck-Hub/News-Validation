from dataclasses import dataclass
from typing import Optional
import json

import trafilatura
from fastapi import HTTPException

from app.config import MAX_CONTENT_CHARS


@dataclass
class ExtractedArticle:
    text: str
    title: Optional[str] = None
    author: Optional[str] = None
    publish_date: Optional[str] = None
    sitename: Optional[str] = None
    word_count: int = 0
    extraction_method: str = "trafilatura"


def _count_words(text: str) -> int:
    return len(text.split())


def _truncate(text: str) -> str:
    text = text.strip()
    if len(text) <= MAX_CONTENT_CHARS:
        return text
    return text[:MAX_CONTENT_CHARS].rsplit(" ", 1)[0].strip()


def extract_from_url(
    url: str,
    fallback_text: Optional[str] = None,
    fallback_title: Optional[str] = None,
) -> ExtractedArticle:
    """
    Fetch and extract article content + metadata via trafilatura.
    Falls back to browser-extracted DOM text if provided when a site blocks
    server-side fetching or requires client-side JS rendering.
    """
    downloaded = None
    fetch_error: Optional[str] = None

    try:
        downloaded = trafilatura.fetch_url(url)
    except Exception as exc:
        fetch_error = str(exc)

    if downloaded:
        try:
            extracted_json = trafilatura.extract(
                downloaded,
                output_format="json",
                with_metadata=True,
                include_comments=False,
                include_tables=True,
                no_fallback=False,
            )
        except Exception:
            extracted_json = None

        if extracted_json:
            try:
                parsed = json.loads(extracted_json)
            except json.JSONDecodeError:
                parsed = {}

            raw_text = (parsed.get("text") or "").strip()
            if raw_text:
                text = _truncate(raw_text)
                return ExtractedArticle(
                    text=text,
                    title=(parsed.get("title") or fallback_title or None),
                    author=parsed.get("author") or None,
                    publish_date=parsed.get("date") or None,
                    sitename=parsed.get("sitename") or None,
                    word_count=_count_words(raw_text),
                    extraction_method="trafilatura",
                )

    # Graceful fallback to DOM text supplied by Chrome extension
    if fallback_text and len(fallback_text.strip()) >= 80:
        clean_fallback = _truncate(fallback_text.strip())
        return ExtractedArticle(
            text=clean_fallback,
            title=fallback_title,
            word_count=_count_words(fallback_text),
            extraction_method="browser_dom_fallback",
        )

    if fetch_error:
        raise HTTPException(
            status_code=400,
            detail={"error": f"Failed to fetch URL '{url}': {fetch_error}"},
        )

    if not downloaded:
        raise HTTPException(
            status_code=400,
            detail={
                "error": (
                    f"Could not download content from '{url}'. "
                    "The site may block automated requests or require login."
                )
            },
        )

    raise HTTPException(
        status_code=422,
        detail={
            "error": (
                f"Could not extract readable article text from '{url}'. "
                "The page may be JavaScript-rendered or behind a paywall."
            )
        },
    )
