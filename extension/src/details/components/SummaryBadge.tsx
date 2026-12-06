import type { ReactNode } from "react";

type SummaryBadgeProps = {
  children: ReactNode;
};

const SummaryBadge = ({ children }: SummaryBadgeProps) => {
  return (
    <div className="summary-badge">
      <p>{children}</p>
    </div>
  );
};

export default SummaryBadge;
