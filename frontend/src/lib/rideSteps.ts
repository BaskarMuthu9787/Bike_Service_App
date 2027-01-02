import type { Booking, BookingStatus } from "../types";
import { partsOnTheWay, showDate } from "./carParts";
import {
  JOB_STEP_LABELS,
  buildJobDisplayTimeline,
  isDoorstepReturnBooking,
  jobTimelineIndex,
  type JobTimelineStep,
} from "./jobTimeline";
import { hasApprovedRepairs } from "./repairApproval";

/** What happens in each step: while it runs, once it is done, and before it starts. */
const STEP_TEXT: Partial<Record<JobTimelineStep, { now: string; done?: string; later?: string }>> = {
  requested: {
    now: "The request is sent. The mechanic is reading it.",
    done: "The request was sent to the mechanic.",
  },
  accepted: {
    now: "The mechanic said yes and will set off soon.",
    done: "The mechanic said yes to the job.",
    later: "The mechanic says yes to the job.",
  },
  on_the_way: {
    now: "The mechanic is travelling now.",
    done: "The mechanic travelled to the vehicle.",
    later: "The mechanic will travel to the vehicle.",
  },
  vehicle_picked_up: {
    now: "The vehicle is handed over and its photos are saved.",
    done: "The vehicle was handed over and its photos were saved.",
    later: "The vehicle will be handed over, with photos and an OTP.",
  },
  on_the_way_to_workshop: {
    now: "The vehicle is going to the workshop.",
    done: "The vehicle was taken to the workshop.",
    later: "The vehicle will go to the workshop.",
  },
  in_service: {
    now: "The vehicle is in the workshop, being checked and repaired.",
    done: "The mechanic checked the vehicle in the workshop.",
    later: "The mechanic will check the vehicle.",
  },
  awaiting_repair_approval: {
    now: "The repair list is ready. The customer chooses what to do now.",
    done: "The customer chose which repairs to do.",
    later: "The customer will get a list of repairs with prices to choose from.",
  },
  repair_finished: {
    now: "The approved repairs are done. The bill is next.",
    done: "The approved repairs were done.",
    later: "The approved repairs will be done.",
  },
  waiting_approval: {
    now: "The final bill is sent. The customer checks and accepts it.",
    done: "The customer accepted the final bill.",
    later: "The final bill will be sent for the customer to check.",
  },
  delivery_method: {
    now: "The customer chooses: collect the vehicle, or have it delivered.",
    done: "The customer chose how to get the vehicle back.",
    later: "The customer will choose to collect the vehicle or have it delivered.",
  },
  payment_pending: {
    now: "The bill is accepted. Payment by UPI is next.",
    done: "The customer paid the bill.",
    later: "The customer will pay the accepted bill by UPI.",
  },
  paid: {
    now: "Payment is received.",
    done: "Payment was received.",
    later: "The mechanic will confirm the payment.",
  },
  return_from_workshop: {
    now: "The vehicle is being collected from the workshop.",
    done: "The vehicle was collected from the workshop.",
    later: "The vehicle will be collected from the workshop.",
  },
  return_on_the_way: {
    now: "The vehicle is on its way back.",
    done: "The vehicle was brought back.",
    later: "The vehicle will be brought back.",
  },
  return_delivered: {
    now: "The vehicle is back with its owner.",
    done: "The vehicle was handed back to its owner.",
    later: "The vehicle will be handed back, with an OTP.",
  },
  closed: { now: "The job is complete.", later: "The job will be marked complete." },
};

export interface RideStep {
  key: JobTimelineStep;
  label: string;
  state: "done" | "now" | "later";
  text: string;
  /** When the job reached this step. */
  at?: string;
}

/** Every step of a job, and which one is running. `current` is -1 for a cancelled or rejected job. */
export function rideSteps(booking: Booking, status: BookingStatus = booking.status) {
  const mode = booking.service_mode || (booking.requires_pickup ? "pickup" : "workshop_visit");
  const keys = buildJobDisplayTimeline(mode, isDoorstepReturnBooking(booking));
  const current = jobTimelineIndex(status, booking, keys);
  const finished = current === keys.length - 1;
  // Approving the list puts the job back to "In service", so the approval step is over before it is passed.
  const approvalDone = status === "in_service" && hasApprovedRepairs(booking);
  const steps = keys.map((key, i): RideStep => {
    const text = STEP_TEXT[key]!;
    const change = booking.status_history?.filter((h) => h.to_status === key && h.from_status !== key).at(-1);
    const over = i < current || (approvalDone && key === "awaiting_repair_approval");
    return {
      key,
      label: JOB_STEP_LABELS[key],
      state: over || (finished && i === current) ? "done" : i === current ? "now" : "later",
      text: (over ? text.done : i > current ? text.later : undefined) || text.now,
      at: over || i === current ? change?.created_at : undefined,
    };
  });
  const waiting = booking.cancellation_return_pending ? [] : partsOnTheWay({ status, car_parts: booking.car_parts });
  if (waiting.length > 0 && steps[current]) {
    const last = waiting.map((p) => p.expected_on ?? "").sort().at(-1);
    steps[current].label = "Waiting for parts";
    steps[current].text =
      `${waiting.map((p) => p.name).join(", ")} ${waiting.length > 1 ? "are" : "is"} ordered from the showroom.` +
      (last ? ` Expected by ${showDate(last)}.` : "");
  }
  const next = steps.find((s, i) => i > current && s.state === "later");
  return { steps, current, next, finished };
}
