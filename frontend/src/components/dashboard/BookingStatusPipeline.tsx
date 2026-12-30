import type { BookingStatus } from "../../types";
import { PIPELINE_STEPS, pipelineStepIndex } from "../../lib/bookingPipeline";

export default function BookingStatusPipeline({ status }: { status: BookingStatus }) {
  const current = pipelineStepIndex(status);

  return (
    <div
      className="booking-pipeline"
      role="list"
      aria-label="Booking progress"
    >
      {PIPELINE_STEPS.map((step, i) => {
        const done = current > i;
        const active = current === i;
        const pending = current < i;
        return (
          <div
            key={step.key}
            role="listitem"
            aria-current={active ? "step" : undefined}
            className={`booking-pipeline-step ${
              active ? "is-active" : done ? "is-done" : pending ? "is-pending" : ""
            }`}
          >
            <span className="booking-pipeline-label">{step.label}</span>
          </div>
        );
      })}
    </div>
  );
}