import type { ReactNode } from "react";

type CategoryCardProps = {
  children: ReactNode;
};

const CategoryCard = ({ children }: CategoryCardProps) => {
  return (
    <div className="category-card">
      <p>{children}</p>
    </div>
  );
};

export default CategoryCard;
