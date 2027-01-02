import { DirectionsCar } from "@mui/icons-material";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { rideSteps, type RideStep } from "../../lib/rideSteps";
import type { Booking, BookingStatus } from "../../types";
import RidingScooter from "./RidingScooter";
import StepIcon from "./StepIcon";

const POPUP_WIDTH = 270;
const STATE_TEXT: Record<RideStep["state"], string> = {
  now: "Running now",
  done: "Done",
  later: "Not started yet",
};
const STATE_CLASS: Record<RideStep["state"], string> = { now: "is-active", done: "is-done", later: "" };

const when = (at: string) =>
  new Date(at).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

/**
 * Every step of a job. The rider stays at the step that is really running and never leaves it; the
 * pop-up above him says what is happening. Pointing at another step shows that step in the pop-up.
 */
export default function RideTracker({
  booking,
  status,
  list = false,
}: {
  booking: Booking;
  status?: BookingStatus;
  /** Adds the folded list of every step. */
  list?: boolean;
}) {
  const { steps, current, finished } = rideSteps(booking, status);
  const isCar = booking.vertical === "car";
  const [pointed, setPointed] = useState<number | null>(null);
  // Starts at the first step and rides to the running one, also when the status changes live.
  const [arrived, setArrived] = useState(0);
  const [popup, setPopup] = useState({ left: 0, arrow: POPUP_WIDTH / 2 });
  const wrapRef = useRef<HTMLDivElement>(null);
  const roadRef = useRef<HTMLDivElement>(null);
  const shown = pointed ?? current;

  /** Keeps the pop-up over its step and inside the card, also while a phone scrolls the road. */
  const place = () => {
    const wrap = wrapRef.current?.getBoundingClientRect();
    const track = roadRef.current?.firstElementChild?.getBoundingClientRect();
    if (!wrap || !track) return;
    const middle = track.left - wrap.left + ((shown + 0.5) / steps.length) * track.width;
    const width = Math.min(POPUP_WIDTH, wrap.width);
    const left = Math.max(0, Math.min(wrap.width - width, middle - width / 2));
    setPopup({ left, arrow: Math.max(18, Math.min(width - 18, middle - left)) });
  };

  useLayoutEffect(() => {
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, steps.length]);

  useEffect(() => {
    if (current < 0) return;
    const t = window.setTimeout(() => setArrived(current), 200);
    const road = roadRef.current;
    if (road && road.scrollWidth > road.clientWidth) {
      const middle = ((current + 0.5) / steps.length) * road.scrollWidth;
      road.scrollTo?.({ left: middle - road.clientWidth / 2, behavior: "smooth" });
    }
    return () => window.clearTimeout(t);
  }, [current, steps.length]);

  if (current < 0) return null;
  const step = steps[shown];
  const next = steps[current + 1];
  const spot = `${((arrived + 0.5) / steps.length) * 100}%`;

  return (
    <div className="ride-tracker" ref={wrapRef} onMouseLeave={() => setPointed(null)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm text-muted">
        <span>
          Step {current + 1} of {steps.length}
        </span>
        {next && <span>Next: {next.label}</span>}
      </div>

      <div className="ride-popup-space">
        <div
          key={step.key}
          className={`ride-popup is-${step.state}`}
          role="status"
          style={{ left: popup.left, width: `min(${POPUP_WIDTH}px, 100%)` }}
        >
          <p className="ride-popup__state">
            <span aria-hidden />
            {STATE_TEXT[step.state]}
            {step.at ? `, ${when(step.at)}` : ""}
          </p>
          <p className="ride-popup__title">{step.label}</p>
          <p className="m-0 text-sm leading-snug">{step.text}</p>
          <span className="ride-popup__arrow" style={{ left: popup.arrow }} aria-hidden />
        </div>
      </div>

      <div className="ride-tracker__scroll" ref={roadRef} onScroll={place}>
        <div className="ride-tracker__track" style={{ minWidth: steps.length * 44 }}>
          <div className="ride-tracker__vehicle" style={{ "--spot": spot } as CSSProperties} aria-hidden>
            {isCar ? (
              <DirectionsCar className={`ride-tracker__car ${finished ? "" : "is-riding"}`} />
            ) : (
              <RidingScooter riding={!finished} />
            )}
          </div>
          <div className={`ride-tracker__road ${finished ? "" : "is-riding"}`} aria-hidden>
            <span style={{ width: spot }} />
          </div>
          <ol className="ride-tracker__steps" aria-label="Progress">
            {steps.map((s, i) => (
              <li key={s.key} aria-current={i === current ? "step" : undefined}>
                <button
                  type="button"
                  className={`ride-step ${STATE_CLASS[s.state]} ${i === current ? "is-current" : ""} ${i === pointed ? "is-pointed" : ""}`}
                  aria-label={`${s.label}. ${STATE_TEXT[s.state]}${s.at ? `, ${when(s.at)}` : ""}`}
                  onMouseEnter={() => setPointed(i)}
                  onFocus={() => setPointed(i)}
                  onBlur={() => setPointed(null)}
                  onClick={() => setPointed(i)}
                >
                  <span className="ride-step__mark">
                    <StepIcon step={s.key} />
                  </span>
                  <span className="ride-step__label">{s.label}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {list && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-semibold text-[var(--color-leaf)]">
            See all {steps.length} steps
          </summary>
          <ol className="mt-3 p-0">
            {steps.map((s, i) => (
              <li
                key={s.key}
                className={`ride-row ${STATE_CLASS[s.state]} ${i === current ? "is-current" : ""}`}
              >
                <span className="ride-step__mark" aria-hidden>
                  <StepIcon step={s.key} />
                </span>
                <span className="min-w-0 flex-1">{s.label}</span>
                {i === current && !isCar && (
                  <RidingScooter riding={!finished} className="ride-row__scooter" />
                )}
                <span className="text-sm text-muted">{s.at ? when(s.at) : ""}</span>
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
