import { formatPlate } from "../../lib/numberPlate";

export default function NumberPlate({
  registration,
  size = "sm",
}: {
  registration?: string | null;
  size?: "sm" | "md" | "lg";
}) {
  const text = formatPlate(registration);
  if (!text) return null;
  return (
    <span className={`number-plate number-plate--${size}`}>
      <span className="number-plate__ind" aria-hidden>
        IND
      </span>
      <span className="number-plate__no">{text}</span>
    </span>
  );
}
