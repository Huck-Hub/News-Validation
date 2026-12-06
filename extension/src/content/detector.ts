import type { HighlightStatus, XRayHighlight } from "../types";

type ArticleDetectionResult = {
  ok: boolean;
  reason?: string;
  title: string | null;
  wordCount: number;
  paragraphCount: number;
  excerpt: string;
  fullText: string;
  url: string;
};

const MIN_WORDS = 120;
const MIN_PARAGRAPHS = 3;
const MAX_LINK_DENSITY = 0.38;
const MAX_FULL_TEXT_CHARS = 14000;

const BLOCKED_DOMAIN_PATTERNS = [
  /(^|\.)x\.com$/,
  /(^|\.)twitter\.com$/,
  /(^|\.)facebook\.com$/,
  /(^|\.)instagram\.com$/,
  /(^|\.)tiktok\.com$/,
  /(^|\.)snapchat\.com$/,
  /(^|\.)reddit\.com$/,
  /(^|\.)pinterest\.com$/,
  /(^|\.)youtube\.com$/,
  /(^|\.)youtu\.be$/,
  /(^|\.)twitch\.tv$/,
  /(^|\.)discord\.com$/,
  /(^|\.)netflix\.com$/,
  /(^|\.)hulu\.com$/,
  /(^|\.)primevideo\.com$/,
  /(^|\.)disneyplus\.com$/,
  /(^|\.)imdb\.com$/,
  /(^|\.)rottentomatoes\.com$/,
  /(^|\.)letterboxd\.com$/,
  /(^|\.)themoviedb\.org$/,
  /(^|\.)flickr\.com$/,
  /(^|\.)unsplash\.com$/,
  /(^|\.)pexels\.com$/,
  /(^|\.)pixabay\.com$/,
];

const CANDIDATE_SELECTORS = [
  "article",
  "[role='article']",
  "main article",
  "main",
  ".article",
  ".article-content",
  ".article-body",
  ".entry-content",
  ".post-content",
  ".story-body",
  ".story-content",
  ".content__article-body",
  ".article__body",
  ".article__content",
  "[class*='article-body']",
  "[class*='article-content']",
  "[class*='story-body']",
];

const NOISE_SELECTOR = [
  "script",
  "style",
  "noscript",
  "nav",
  "footer",
  "header",
  "aside",
  "form",
  "button",
  "iframe",
  "figure",
  "figcaption",
  "svg",
  "canvas",
  "video",
  "audio",
  "[hidden]",
  "[aria-hidden='true']",
  ".ad",
  ".ads",
  ".advert",
  ".advertisement",
  ".newsletter",
  ".comments",
  ".related",
  ".trending",
  ".share",
  ".social",
  "[class*='ad-']",
  "[class*='advert']",
  "[class*='related']",
  "[class*='trending']",
  "[class*='share']",
  "[class*='social']",
  "[id*='ad-']",
  "[id*='advert']",
  "[aria-label*='share' i]",
].join(",");

const cleanText = (value: string) => value.replace(/\s+/g, " ").trim();

const countWords = (value: string) =>
  value.match(/[A-Za-z0-9]+(?:['-][A-Za-z0-9]+)?/g)?.length || 0;

const isBlockedHost = () => {
  const host = window.location.hostname.toLowerCase().replace(/^www\./, "");
  return BLOCKED_DOMAIN_PATTERNS.some((pattern) => pattern.test(host));
};

const cloneWithoutNoise = (element: Element) => {
  const clone = element.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(NOISE_SELECTOR).forEach((node) => node.remove());
  return clone;
};

const getParagraphs = (root: HTMLElement) => {
  const paragraphs = Array.from(root.querySelectorAll("p"))
    .map((paragraph) => cleanText(paragraph.textContent || ""))
    .filter((text) => countWords(text) >= 8);

  if (paragraphs.length > 0) return paragraphs;

  return (root.textContent || "")
    .split(/\n{2,}|(?<=[.!?])\s{2,}/)
    .map(cleanText)
    .filter((text) => countWords(text) >= 12);
};

const getLinkDensity = (root: HTMLElement, wordCount: number) => {
  if (wordCount === 0) return 1;

  const linkWords = Array.from(root.querySelectorAll("a"))
    .map((link) => link.textContent || "")
    .reduce((total, text) => total + countWords(text), 0);

  return linkWords / wordCount;
};

const getTitle = () => {
  const headline = document.querySelector("h1");
  const ogTitle = document
    .querySelector("meta[property='og:title']")
    ?.getAttribute("content");

  return (
    cleanText(headline?.textContent || ogTitle || document.title || "") || null
  );
};

type Candidate = {
  element: Element;
  paragraphCount: number;
  wordCount: number;
  text: string;
  linkDensity: number;
  score: number;
};

const scoreCandidate = (
  element: Element,
  selectorIndex: number,
): Candidate | null => {
  const clone = cloneWithoutNoise(element);
  const paragraphs = getParagraphs(clone);
  const text = cleanText(paragraphs.join("\n\n"));
  const wordCount = countWords(text);
  const paragraphCount = paragraphs.length;
  const linkDensity = getLinkDensity(clone, wordCount);
  const tagName = element.tagName.toLowerCase();
  const role = element.getAttribute("role");

  if (!text) return null;

  let score = wordCount + paragraphCount * 80 - selectorIndex * 8;

  if (tagName === "article") score += 300;
  if (role === "article") score += 220;
  if (tagName === "main") score += 120;
  if (element.querySelector("h1, h2")) score += 80;
  if (linkDensity > MAX_LINK_DENSITY) score -= 700;
  if (wordCount < MIN_WORDS) score -= 500;
  if (paragraphCount < MIN_PARAGRAPHS) score -= 250;

  return {
    element,
    paragraphCount,
    wordCount,
    text,
    linkDensity,
    score,
  };
};

let lastArticleRoot: Element | null = null;

const findBestCandidate = (): Candidate | null => {
  const candidates = CANDIDATE_SELECTORS.flatMap((selector, index) =>
    Array.from(document.querySelectorAll(selector)).map((element) =>
      scoreCandidate(element, index),
    ),
  ).filter((candidate): candidate is Candidate => Boolean(candidate));

  const bodyCandidate = scoreCandidate(
    document.body,
    CANDIDATE_SELECTORS.length,
  );
  if (bodyCandidate) candidates.push(bodyCandidate);

  return candidates.sort((a, b) => b.score - a.score)[0] || null;
};

const detectArticlePage = (): ArticleDetectionResult => {
  if (isBlockedHost()) {
    return {
      ok: false,
      reason:
        "NewsGuard only validates readable article pages, not social, video, movie, or image pages.",
      title: getTitle(),
      wordCount: 0,
      paragraphCount: 0,
      excerpt: "",
      fullText: "",
      url: window.location.href,
    };
  }

  const best = findBestCandidate();
  const title = getTitle();

  if (!best) {
    return {
      ok: false,
      reason: "No readable article text was found on this page.",
      title,
      wordCount: 0,
      paragraphCount: 0,
      excerpt: "",
      fullText: "",
      url: window.location.href,
    };
  }

  lastArticleRoot = best.element;

  if (best.wordCount < MIN_WORDS || best.paragraphCount < MIN_PARAGRAPHS) {
    return {
      ok: false,
      reason:
        "This page does not contain enough article-like text to validate.",
      title,
      wordCount: best.wordCount,
      paragraphCount: best.paragraphCount,
      excerpt: best.text.slice(0, 220),
      fullText: best.text.slice(0, MAX_FULL_TEXT_CHARS),
      url: window.location.href,
    };
  }

  if (best.linkDensity > MAX_LINK_DENSITY) {
    return {
      ok: false,
      reason:
        "This page looks more like a feed, directory, or link list than an article.",
      title,
      wordCount: best.wordCount,
      paragraphCount: best.paragraphCount,
      excerpt: best.text.slice(0, 220),
      fullText: best.text.slice(0, MAX_FULL_TEXT_CHARS),
      url: window.location.href,
    };
  }

  return {
    ok: true,
    title,
    wordCount: best.wordCount,
    paragraphCount: best.paragraphCount,
    excerpt: best.text.slice(0, 260),
    fullText: best.text.slice(0, MAX_FULL_TEXT_CHARS),
    url: window.location.href,
  };
};

// ── X-Ray Inline Highlighting Engine ──────────────────────────────────────────

const XRAY_STYLE_ID = "ng-xray-styles";
const XRAY_HUD_ID = "ng-xray-hud";
const XRAY_POPOVER_ID = "ng-xray-popover";
const XRAY_MARK_CLASS = "ng-xray-mark";

const STATUS_META: Record<
  HighlightStatus,
  { color: string; bg: string; underline: string; label: string }
> = {
  corroborated: {
    color: "#34c759",
    bg: "rgba(52, 199, 89, 0.16)",
    underline: "2px solid rgba(52, 199, 89, 0.9)",
    label: "Corroborated",
  },
  unverified: {
    color: "#f59e0b",
    bg: "rgba(245, 158, 11, 0.18)",
    underline: "2px dotted rgba(245, 158, 11, 0.95)",
    label: "Unverified Claim",
  },
  contradicted: {
    color: "#ef4444",
    bg: "rgba(239, 68, 68, 0.2)",
    underline: "2px wavy rgba(239, 68, 68, 0.95)",
    label: "Contradicted",
  },
  framing: {
    color: "#a855f7",
    bg: "rgba(168, 85, 247, 0.16)",
    underline: "2px dashed rgba(168, 85, 247, 0.9)",
    label: "Loaded Framing",
  },
};

let activeMarks: HTMLElement[] = [];
let activeHighlightIndex = -1;
let highlightLookup = new Map<string, XRayHighlight>();

const normalizeForMatch = (input: string) =>
  input
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .toLowerCase();

const ensureXRayStyles = () => {
  if (document.getElementById(XRAY_STYLE_ID)) return;

  const style = document.createElement("style");
  style.id = XRAY_STYLE_ID;
  style.textContent = `
    .${XRAY_MARK_CLASS} {
      color: inherit !important;
      border-radius: 3px;
      padding: 0 2px;
      cursor: pointer;
      transition: filter 140ms ease, background-color 140ms ease;
      text-decoration: none !important;
    }
    .${XRAY_MARK_CLASS}:hover,
    .${XRAY_MARK_CLASS}.ng-xray-active {
      filter: brightness(1.18);
      outline: 1.5px solid rgba(255, 255, 255, 0.35);
    }
    .${XRAY_MARK_CLASS}--corroborated {
      background: ${STATUS_META.corroborated.bg} !important;
      border-bottom: ${STATUS_META.corroborated.underline};
    }
    .${XRAY_MARK_CLASS}--unverified {
      background: ${STATUS_META.unverified.bg} !important;
      border-bottom: ${STATUS_META.unverified.underline};
    }
    .${XRAY_MARK_CLASS}--contradicted {
      background: ${STATUS_META.contradicted.bg} !important;
      border-bottom: ${STATUS_META.contradicted.underline};
    }
    .${XRAY_MARK_CLASS}--framing {
      background: ${STATUS_META.framing.bg} !important;
      border-bottom: ${STATUS_META.framing.underline};
    }

    #${XRAY_POPOVER_ID} {
      position: fixed;
      z-index: 2147483647;
      width: 330px;
      max-width: calc(100vw - 24px);
      background: #141518;
      color: #e5e7eb;
      border: 1px solid #2c2f36;
      border-radius: 14px;
      padding: 14px 16px;
      box-shadow: 0 18px 48px rgba(0, 0, 0, 0.55);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 13px;
      line-height: 1.48;
      box-sizing: border-box;
    }
    #${XRAY_POPOVER_ID} * {
      box-sizing: border-box;
    }
    .ng-xray-pop-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 8px;
    }
    .ng-xray-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.02em;
      padding: 3px 9px;
      border-radius: 999px;
      text-transform: uppercase;
    }
    .ng-xray-close {
      background: transparent;
      border: 0;
      color: #9ca3af;
      font-size: 16px;
      cursor: pointer;
      padding: 2px 6px;
      border-radius: 6px;
      line-height: 1;
    }
    .ng-xray-close:hover {
      background: rgba(255, 255, 255, 0.08);
      color: #fff;
    }
    .ng-xray-pop-body {
      margin: 0 0 10px 0;
      color: #d1d5db;
    }
    .ng-xray-pop-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 11px;
      color: #9ca3af;
      border-top: 1px solid #262930;
      padding-top: 8px;
    }
    .ng-xray-source-link {
      color: #60a5fa;
      text-decoration: none;
      font-weight: 600;
      max-width: 210px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ng-xray-source-link:hover {
      text-decoration: underline;
    }

    #${XRAY_HUD_ID} {
      position: fixed;
      right: 18px;
      bottom: 18px;
      z-index: 2147483646;
      display: flex;
      align-items: center;
      gap: 10px;
      background: rgba(18, 19, 22, 0.94);
      backdrop-filter: blur(10px);
      color: #f3f4f6;
      border: 1px solid #2e323a;
      border-radius: 999px;
      padding: 8px 12px 8px 14px;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 12px;
    }
    .ng-xray-hud-badge {
      font-weight: 700;
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 999px;
      color: #0b0c0e;
    }
    .ng-xray-hud-dots {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .ng-xray-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      display: inline-block;
    }
    .ng-xray-hud-btn {
      background: rgba(255, 255, 255, 0.08);
      border: 0;
      color: #e5e7eb;
      width: 24px;
      height: 24px;
      border-radius: 999px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 13px;
      line-height: 1;
    }
    .ng-xray-hud-btn:hover {
      background: rgba(255, 255, 255, 0.18);
    }
  `;
  document.head.appendChild(style);
};

const closePopover = () => {
  document.getElementById(XRAY_POPOVER_ID)?.remove();
  activeMarks.forEach((m) => m.classList.remove("ng-xray-active"));
};

const showPopoverForMark = (mark: HTMLElement) => {
  closePopover();
  const id = mark.dataset.ngXrayId;
  if (!id) return;
  const item = highlightLookup.get(id);
  if (!item) return;

  mark.classList.add("ng-xray-active");
  const meta = STATUS_META[item.status] || STATUS_META.unverified;

  const pop = document.createElement("div");
  pop.id = XRAY_POPOVER_ID;

  const head = document.createElement("div");
  head.className = "ng-xray-pop-head";

  const pill = document.createElement("span");
  pill.className = "ng-xray-pill";
  pill.style.background = meta.bg;
  pill.style.color = meta.color;
  pill.style.border = `1px solid ${meta.color}55`;
  pill.textContent = item.label || meta.label;

  const closeBtn = document.createElement("button");
  closeBtn.className = "ng-xray-close";
  closeBtn.textContent = "×";
  closeBtn.title = "Close";
  closeBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    closePopover();
  });

  head.appendChild(pill);
  head.appendChild(closeBtn);

  const body = document.createElement("p");
  body.className = "ng-xray-pop-body";
  body.textContent = item.explanation;

  const foot = document.createElement("div");
  foot.className = "ng-xray-pop-foot";

  const conf = document.createElement("span");
  conf.textContent = `Confidence: ${Math.round(item.confidence)}%`;
  foot.appendChild(conf);

  if (item.source_url) {
    const link = document.createElement("a");
    link.className = "ng-xray-source-link";
    link.href = item.source_url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = item.source_title
      ? `Source: ${item.source_title} ↗`
      : "View source ↗";
    foot.appendChild(link);
  }

  pop.appendChild(head);
  pop.appendChild(body);
  pop.appendChild(foot);
  document.body.appendChild(pop);

  const rect = mark.getBoundingClientRect();
  const popRect = pop.getBoundingClientRect();
  let top = rect.bottom + 10;
  if (top + popRect.height > window.innerHeight - 16) {
    top = Math.max(12, rect.top - popRect.height - 10);
  }
  let left = rect.left;
  if (left + popRect.width > window.innerWidth - 16) {
    left = Math.max(12, window.innerWidth - popRect.width - 16);
  }
  pop.style.top = `${top}px`;
  pop.style.left = `${left}px`;
};

const clearXRayHighlights = () => {
  closePopover();
  document.getElementById(XRAY_HUD_ID)?.remove();

  const marks = Array.from(document.querySelectorAll(`mark.${XRAY_MARK_CLASS}`));
  for (const mark of marks) {
    const parent = mark.parentNode;
    if (!parent) continue;
    while (mark.firstChild) {
      parent.insertBefore(mark.firstChild, mark);
    }
    parent.removeChild(mark);
    parent.normalize();
  }

  activeMarks = [];
  activeHighlightIndex = -1;
  highlightLookup.clear();
};

const SKIP_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "TEXTAREA",
  "INPUT",
  "SELECT",
  "BUTTON",
  "SVG",
  "CANVAS",
  "CODE",
  "PRE",
  "MARK",
]);

type TextOffsetEntry = {
  node: Text;
  start: number;
  end: number;
};

const buildNormalizedMap = (container: Element) => {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (SKIP_TAGS.has(parent.tagName)) return NodeFilter.FILTER_REJECT;
      if (parent.closest(`.${XRAY_MARK_CLASS}, #${XRAY_HUD_ID}, #${XRAY_POPOVER_ID}`)) {
        return NodeFilter.FILTER_REJECT;
      }
      if (!node.nodeValue || !node.nodeValue.trim()) {
        return NodeFilter.FILTER_SKIP;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  // Map each character of normalized text back to (Text node, raw char offset)
  const chars: string[] = [];
  const refs: Array<{ node: Text; offset: number }> = [];
  let prevWasSpace = true;

  let current = walker.nextNode() as Text | null;
  while (current) {
    const raw = current.nodeValue || "";
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (/\s/.test(ch)) {
        if (!prevWasSpace) {
          chars.push(" ");
          refs.push({ node: current, offset: i });
          prevWasSpace = true;
        }
      } else {
        let normCh = ch.toLowerCase();
        if (normCh === "“" || normCh === "”") normCh = '"';
        if (normCh === "‘" || normCh === "’") normCh = "'";
        chars.push(normCh);
        refs.push({ node: current, offset: i });
        prevWasSpace = false;
      }
    }
    current = walker.nextNode() as Text | null;
  }

  return { normalized: chars.join(""), refs };
};

const wrapMatchedHighlight = (
  container: Element,
  item: XRayHighlight,
): HTMLElement | null => {
  const fullTarget = normalizeForMatch(item.quote).trim();
  if (fullTarget.length < 12) return null;

  const { normalized, refs } = buildNormalizedMap(container);

  // Try full quote, then slightly trimmed prefix if trailing punctuation differed
  let startIdx = normalized.indexOf(fullTarget);
  let matchLen = fullTarget.length;

  if (startIdx === -1) {
    const words = fullTarget.split(" ");
    if (words.length >= 6) {
      const shorter = words.slice(0, Math.max(5, Math.floor(words.length * 0.7))).join(" ");
      startIdx = normalized.indexOf(shorter);
      matchLen = shorter.length;
    }
  }

  if (startIdx === -1) return null;

  const endIdx = startIdx + matchLen - 1;
  const startRef = refs[startIdx];
  const endRef = refs[endIdx];
  if (!startRef || !endRef) return null;

  // Group matched character ranges per Text node so wrapping never corrupts DOM tree across tags
  const nodeRanges = new Map<Text, { start: number; end: number }>();
  for (let i = startIdx; i <= endIdx; i++) {
    const ref = refs[i];
    const existing = nodeRanges.get(ref.node);
    if (!existing) {
      nodeRanges.set(ref.node, { start: ref.offset, end: ref.offset + 1 });
    } else {
      existing.end = Math.max(existing.end, ref.offset + 1);
    }
  }

  const entries: TextOffsetEntry[] = Array.from(nodeRanges.entries()).map(
    ([node, range]) => ({
      node,
      start: range.start,
      end: range.end,
    }),
  );

  let firstMark: HTMLElement | null = null;
  for (const entry of entries) {
    const range = document.createRange();
    range.setStart(entry.node, entry.start);
    range.setEnd(entry.node, Math.min(entry.end, entry.node.length));

    const mark = document.createElement("mark");
    mark.className = `${XRAY_MARK_CLASS} ${XRAY_MARK_CLASS}--${item.status}`;
    mark.dataset.ngXrayId = item.id;
    mark.setAttribute("tabindex", "0");
    mark.title = `${item.label}: click for evidence`;

    mark.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      showPopoverForMark(mark);
    });

    try {
      range.surroundContents(mark);
      if (!firstMark) firstMark = mark;
    } catch {
      // Skip if range cannot be safely wrapped
    }
  }

  return firstMark;
};

const jumpToHighlight = (delta: number) => {
  if (activeMarks.length === 0) return;
  activeHighlightIndex =
    (activeHighlightIndex + delta + activeMarks.length) % activeMarks.length;
  const mark = activeMarks[activeHighlightIndex];
  mark.scrollIntoView({ behavior: "smooth", block: "center" });
  setTimeout(() => showPopoverForMark(mark), 260);
};

const renderXRayHud = (score: number, highlights: XRayHighlight[]) => {
  document.getElementById(XRAY_HUD_ID)?.remove();

  const hud = document.createElement("div");
  hud.id = XRAY_HUD_ID;

  const badge = document.createElement("span");
  badge.className = "ng-xray-hud-badge";
  badge.textContent = `${Math.round(score)}%`;
  badge.style.background =
    score >= 75 ? "#34c759" : score >= 50 ? "#f59e0b" : "#ef4444";

  const label = document.createElement("span");
  label.style.fontWeight = "600";
  label.textContent = `X-Ray · ${activeMarks.length} highlight${activeMarks.length === 1 ? "" : "s"}`;

  const dots = document.createElement("span");
  dots.className = "ng-xray-hud-dots";
  const presentStatuses = new Set(highlights.map((h) => h.status));
  (["corroborated", "unverified", "contradicted", "framing"] as HighlightStatus[]).forEach(
    (status) => {
      if (!presentStatuses.has(status)) return;
      const dot = document.createElement("span");
      dot.className = "ng-xray-dot";
      dot.style.background = STATUS_META[status].color;
      dot.title = STATUS_META[status].label;
      dots.appendChild(dot);
    },
  );

  const prevBtn = document.createElement("button");
  prevBtn.className = "ng-xray-hud-btn";
  prevBtn.textContent = "‹";
  prevBtn.title = "Previous highlight";
  prevBtn.addEventListener("click", () => jumpToHighlight(-1));

  const nextBtn = document.createElement("button");
  nextBtn.className = "ng-xray-hud-btn";
  nextBtn.textContent = "›";
  nextBtn.title = "Next highlight";
  nextBtn.addEventListener("click", () => jumpToHighlight(1));

  const closeBtn = document.createElement("button");
  closeBtn.className = "ng-xray-hud-btn";
  closeBtn.textContent = "×";
  closeBtn.title = "Turn off X-Ray highlights";
  closeBtn.addEventListener("click", () => clearXRayHighlights());

  hud.appendChild(badge);
  hud.appendChild(label);
  hud.appendChild(dots);
  if (activeMarks.length > 0) {
    hud.appendChild(prevBtn);
    hud.appendChild(nextBtn);
  }
  hud.appendChild(closeBtn);

  document.body.appendChild(hud);
};

const applyXRayHighlights = (highlights: XRayHighlight[], score: number) => {
  clearXRayHighlights();
  ensureXRayStyles();

  const root =
    lastArticleRoot && document.body.contains(lastArticleRoot)
      ? lastArticleRoot
      : findBestCandidate()?.element || document.body;

  for (const item of highlights) {
    highlightLookup.set(item.id, item);
    let mark = wrapMatchedHighlight(root, item);
    if (!mark && root !== document.body) {
      mark = wrapMatchedHighlight(document.body, item);
    }
    if (mark) {
      activeMarks.push(mark);
    }
  }

  if (activeMarks.length > 0) {
    renderXRayHud(score, highlights);
  }

  return {
    appliedCount: activeMarks.length,
    totalCount: highlights.length,
  };
};

// Guard against duplicate listener registration when injected on demand via chrome.scripting
const globalScope = window as unknown as { __ngXRayListenerBound?: boolean };
if (!globalScope.__ngXRayListenerBound) {
  globalScope.__ngXRayListenerBound = true;

  document.addEventListener("click", (event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (
      target.closest(`#${XRAY_POPOVER_ID}`) ||
      target.closest(`.${XRAY_MARK_CLASS}`)
    ) {
      return;
    }
    closePopover();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closePopover();
    }
  });

  const runtimeApi =
    (globalThis as unknown as { browser?: typeof chrome }).browser?.runtime ??
    chrome.runtime;

  runtimeApi.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "NEWSGUARD_DETECT_ARTICLE") {
      sendResponse(detectArticlePage());
      return true;
    }

    if (message?.type === "NEWSGUARD_APPLY_XRAY") {
      const highlights = (message.highlights || []) as XRayHighlight[];
      const score = Number(message.score ?? 0);
      const stats = applyXRayHighlights(highlights, score);
      sendResponse({ ok: true, ...stats });
      return true;
    }

    if (message?.type === "NEWSGUARD_CLEAR_XRAY") {
      clearXRayHighlights();
      sendResponse({ ok: true });
      return true;
    }

    if (message?.type === "NEWSGUARD_XRAY_STATUS") {
      sendResponse({ active: activeMarks.length > 0, count: activeMarks.length });
      return true;
    }

    return false;
  });
}

export {};
