import { useEffect, useMemo, useState } from "react";
import type { ValidationResponse } from "../types";
import { formatScore } from "../util/utils";
import CategoryCard from "./components/CategoryCard";
import SignalCard from "./components/SignalCard";
import SourceCard from "./components/SourceCard";
import SummaryBadge from "./components/SummaryBadge";

const STORAGE_PREFIX = "newsguard:validation:";
const LATEST_STORAGE_KEY = "newsguard:latest-validation";

const getExtensionStorage = () => {
  const api =
    (globalThis as unknown as { browser?: typeof chrome }).browser ??
    globalThis.chrome;
  return api?.storage?.local;
};

const loadValidationResult = async (): Promise<ValidationResponse | null> => {
  const params = new URLSearchParams(window.location.search);
  const id = params.get("id");
  const keys = id
    ? [`${STORAGE_PREFIX}${id}`, LATEST_STORAGE_KEY]
    : [LATEST_STORAGE_KEY];
  const storage = getExtensionStorage();

  if (storage) {
    const stored = await storage.get(keys);
    const keyWithData = keys.find((key) => stored[key]);
    return keyWithData ? (stored[keyWithData] as ValidationResponse) : null;
  }

  const fallbackKey = keys[0];
  const raw = window.localStorage.getItem(fallbackKey);
  return raw ? (JSON.parse(raw) as ValidationResponse) : null;
};

const prettify = (value?: string | null) => {
  if (!value) return null;
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
};

const getSearchQuery = (result: ValidationResponse) => {
  const validationStep = result.details?.progress?.find(
    (step) => step.step === "validating",
  );
  const detail = validationStep?.detail ?? "";
  const match = detail.match(/Query:\s*['"](.+?)['"]$/i);
  return match?.[1] ?? null;
};

const getDisplayTitle = (result: ValidationResponse) => {
  return (
    result.details?.original?.title ||
    getSearchQuery(result) ||
    result.details?.original?.core_message ||
    result.details?.narrative?.shared_message ||
    result.url ||
    "Untitled validation"
  );
};

const DetailsPage = () => {
  const [result, setResult] = useState<ValidationResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;

    loadValidationResult()
      .then((data) => {
        if (!isMounted) return;

        if (!data) {
          setError("No validation result was found for this details page.");
          return;
        }

        setResult(data);
      })
      .catch(() => {
        if (isMounted) {
          setError("Could not load this validation result.");
        }
      })
      .finally(() => {
        if (isMounted) {
          setIsLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const formattedScore = useMemo(() => {
    return formatScore(result?.score ?? 0);
  }, [result?.score]);

  const categoryLabels = useMemo(() => {
    if (!result) return [];

    return [
      prettify(result.category?.category),
      prettify(result.category?.subcategory),
      prettify(result.verdict),
      prettify(result.confidence_level),
    ].filter(Boolean) as string[];
  }, [result]);

  if (isLoading) {
    return (
      <div className="details-main">
        <div className="details-content">
          <p className="detail-header">Validation Details</p>
          <p className="detail-title">Loading validation details...</p>
        </div>
      </div>
    );
  }

  if (error || !result) {
    return (
      <div className="details-main">
        <div className="details-content">
          <p className="detail-header">Validation Details</p>
          <p className="detail-title">
            {error || "No validation result found."}
          </p>
        </div>
      </div>
    );
  }

  const sources = result.details?.sources ?? [];
  const signals = result.key_signals ?? [];
  const badges = result.badges ?? [];
  const headlineCheck = result.details?.headline_check;
  const missingContext = result.details?.missing_context ?? [];
  const discrepancies = result.details?.entity_consistency?.discrepancies ?? [];
  const xrayHighlights = result.details?.xray_highlights ?? [];
  const claims = result.details?.claim_comparison;
  const engines = result.details?.pipeline_engine;

  return (
    <div className={`details-main details-main--${formattedScore.state}`}>
      <div className="details-content">
        <div className="header">
          <div className={`detail-orb orb orb--${formattedScore.state}`}>
            {formattedScore.score}%
          </div>

          <div className="detail-summary">
            <p
              className={`detail-header detail-header--${formattedScore.state}`}
            >
              Validation Details
            </p>
            <p className="detail-title">{getDisplayTitle(result)}</p>
            <div className="detail-category">
              {categoryLabels.map((label, i) => {
                return (
                  <CategoryCard key={`${label}-${i}`}>{label}</CategoryCard>
                );
              })}
            </div>
          </div>
        </div>

        <div className="details-summary">
          <p className="detail-sub">Summary</p>
          <p>{result.summary}</p>
          <div className="summary-badges">
            {badges.map((badge, i) => {
              return <SummaryBadge key={`${badge}-${i}`}>{badge}</SummaryBadge>;
            })}
          </div>
        </div>

        {headlineCheck && headlineCheck.status !== "unavailable" && (
          <div className="insight-section">
            <p className="detail-sub">Headline vs. Body Check</p>
            <div className="insight-card">
              <div className="insight-card-head">
                <span className="insight-title">
                  {headlineCheck.headline || "Headline Alignment"}
                </span>
                <span
                  className={`insight-pill insight-pill--${
                    headlineCheck.status === "aligned"
                      ? "good"
                      : headlineCheck.status === "exaggerated"
                        ? "warning"
                        : "bad"
                  }`}
                >
                  {prettify(headlineCheck.status)}
                  {headlineCheck.alignment_score != null
                    ? ` · ${headlineCheck.alignment_score}%`
                    : ""}
                </span>
              </div>
              {headlineCheck.explanation && (
                <p className="insight-body">{headlineCheck.explanation}</p>
              )}
            </div>
          </div>
        )}

        {xrayHighlights.length > 0 && (
          <div className="insight-section">
            <p className="detail-sub">
              X-Ray Inline Highlights ({xrayHighlights.length})
            </p>
            <div className="xray-list">
              {xrayHighlights.map((item) => (
                <div
                  key={item.id}
                  className={`xray-item xray-item--${item.status}`}
                >
                  <div className="insight-card-head">
                    <span className={`xray-tag xray-tag--${item.status}`}>
                      {item.label}
                    </span>
                    <span className="xray-conf">{item.confidence}% conf.</span>
                  </div>
                  <blockquote className="xray-quote">“{item.quote}”</blockquote>
                  <p className="insight-body">{item.explanation}</p>
                  {item.source_url && (
                    <a
                      href={item.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="insight-link"
                    >
                      Source: {item.source_title || item.source_url} ↗
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {missingContext.length > 0 && (
          <div className="insight-section">
            <p className="detail-sub">What They Left Out (Missing Context)</p>
            <div className="insight-stack">
              {missingContext.map((item, idx) => (
                <div key={`${item.topic}-${idx}`} className="insight-card">
                  <div className="insight-card-head">
                    <span className="insight-title">{item.topic}</span>
                    <span
                      className={`insight-pill insight-pill--${
                        item.importance === "high"
                          ? "bad"
                          : item.importance === "medium"
                            ? "warning"
                            : "good"
                      }`}
                    >
                      {prettify(item.importance)} Importance
                    </span>
                  </div>
                  <p className="insight-body">{item.detail}</p>
                  {item.source_url && (
                    <a
                      href={item.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="insight-link"
                    >
                      {item.source_label || "View Source"} ↗
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {discrepancies.length > 0 && (
          <div className="insight-section">
            <p className="detail-sub">Entity &amp; Number Drift</p>
            <div className="insight-stack">
              {discrepancies.map((d, idx) => (
                <div
                  key={`${d.entity || d.type}-${idx}`}
                  className="insight-card insight-card--alert"
                >
                  <div className="insight-card-head">
                    <span className="insight-title">
                      {d.entity || prettify(d.type)}
                    </span>
                    <span className="insight-pill insight-pill--bad">
                      {prettify(d.type)}
                    </span>
                  </div>
                  {(d.article_value || d.source_value) && (
                    <p className="drift-compare">
                      <strong>Article:</strong> {d.article_value || "—"} &nbsp;|&nbsp;{" "}
                      <strong>Independent sources:</strong>{" "}
                      {d.source_value || "—"}
                    </p>
                  )}
                  {d.note && <p className="insight-body">{d.note}</p>}
                </div>
              ))}
            </div>
          </div>
        )}

        {claims &&
          (claims.corroborated.length > 0 ||
            claims.contradicted.length > 0 ||
            claims.unique.length > 0) && (
            <div className="insight-section">
              <p className="detail-sub">Claim Verification Summary</p>
              {claims.summary && <p className="insight-sub">{claims.summary}</p>}
              <div className="insight-stack">
                {claims.contradicted.map((c, idx) => (
                  <div key={`con-${idx}`} className="insight-card insight-card--alert">
                    <div className="insight-card-head">
                      <span className="insight-title">{c.claim || c.text}</span>
                      <span className="insight-pill insight-pill--bad">
                        Contradicted
                      </span>
                    </div>
                    {c.note && <p className="insight-body">{c.note}</p>}
                  </div>
                ))}
                {claims.corroborated.map((c, idx) => (
                  <div key={`cor-${idx}`} className="insight-card">
                    <div className="insight-card-head">
                      <span className="insight-title">{c.claim || c.text}</span>
                      <span className="insight-pill insight-pill--good">
                        Corroborated
                      </span>
                    </div>
                    {c.note && <p className="insight-body">{c.note}</p>}
                  </div>
                ))}
                {claims.unique.map((c, idx) => (
                  <div key={`uni-${idx}`} className="insight-card">
                    <div className="insight-card-head">
                      <span className="insight-title">{c.claim || c.text}</span>
                      <span className="insight-pill insight-pill--warning">
                        Unverified
                      </span>
                    </div>
                    {c.note && <p className="insight-body">{c.note}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}

        <div>
          <p className="detail-sub">Evidence Sources</p>
          <div className="source-cards">
            {sources.length > 0 ? (
              sources.map((source, idx) => {
                return (
                  <SourceCard
                    key={`${source.label}-${source.source}-${idx}`}
                    source={source}
                  />
                );
              })
            ) : (
              <p>No comparison sources were available for this validation.</p>
            )}
          </div>
        </div>

        <div>
          <p className="detail-sub">Key Signals</p>
          <div className="signal-cards">
            {signals.map((signal) => {
              return <SignalCard key={signal.key} signal={signal} />;
            })}
          </div>
        </div>

        {engines && Object.keys(engines).length > 0 && (
          <div className="pipeline-footer">
            Pipeline:{" "}
            {Object.values(engines).join(" → ")}
            {result.details?.cached ? " (cached)" : ""}
          </div>
        )}
      </div>

      <div className="blur"></div>
      <div className="blurI"></div>
      <div className="blurII"></div>
      <div className="blurIII"></div>
    </div>
  );
};

export default DetailsPage;
