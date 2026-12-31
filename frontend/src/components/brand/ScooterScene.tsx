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
        <g className="wheel">
          <circle cx="302" cy="332" r="29" fill={ink} />
          <circle cx="302" cy="332" r="14" fill="#dfe8e2" />
          <path d="M302 318v28M288 332h28" stroke={ink} strokeWidth="3" />
        </g>
        <g className="wheel">
          <circle cx="468" cy="332" r="29" fill={ink} />
          <circle cx="468" cy="332" r="14" fill="#dfe8e2" />
          <path d="M468 318v28M454 332h28" stroke={ink} strokeWidth="3" />
        </g>
        {/* exhaust */}
        <path d="M268 330h66" stroke="#8b9a91" strokeWidth="11" />
        {/* front fork and handlebar */}
        <path d="M468 330 436 206" stroke={ink} strokeWidth="9" />
        <path d="M438 208h-26" stroke={ink} strokeWidth="8" />
        <path d="M441 200l14-26" stroke={ink} strokeWidth="4" />
        <circle cx="456" cy="170" r="8" fill="#bfe3f2" stroke={ink} strokeWidth="4" />
        {/* body */}
        <path
          d="M262 270c0-20 16-32 38-32h66l10 62h46l-4-84c0-10 26-14 32-2 10 26 12 52 14 74 2 22-12 34-32 34h-94c-4-18-20-26-38-26-20 0-34 8-38 24-2-14 0-34 0-50z"
          fill={green}
          stroke={ink}
          strokeWidth="4"
        />
        <path d="M434 298c10-14 58-18 68 14-18-8-46-6-62 6z" fill={green} stroke={ink} strokeWidth="4" />
        <path d="M284 262h62" stroke="#a9dcc0" strokeWidth="5" />
        {/* head and tail lamps */}
        <circle cx="452" cy="220" r="11" fill="#fff" stroke={ink} strokeWidth="4" />
        <path d="M262 262v16" stroke="#e2452b" strokeWidth="8" />
        {/* seat */}
        <path d="M272 236c4-16 24-16 46-14l48 2c10 0 12 14 2 16h-90c-4 0-7 0-6-4z" fill={ink} />
        {/* rider: far-side leg, body, arm, helmet */}
        <path d="M338 222 388 236 392 296h24" fill="none" stroke="#2c4a7c" strokeWidth="23" />
        <path d="M400 306h28" stroke={ink} strokeWidth="13" />
        <path d="M322 226c-6-40 0-70 22-88 16-6 32 0 38 14 2 26-6 50-12 74z" fill="#ffffff" stroke={ink} strokeWidth="4" />
        <path d="M358 162 384 196 424 204" fill="none" stroke={ink} strokeWidth="22" />
        <path d="M358 162 384 196 418 203" fill="none" stroke="#ffffff" strokeWidth="14" />
        <circle cx="426" cy="204" r="8" fill="#8a5a3c" stroke={ink} strokeWidth="3" />
        <path d="M336 112c0-24 18-40 42-38 22 2 34 18 32 40l-6 18c-22 8-48 6-64-4z" fill="#e2452b" stroke={ink} strokeWidth="4" />
        <path d="M378 96h32c2 8 0 18-2 26h-24c-8-4-10-18-6-26z" fill="#bfe3f2" stroke={ink} strokeWidth="4" />
        {/* plate */}
        <g transform="translate(222 280)">
          <path d="M40 8H28" stroke={ink} strokeWidth="5" />
          <rect x="-14" y="-8" width="44" height="30" rx="4" fill="#fff" stroke={ink} strokeWidth="3.500" />
          <text x="8" y="5" textAnchor="middle" fontSize="12" fontWeight="800" fill={ink} fontFamily="Anek Latin, sans-serif">TN 09</text>
          <text x="8" y="17" textAnchor="middle" fontSize="12" fontWeight="800" fill={ink} fontFamily="Anek Latin, sans-serif">2027</text>
        </g>
      </g>
    </svg>
  );
}
