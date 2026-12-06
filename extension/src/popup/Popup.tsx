import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import DetailsButton from "./components/DetailsButton";
import Header from "./components/Header";
import ScoreOrb from "./components/ScoreOrb";
import type { ValidationResponse, XRayHighlight } from "../types";
import ValidateText from "./components/ValidateText";
import NavBar from "./components/NavBar";
import TextArea from "./components/TextArea";
import {
  DEFAULT_API_BASE_URL,
  extApi,
  getConfiguredApiBaseUrl,
  setConfiguredApiBaseUrl,
} from "../util/browserApi";

const CACHE_PREFIX = "newsguard:cache:v2:";
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

type CacheInputType = "url" | "text";

type ActiveTabInfo = {
  id: number;
  url: string;
};

type ArticleDetectionResult = {
  ok: boolean;
  reason?: string;
  title: string | null;
  wordCount: number;
  paragraphCount: number;
  excerpt: string;
  fullText?: string;
  url: string;
};

type CachedValidationEntry = {
  createdAt: number;
  expiresAt: number;
  inputType: CacheInputType;
  result: ValidationResponse;
};

const normalizeUrl = (url: string) => {
  const parsedUrl = new URL(url);
  parsedUrl.hash = "";
  parsedUrl.hostname = parsedUrl.hostname.toLowerCase();

  if (parsedUrl.pathname !== "/") {
    parsedUrl.pathname = parsedUrl.pathname.replace(/\/$/, "");
  }

  parsedUrl.searchParams.sort();
  return parsedUrl.toString();
};

const hashText = async (value: string) => {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
};

const getCacheKey = async (inputType: CacheInputType, value: string) => {
  const normalizedValue =
    inputType === "url" ? normalizeUrl(value) : value.trim();
  const hash = await hashText(normalizedValue);
  return `${CACHE_PREFIX}${inputType}:${hash}`;
};

const getCachedValidation = async (cacheKey: string) => {
  const cached = await extApi.storage.local.get(cacheKey);
  const entry = cached[cacheKey] as CachedValidationEntry | undefined;

  if (!entry) return null;

  if (Date.now() > entry.expiresAt) {
    await extApi.storage.local.remove(cacheKey);
    return null;
  }

  return entry.result;
};

const setCachedValidation = async (
  cacheKey: string,
  inputType: CacheInputType,
  result: ValidationResponse,
) => {
  const now = Date.now();
  const entry: CachedValidationEntry = {
    createdAt: now,
    expiresAt: now + CACHE_TTL_MS,
    inputType,
    result,
  };

  await extApi.storage.local.set({ [cacheKey]: entry });
};

const Popup = () => {
  const [status, setStatus] = useState<
    "idle" | "validating" | "result" | "error"
  >("idle");
  const [result, setResult] = useState<ValidationResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPage, setIsPage] = useState(true);
  const [text, setText] = useState("");
  const [activeTabId, setActiveTabId] = useState<number | null>(null);
  const [xrayActive, setXrayActive] = useState(false);
  const [xrayCount, setXrayCount] = useState<number>(0);
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(DEFAULT_API_BASE_URL);

  useEffect(() => {
    void getConfiguredApiBaseUrl().then(setApiBaseUrl);
  }, []);

  const handleSaveApiBaseUrl = async (nextUrl: string) => {
    const saved = await setConfiguredApiBaseUrl(nextUrl);
    setApiBaseUrl(saved);
  };

  const getActiveTab = async (): Promise<ActiveTabInfo> => {
    const [tab] = await extApi.tabs.query({
      active: true,
      currentWindow: true,
    });

    if (!tab?.id || !tab.url) {
      throw new Error("Could not read the current tab URL.");
    }

    if (!tab.url.startsWith("http://") && !tab.url.startsWith("https://")) {
      throw new Error("This page cannot be validated.");
    }

    return { id: tab.id, url: tab.url };
  };

  const detectArticlePage = async (tabId: number) => {
    const sendDetect = async () =>
      (await extApi.tabs.sendMessage(tabId, {
        type: "NEWSGUARD_DETECT_ARTICLE",
      })) as ArticleDetectionResult | undefined;

    let detection: ArticleDetectionResult | undefined;

    try {
      detection = await sendDetect();
    } catch {
      // On Firefox MV3 or already-open tabs, inject content.js on demand using activeTab + scripting
      try {
        await extApi.scripting.executeScript({
          target: { tabId },
          files: ["content.js"],
        });
        detection = await sendDetect();
      } catch (err) {
        if (err instanceof Error) {
          throw new Error(
            "Could not inspect this page. Reload the tab (or grant site access in your browser) and try again.",
          );
        }
        throw new Error(
          "Could not inspect this page. Reload the tab and try again.",
        );
      }
    }

    if (!detection?.ok) {
      throw new Error(
        detection?.reason || "This page does not look like a readable article.",
      );
    }

    return detection;
  };

  const applyXRayToTab = async (
    tabId: number,
    highlights: XRayHighlight[],
    score: number,
  ) => {
    if (!highlights.length) {
      setXrayActive(false);
      setXrayCount(0);
      return;
    }
    try {
      const res = (await extApi.tabs.sendMessage(tabId, {
        type: "NEWSGUARD_APPLY_XRAY",
        highlights,
        score,
      })) as { ok?: boolean; appliedCount?: number } | undefined;

      const applied = res?.appliedCount ?? 0;
      setXrayActive(applied > 0);
      setXrayCount(applied);
    } catch {
      setXrayActive(false);
      setXrayCount(0);
    }
  };

  const handleToggleXRay = async () => {
    if (!activeTabId || !result) return;

    if (xrayActive) {
      try {
        await extApi.tabs.sendMessage(activeTabId, {
          type: "NEWSGUARD_CLEAR_XRAY",
        });
      } catch {
        // Ignore if tab navigated away
      }
      setXrayActive(false);
      setXrayCount(0);
      return;
    }

    const highlights = result.details?.xray_highlights ?? [];
    await applyXRayToTab(activeTabId, highlights, result.score);
  };

  const handleValidate = async (
    submittedText?: string,
    options?: { skipCache?: boolean },
  ) => {
    try {
      setStatus("validating");
      setErrorMessage(null);
      setResult(null);
      setXrayActive(false);
      setXrayCount(0);

      const hasText = Boolean(submittedText?.trim());
      const inputType: CacheInputType = hasText ? "text" : "url";
      let inputValue = submittedText?.trim() || "";
      let detectedTitle: string | null = null;
      let detectedContent: string | undefined;
      let tabId: number | null = null;

      if (!hasText) {
        const activeTab = await getActiveTab();
        tabId = activeTab.id;
        setActiveTabId(activeTab.id);
        const detection = await detectArticlePage(activeTab.id);
        inputValue = activeTab.url;
        detectedTitle = detection.title;
        detectedContent = detection.fullText;
      }

      const cacheKey = await getCacheKey(inputType, inputValue);
      const cachedResult = await getCachedValidation(cacheKey);

      if (!options?.skipCache && cachedResult) {
        setResult(cachedResult);
        setStatus("result");
        if (!hasText && tabId && cachedResult.details?.xray_highlights?.length) {
          await applyXRayToTab(
            tabId,
            cachedResult.details.xray_highlights,
            cachedResult.score,
          );
        }
        return;
      }

      const baseUrl = await getConfiguredApiBaseUrl();
      const endpoint = hasText
        ? `${baseUrl}/validate/text`
        : `${baseUrl}/validate`;

      const body = hasText
        ? {
            text: inputValue,
            source: "user_text",
            skip_cache: Boolean(options?.skipCache),
          }
        : {
            url: inputValue,
            title: detectedTitle,
            content: detectedContent,
            skip_cache: Boolean(options?.skipCache),
          };

      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });

      let data: unknown = null;

      try {
        data = await response.json();
      } catch {
        throw new Error("Backend returned an invalid response.");
      }

      if (!response.ok) {
        const errorData = data as {
          detail?: { error?: string } | string;
          error?: string;
        };

        const message =
          (typeof errorData?.detail === "object"
            ? errorData?.detail?.error
            : errorData?.detail) ||
          errorData?.error ||
          "Validation failed.";

        throw new Error(
          typeof message === "string" ? message : "Validation failed.",
        );
      }

      const validationResult = data as ValidationResponse;
      await setCachedValidation(cacheKey, inputType, validationResult);
      setResult(validationResult);
      setStatus("result");

      if (!hasText && tabId && validationResult.details?.xray_highlights?.length) {
        await applyXRayToTab(
          tabId,
          validationResult.details.xray_highlights,
          validationResult.score,
        );
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Something went wrong while validating this news.";

      setErrorMessage(message);
      setResult(null);
      setStatus("error");
    }
  };

  const handleRetry = () => {
    if (status === "validating") return;
    void handleValidate(isPage ? undefined : text, { skipCache: true });
  };

  const hasXRayHighlights = Boolean(result?.details?.xray_highlights?.length);

  return (
    <div className="content">
      <Header
        status={status}
        setStatus={setStatus}
        onRetry={handleRetry}
        apiBaseUrl={apiBaseUrl}
        onSaveApiBaseUrl={handleSaveApiBaseUrl}
      />
      <main>
        <ScoreOrb
          setError={setError}
          text={text}
          isPage={isPage}
          result={result}
          handleValidate={handleValidate}
          status={status}
        />
        <ValidateText
          errorMessage={errorMessage}
          result={result}
          isPage={isPage}
          status={status}
        />
        {status === "idle" ? (
          <NavBar isPage={isPage} setIsPage={setIsPage} />
        ) : null}
        {!isPage && status === "idle" && (
          <TextArea
            error={error}
            errorMessage={errorMessage}
            setError={setError}
            text={text}
            setText={setText}
            handleValidate={handleValidate}
            status={status}
          />
        )}

        {status === "result" && (
          <div className="result-actions">
            {isPage && hasXRayHighlights && (
              <button
                onClick={handleToggleXRay}
                className={`xray-but ${xrayActive ? "xray-but--active" : ""}`}
                title="Highlight corroborated, unverified, contradicted, and loaded framing claims inline on the page"
              >
                <Sparkles size={13} />
                {xrayActive
                  ? `X-Ray On (${xrayCount})`
                  : `X-Ray Page (${result?.details?.xray_highlights?.length})`}
              </button>
            )}
            <DetailsButton status={status} result={result} />
          </div>
        )}
      </main>
    </div>
  );
};

export default Popup;
