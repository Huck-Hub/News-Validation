import os
from pathlib import Path
from dotenv import load_dotenv

# Load backend/.env reliably regardless of working directory
_ENV_PATH = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(dotenv_path=_ENV_PATH)


def _clean_env(name: str, default: str = "") -> str:
    val = os.getenv(name, default)
    return val.strip() if isinstance(val, str) else default


GROQ_API_KEY: str = _clean_env("GROQ_API_KEY")
GEMINI_API_KEY: str = _clean_env("GEMINI_API_KEY")

GROQ_MODEL: str = _clean_env("GROQ_MODEL", "openai/gpt-oss-120b")
GEMINI_MODEL: str = _clean_env("GEMINI_MODEL", "gemini-2.5-flash")

CACHE_TTL_SECONDS: int = int(_clean_env("CACHE_TTL_SECONDS", "21600"))  # 6 hours
MAX_CONTENT_CHARS: int = int(_clean_env("MAX_CONTENT_CHARS", "9000"))

MONGODB_URI: str = _clean_env("MONGODB_URI")
MONGODB_DB_NAME: str = _clean_env("MONGODB_DB_NAME", "news_validator")
