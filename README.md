# News Validator — Hybrid AI Fact-Checker & X-Ray Browser Extension

A cross-browser (Firefox, Chrome, Edge, Brave, Opera, Arc) news-validation extension backed by a multi-stage hybrid **Groq + Google Gemini** FastAPI pipeline with optional **MongoDB Atlas** persistence.

## Key Features
- **Hybrid Multi-Stage Pipeline:**
  1. `trafilatura` + browser DOM fallback extraction
  2. **Groq** (`openai/gpt-oss-120b`) fast classification, headline-vs-body alignment, framing analysis & verbatim claim extraction
  3. **Google Gemini** (`gemini-2.5-flash`) with native Google Search Grounding (plus automatic live Google News RSS fallback)
  4. Deterministic scoring, **What They Left Out** (missing context), **Entity & Number Drift**, and **X-Ray Inline Highlights**
- **X-Ray Inline Highlighting:** Highlights corroborated, unverified, contradicted, and loaded framing claims directly inside live web articles with click-to-inspect evidence popovers and a floating HUD.
- **Persistent Caching & Shareable Reports:** Optional MongoDB Atlas (`MONGODB_URI`) keeps cached results across Render spin-downs and powers `GET /api/reports/{report_id}`.

---

## Local Development

### 1. Backend
```bash
cd backend
cp .env.example .env   # add GROQ_API_KEY, GEMINI_API_KEY, optional MONGODB_URI
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

### 2. Cross-Browser Extension
```bash
cd extension
npm install
npm run package
```
Outputs:
- `extension/dist-firefox/` & `extension/releases/news-validator-firefox.xpi` (Firefox MV3)
- `extension/dist-chromium/` & `extension/releases/news-validator-chromium.zip` (Chrome, Edge, Brave, Opera, Arc MV3)

---

## Deployment

### Backend on Render (1-Click Blueprint)
1. Push this repo to GitHub.
2. In Render Dashboard → **New** → **Blueprint** → select this repository (`render.yaml` is auto-detected).
3. Add environment variables: `GROQ_API_KEY`, `GEMINI_API_KEY`, and optionally `MONGODB_URI` (from MongoDB Atlas).

### GitHub Pages (Web Demo + Extension Downloads)
1. In GitHub repo → **Settings → Pages → Source: GitHub Actions**.
2. Optionally set **Settings → Secrets and variables → Actions → Variables → `VITE_API_BASE_URL`** to your Render URL (`https://<your-service>.onrender.com/api`).
3. Every push to `main` automatically builds both browser extension packages and deploys the site + downloads to GitHub Pages.

### Permanent Firefox Distribution
Firefox requires permanently installed `.xpi` files to be signed by Mozilla. Upload `news-validator-firefox.xpi` at https://addons.mozilla.org/developers/ (choose **"On your own"** for instant automated signing without listing publicly, or **"On this site"** for public AMO listing).
