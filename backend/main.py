from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.routers import text, url

app = FastAPI(
    title="News Validation Hybrid API",
    version="3.0.0",
    description="Multi-stage hybrid news validation using Groq triage + Google Gemini grounded verification + X-Ray inline highlights.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    first = exc.errors()[0]
    field = ".".join(str(loc) for loc in first.get("loc", []) if loc != "body")
    message = f"{field}: {first['msg']}" if field else first["msg"]
    return JSONResponse(status_code=422, content={"detail": {"error": message}})


app.include_router(text.router, prefix="/api")
app.include_router(url.router, prefix="/api")


@app.get("/")
def root():
    return {
        "message": "News Validation Hybrid API is running",
        "version": "3.0.0",
        "pipeline": "Stage 1 (trafilatura/DOM) -> Stage 2 (Groq triage) -> Stage 3 (Gemini Google-grounded verification) -> Stage 4 (Scoring + X-Ray)",
        "endpoints": {
            "validate_text": "POST /api/validate/text",
            "validate_url": "POST /api/validate",
            "health": "GET /api/health",
        },
    }
