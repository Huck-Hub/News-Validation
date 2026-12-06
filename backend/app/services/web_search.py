from typing import Any
from urllib.parse import quote_plus
import xml.etree.ElementTree as ET
import re

import httpx


def _strip_html(raw: str) -> str:
    return re.sub(r"<[^>]+>", " ", raw or "").replace("&nbsp;", " ").strip()


def search_google_news_rss(queries: list[str], max_results: int = 6) -> list[dict[str, Any]]:
    """
    Fetch real, live independent news results via Google News RSS.
    Used as a zero-key live web search fallback whenever Gemini Search Grounding
    is unavailable or rate-limited.
    """
    results: list[dict[str, Any]] = []
    seen_titles: set[str] = set()

    for query in queries[:3]:
        q = (query or "").strip()
        if not q:
            continue
        url = (
            f"https://news.google.com/rss/search?"
            f"q={quote_plus(q)}&hl=en-US&gl=US&ceid=US:en"
        )
        try:
            resp = httpx.get(
                url,
                timeout=8.0,
                follow_redirects=True,
                headers={"User-Agent": "Mozilla/5.0 (compatible; NewsValidator/3.0)"},
            )
            if resp.status_code != 200:
                continue
            root = ET.fromstring(resp.text)
        except Exception:
            continue

        for item in root.findall(".//item"):
            title = (item.findtext("title") or "").strip()
            link = (item.findtext("link") or "").strip()
            pub_date = (item.findtext("pubDate") or "").strip() or None
            desc = _strip_html(item.findtext("description") or "")
            source_el = item.find("source")
            outlet = (source_el.text or "").strip() if source_el is not None else ""
            outlet_url = (source_el.attrib.get("url") or "").strip() if source_el is not None else ""

            if not title or not link:
                continue

            # Strip trailing " - Outlet Name" from RSS title if duplicated
            clean_title = title
            if outlet and title.endswith(f" - {outlet}"):
                clean_title = title[: -len(f" - {outlet}")].strip()

            dedupe_key = clean_title.lower()[:60]
            if dedupe_key in seen_titles:
                continue
            seen_titles.add(dedupe_key)

            results.append({
                "label": outlet or "News Source",
                "title": clean_title,
                "url": link,
                "outlet_url": outlet_url,
                "publish_date": pub_date,
                "snippet": desc[:260] if desc else clean_title,
            })

            if len(results) >= max_results:
                return results

    return results
