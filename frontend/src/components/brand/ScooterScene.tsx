import ScooterRider from "./ScooterRider";

/** Home, road, workshop: what the service does, in one picture. Original artwork. */
export default function ScooterScene({ className = "" }: { className?: string }) {
  const ink = "#16241d";
  const green = "#0b5d3b";
  return (
    <svg
      viewBox="0 0 760 400"
      className={className}
      style={{ overflow: "visible" }}
      role="img"
      aria-label="A mechanic rides a customer's scooter from their home to the workshop"
    >
      {/* home */}
      <g stroke={ink} strokeWidth="4" strokeLinejoin="round">
        <path d="M36 344V176h150v168z" fill="#fff" />
        <path d="M24 180 111 112l87 68z" fill="#c8402a" />
        <path d="M92 344v-88h44v88z" fill={green} />
        <path d="M54 206h30v34H54zM140 206h30v34h-30z" fill="#bfe3f2" />
        <path d="M69 206v34M155 206v34" />
      </g>
      <g stroke={ink} strokeWidth="4" strokeLinecap="round">
        <path d="M214 344v-62" />
        <circle cx="214" cy="258" r="34" fill="#2f8f5f" />
      </g>

      {/* workshop */}
      <g stroke={ink} strokeWidth="4" strokeLinejoin="round">
        <path d="M548 344V150h190v194z" fill="#fff" />
        <path d="M536 150h214v-38H536z" fill={green} />
        <path d="M572 344V204h142v140z" fill="#dfe8e2" />
        <path d="M572 204h142v44H572z" fill="#b9c8bf" />
        <path d="M572 218h142M572 233h142" strokeWidth="3" />
      </g>
      <text x="643" y="139" textAnchor="middle" fontSize="23" fontWeight="700" fill="#fff" fontFamily="Anek Latin, sans-serif">
        Workshop
      </text>
      <g fill="none" stroke={ink} strokeWidth="5" strokeLinecap="round">
        <path d="M596 270v36M620 270v36M590 268h36" />
        <path d="M676 344v-34h30v34" fill="#c8402a" strokeWidth="4" strokeLinejoin="round" />
        <path d="M676 326h30" strokeWidth="4" />
      </g>

      {/* road */}
      {/* wider than the picture, so it can run across the whole page */}
      <path d="M-2400 346h5600v54H-2400z" fill={ink} />
      <path d="M-2380 374h5560" stroke="#ffc61a" strokeWidth="5" strokeDasharray="42 30" />

      {/* rider and scooter */}
      <g className="ride-in" strokeLinecap="round" strokeLinejoin="round">
        <ScooterRider />
      </g>
    </svg>
  );
}
