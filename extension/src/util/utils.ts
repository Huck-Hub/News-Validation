type VerdictPhraseInput = {
  verdict?: string | null;
  validator?: string | null;
  score?: number | null;
  confidence_level?: string | null;
};

export function getVerdictPhrase(input: VerdictPhraseInput): string {
  const verdict = (input.verdict ?? "").toLowerCase();
  const validator = (input.validator ?? "").toLowerCase();
  const score = Number(input.score ?? 0);

  if (verdict.includes("contradicted") || verdict.includes("incorrect")) {
    return "This news appears false";
  }

  if (verdict.includes("conflicting")) {
    return "This news has conflicting details";
  }

  if (verdict.includes("insufficient")) {
    return "This news lacks enough evidence";
  }

  if (verdict.includes("rumor") || verdict.includes("rumour")) {
    return "This news may be a rumor";
  }

  if (verdict.includes("unverified") || verdict.includes("unconfirmed")) {
    return "This news is unverified";
  }

  if (validator === "opinion" || verdict.includes("subjective")) {
    return "This news is mostly opinion";
  }

  if (
    verdict.includes("corroborated") ||
    verdict.includes("confirmed") ||
    verdict.includes("official") ||
    verdict.includes("supported")
  ) {
    if (score >= 85) {
      return "This news is confirmed";
    }

    if (score >= 70) {
      return "This news appears true";
    }

    return "This news is mostly supported";
  }

  if (verdict.includes("reported") || verdict.includes("partially")) {
    return "This news is partly supported";
  }

  if (score >= 85) {
    return "This news is confirmed";
  }

  if (score >= 70) {
    return "This news appears true";
  }

  if (score >= 50) {
    return "This news is partly supported";
  }

  return "This news is unverified";
}

export function formatScore(score: number) {
  const numericScore = Number(score);

  if (!Number.isFinite(numericScore)) {
    return {
      score: 0,
      state: "error",
    };
  }

  const roundedScore = Math.round(numericScore);

  let state = "error";

  if (roundedScore >= 75) {
    state = "success";
  } else if (roundedScore >= 50) {
    state = "warning";
  }

  return {
    score: roundedScore,
    state,
  };
}

const MIN_CHARS = 80;
const MAX_CHARS = 5000;

const formatArticleText = (text: string) => {
  return text
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'");
};

export async function submitText({
  setError,
  text,
  fun,
}: {
  setError: (e: string | null) => void;
  text: string;
  fun: (e: string) => void;
}) {
  const formattedText = formatArticleText(text);
  const charCount = formattedText.length;

  setError(null);

  if (!formattedText) {
    setError("Paste some news text first.");
    return;
  }

  if (charCount < MIN_CHARS) {
    setError(
      `Text is too short. Add at least ${MIN_CHARS - charCount} more characters.`,
    );
    return;
  }

  if (charCount > MAX_CHARS) {
    setError(`Text is too long. Keep it under ${MAX_CHARS} characters.`);
    return;
  }

  await fun(formattedText);
}
