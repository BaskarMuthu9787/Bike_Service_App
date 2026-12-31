import type { BookingStatus } from "../../types";
import { PIPELINE_STEPS, pipelineStepIndex } from "../../lib/bookingPipeline";

export default function BookingStatusPipeline({ status }: { status: BookingStatus }) {
  const current = pipelineStepIndex(status);

  return (
    <ol className="grid grid-cols-4 gap-1 p-0" aria-label="Booking progress">
      {PIPELINE_STEPS.map((step, i) => (
        <li key={step.key} className="list-none" aria-current={current === i ? "step" : undefined}>
          <span className="steps-bar">
            <span className={current > i ? "is-done" : current === i ? "is-active" : ""} />
          </span>
          <span className={`mt-1.5 block text-sm leading-tight ${current === i ? "font-bold" : "text-muted"}`}>
            {step.label}
          </span>
        </li>
      ))}
    </ol>
  );
}
