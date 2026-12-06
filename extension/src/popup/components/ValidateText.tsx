import type { ValidationResponse } from "../../types";
import { formatScore, getVerdictPhrase } from "../../util/utils";

const getResultHeading = (result: ValidationResponse | null) => {
  if (!result) return "Result";
  const verdict = (result.verdict || "").toLowerCase();
  if (verdict.includes("contradicted")) return "Contradicted";
  if (verdict.includes("opinion") || result.validator === "opinion") {
    return "Opinion";
  }

  const state = formatScore(result.score).state;
  if (state === "success") return "Credible";
  if (state === "warning") return "Mixed Signals";
  return "Low Credibility";
};

const ValidateText = ({
  status,
  isPage,
  result,
  errorMessage,
}: {
  status: string;
  errorMessage: string | null;
  isPage: boolean;
  result: ValidationResponse | null;
}) => {
  const getText = () => {
    if (status === "ready") return "Article detected";
    if (status === "validating") return "Validating";
    if (status === "result") return getResultHeading(result);
    if (status === "error") return "ERROR";
    return isPage ? "Validate Page" : "Validate Text";
  };

  return (
    <div className="validate-text">
      <p
        style={{
          fontSize: `${status === "result" ? "20px" : "16px"}`,
          color:
            status === "result" && result
              ? formatScore(result.score).state === "success"
                ? "var(--status-success-alt)"
                : formatScore(result.score).state === "warning"
                  ? "var(--status-warning-rich)"
                  : "var(--status-danger-alt)"
              : undefined,
        }}
        className={`label ${status === "validating" ? "validating-text" : ""} ${
          status === "error" ? "error" : ""
        }`}
      >
        {getText()}
      </p>

      <p
        style={{ color: "var(--text-secondary)" }}
        className={`result-message ${status !== "validating" ? "hidden" : ""}`}
      >
        running hybrid triage &amp; live search…
      </p>

      <p className={`result-message ${status !== "result" ? "hidden" : ""}`}>
        {result &&
          getVerdictPhrase({
            verdict: result.verdict,
            validator: result.validator,
            score: result.score,
            confidence_level: result.confidence_level,
          })}
      </p>
      <p
        style={{ fontSize: "12px", fontWeight: "400" }}
        className={`error-message ${status !== "error" ? "hidden" : ""}`}
      >
        {errorMessage}
      </p>
    </div>
  );
};

export default ValidateText;
