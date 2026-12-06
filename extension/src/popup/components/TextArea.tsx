// import { useState } from "react";
import { submitText } from "../../util/utils";

type TextAreaProps = {
  status: string;
  text: string;
  error: string | null;
  setError: (e: string | null) => void;
  errorMessage: string | null;
  setText: (e: string) => void;

  handleValidate: (text: string) => void | Promise<void>;
};

// const MIN_CHARS = 80;
// const MAX_CHARS = 5000;

// const formatArticleText = (text: string) => {
//   return text
//     .trim()
//     .replace(/\s+/g, " ")
//     .replace(/[“”]/g, '"')
//     .replace(/[‘’]/g, "'");
// };

const TextArea = ({
  status,
  handleValidate,
  text,
  setText,
  error,
  setError,
}: TextAreaProps) => {
  // const [error, setError] = useState<string | null>(null);

  // const formattedText = formatArticleText(text);
  // const charCount = formattedText.length;
  const isValidating = status === "validating";

  // const submitText = async () => {
  //   setError(null);

  //   if (!formattedText) {
  //     setError("Paste some news text first.");
  //     return;
  //   }

  //   if (charCount < MIN_CHARS) {
  //     setError(
  //       `Text is too short. Add at least ${MIN_CHARS - charCount} more characters.`,
  //     );
  //     return;
  //   }

  //   if (charCount > MAX_CHARS) {
  //     setError(`Text is too long. Keep it under ${MAX_CHARS} characters.`);
  //     return;
  //   }

  //   await handleValidate(formattedText);
  // };

  return (
    <div className="text-area-wrap">
      <textarea
        className={`text-area ${error ? "text-area--error" : ""}`}
        placeholder="Paste and Search"
        value={text}
        disabled={isValidating}
        onChange={(event) => {
          setText(event.target.value);
          if (error) setError(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            submitText({ fun: handleValidate, text: text, setError: setError });
          }
        }}
      />

      {error && (
        <p
          style={{ fontSize: "12px", textAlign: "center", textWrap: "wrap" }}
          className="text-area-error"
        >
          {error}
        </p>
      )}
    </div>
  );
};

export default TextArea;
