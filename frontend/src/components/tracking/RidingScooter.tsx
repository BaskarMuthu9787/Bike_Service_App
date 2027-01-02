import ScooterRider from "../brand/ScooterRider";

/** The man riding his scooter. While a job is running he never stops. */
export default function RidingScooter({ riding = true, className = "" }: { riding?: boolean; className?: string }) {
  return (
    <svg
      viewBox="204 54 300 310"
      className={`riding-scooter ${riding ? "is-riding" : ""} ${className}`}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <g className="riding-scooter__body">
        <ScooterRider />
      </g>
    </svg>
  );
}
