import type { Booking, BookingStatus } from "../types";
import { canPayFinal } from "./finalBill";

export type BillingJourneyStepId =
  | "final_bill"
  | "delivery_method"
  | "payment"
  | "return_execution";

export type BillingJourneyStep = {
  id: BillingJourneyStepId;
  label: string;
  description: string;
};

export type BillEditPhase = "before_send" | "after_send" | "locked";

export function billEditPhase(status: BookingStatus): BillEditPhase {
  if (status === "in_service" || status === "repair_finished") return "before_send";
  if (status === "waiting_approval" || status === "payment_pending") return "after_send";
  return "locked";
}

export function ownerCanEditBillStatus(status: BookingStatus): boolean {
  return billEditPhase(status) !== "locked";
}

export function billingJourneySteps(booking: Booking): BillingJourneyStep[] {
  const serviceMode =
    booking.service_mode || (booking.requires_pickup ? "pickup" : "workshop_visit");
  const steps: BillingJourneyStep[] = [
    {
      id: "final_bill",
      label: "1. Final bill",
      description: "Labour, parts, pickup fee, taxes — owner sends estimate to customer.",
    },
  ];
  if (serviceMode === "pickup") {
    steps.push({
      id: "delivery_method",
      label: "2. Delivery method",
      description:
        "Customer chooses workshop pickup or doorstep return; return km fee is added to the bill.",
    });
  }
  steps.push({
    id: "payment",
    label: serviceMode === "pickup" ? "3. Payment" : "2. Payment",
    description: "Customer pays amount due via UPI; owner confirms receipt.",
  });
  if (serviceMode === "pickup") {
    steps.push({
      id: "return_execution",
      label: "4. Return handover",
      description: "After pay: collect at workshop or run return delivery legs.",
    });
  }
  return steps;
}

export function activeBillingJourneyStep(
  booking: Booking,
): BillingJourneyStepId {
  const status = booking.status as BookingStatus;
  const serviceMode =
    booking.service_mode || (booking.requires_pickup ? "pickup" : "workshop_visit");

  if (["paid", "return_from_workshop", "return_on_the_way", "return_delivered", "closed"].includes(status)) {
    return serviceMode === "pickup" ? "return_execution" : "payment";
  }
  if (["waiting_approval", "payment_pending", "completed"].includes(status)) {
    if (booking.bill_change_pending) return "final_bill";
    if (serviceMode === "pickup" && !canPayFinal(booking)) {
      return "delivery_method";
    }
    return "payment";
  }
  if (status === "in_service" || status === "awaiting_repair_approval" || status === "repair_finished") {
    return "final_bill";
  }
  return "final_bill";
}

export function billEditPhaseMessage(phase: BillEditPhase): string {
  switch (phase) {
    case "before_send":
      return "You can edit amounts before sending the estimate. Use Submit estimate when ready, or adjust lines below.";
    case "after_send":
      return "Bill sent to customer — you can still adjust amounts until they pay. If you raise the bill or add an item, the customer must accept it again before paying.";
    default:
      return "Bill is locked after payment is captured.";
  }
}