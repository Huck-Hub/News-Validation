import type { KeySignal } from "../../types";

type SignalCardProps = {
  signal: KeySignal;
};

const formatSignalValue = (value: KeySignal["value"]) => {
  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }

  if (typeof value === "number") {
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }

  return value ?? "-";
};

const getSignalClassName = (level: KeySignal["level"]) => {
  if (level === "good") return "score score--success";
  if (level === "bad") return "score score--error";
  return "score score--warning";
};

const SignalCard = ({ signal }: SignalCardProps) => {
  return (
    <div className="signal-card">
      <div>
        <header>{signal.label}</header>
        <p className={getSignalClassName(signal.level)}>
          {formatSignalValue(signal.value)}
          {typeof signal.value === "number" && signal.key !== "contradictions"
            ? "%"
            : ""}
        </p>
        <div className="text">{signal.detail}</div>
      </div>
    </div>
  );
};

export default SignalCard;
