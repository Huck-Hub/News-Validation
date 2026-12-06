import type { EvidenceSource } from "../../types";

type SourceCardProps = {
  source: EvidenceSource;
};

const getDisplayDomain = (source: EvidenceSource) => {
  try {
    const host = new URL(source.source).hostname.replace(/^www\./, "");
    if (host.includes("vertexaisearch.cloud.google.com") && source.label) {
      return source.label;
    }
    return host;
  } catch {
    return source.label || source.source;
  }
};

const formatMeta = (source: EvidenceSource) => {
  const parts: string[] = [];
  if (
    typeof source.similarity_to_original === "number" &&
    Number.isFinite(source.similarity_to_original)
  ) {
    parts.push(`${Math.round(source.similarity_to_original)}% match`);
  }
  if (source.supports === true) {
    parts.push("Supports");
  } else if (source.supports === false) {
    parts.push("Contradicts / Differs");
  } else if (source.fetch_status) {
    parts.push(source.fetch_status.replace(/_/g, " "));
  } else {
    parts.push("Checked");
  }
  return parts.join(" · ");
};

const SourceCard = ({ source }: SourceCardProps) => {
  const sourceDescription =
    source.snippet ||
    source.title ||
    "Referenced via live search as comparison evidence.";
  const isHttp = source.source.startsWith("http://") || source.source.startsWith("https://");
  const statusClass =
    source.supports === false ? "checked checked--danger" : "checked";

  const content = (
    <div className="source-card">
      <header>
        <p className="title">{source.title || getDisplayDomain(source)}</p>
        <p className={statusClass}>{formatMeta(source)}</p>
      </header>

      <p className="body">{sourceDescription}</p>
      <footer>
        {getDisplayDomain(source)} {isHttp ? "↗" : ""}
      </footer>
    </div>
  );

  if (isHttp) {
    return (
      <a
        href={source.source}
        target="_blank"
        rel="noopener noreferrer"
        className="source-card-link"
      >
        {content}
      </a>
    );
  }

  return content;
};

export default SourceCard;
