import type { Booking, BookingRepairOption, EstimateItem } from "../types";
import { tripFeeDetail } from "./tripFee";

const GST_PCT = Number(import.meta.env.VITE_GST_PERCENT) || 18;

export type BillSectionLine = {
  id: string;
  label: string;
  detail?: string;
  amount: number;
  muted?: boolean;
};

export type FinalBillSections = {
  logistics: BillSectionLine[];
  labour: BillSectionLine[];
  parts: BillSectionLine[];
  repairsReference: BillSectionLine[];
  other: BillSectionLine[];
  subtotal: number;
  gstAmount: number;
  platformFee: number;
  discount: number;
  advance: number;
  total: number;
  due: number;
  gstPercent: number;
};

function n(v: string | number | undefined | null): number {
  return Number(v ?? 0) || 0;
}

export function buildFinalBillSections(booking: Booking): FinalBillSections {
  const items = booking.estimate_items ?? [];
  const logistics: BillSectionLine[] = [];
  const serviceMode = booking.service_mode || (booking.requires_pickup ? "pickup" : "workshop_visit");

  if (serviceMode === "pickup") {
    const pKm = n(booking.pickup_distance_km);
    logistics.push({
      id: "pickup",
      label: "Pickup (workshop → your location)",
      detail: pKm ? tripFeeDetail(pKm, n(booking.pickup_fee), booking.vertical) : undefined,
      amount: n(booking.pickup_fee),
    });
    const dKm = n(booking.drop_distance_km);
    const dropAmount = n(booking.drop_fee);
    let dropLabel = "Return delivery";
    if (booking.drop_mode === "workshop_pickup") {
      dropLabel = "Return — collect at workshop";
    } else if (booking.drop_mode === "return_to_pickup") {
      dropLabel = "Return delivery (to pickup address)";
    } else if (booking.drop_mode === "return_to_custom") {
      dropLabel = "Return delivery (to chosen address)";
    } else {
      dropLabel = "Return delivery (choose option before pay)";
    }
    logistics.push({
      id: "drop",
      label: dropLabel,
      detail:
        booking.drop_mode && booking.drop_mode !== "workshop_pickup" && dKm
          ? tripFeeDetail(dKm, dropAmount, booking.vertical)
          : booking.drop_mode === "workshop_pickup"
            ? "No delivery fee"
            : !booking.drop_mode
              ? "Required before final payment"
              : undefined,
      amount: dropAmount,
      muted: !booking.drop_mode,
    });
  }

  const labour: BillSectionLine[] = [];
  const parts: BillSectionLine[] = [];
  const other: BillSectionLine[] = [];

  for (const i of items) {
    const line: BillSectionLine = {
      id: `item-${i.id}`,
      label: i.description,
      detail: i.item_type,
      amount: n(i.total_price),
    };
    if (i.item_type === "labour") labour.push(line);
    else if (i.item_type === "part") parts.push(line);
    else other.push(line);
  }

  const repairsReference: BillSectionLine[] = [];
  for (const o of booking.repair_options ?? []) {
    const opt = o as BookingRepairOption;
    const labourAmt = n(opt.labour_amount);
    const partsAmt = n(opt.parts_amount);
    const decision = opt.customer_decision;
    if (decision === "deferred") {
      repairsReference.push({
        id: `repair-${opt.id}`,
        label: opt.display_label || opt.description || opt.work_type,
        detail: "Deferred — not on this bill",
        amount: labourAmt + partsAmt,
        muted: true,
      });
    } else if (decision === "approved" && labourAmt + partsAmt > 0) {
      const onBill = items.some(
        (i) =>
          i.description.includes(opt.description || "") ||
          i.description.includes(String(opt.work_type)),
      );
      if (!onBill) {
        repairsReference.push({
          id: `repair-ref-${opt.id}`,
          label: opt.display_label || opt.description || opt.work_type,
          detail: "Approved (included in labour/parts above)",
          amount: labourAmt + partsAmt,
        });
      }
    }
  }

  const labourSum = labour.reduce((s, l) => s + l.amount, 0);
  const partsSum = parts.reduce((s, l) => s + l.amount, 0);
  const otherSum = other.reduce((s, l) => s + l.amount, 0);
  const logisticsSum = logistics.reduce((s, l) => s + l.amount, 0);

  const subtotal = labourSum + partsSum + otherSum + logisticsSum;
  const gstAmount = n(booking.gst_amount) || (subtotal * GST_PCT) / 100;
  const platformFee = n(booking.platform_fee);
  const discount = n(booking.discount_amount);
  const advance = n(booking.advance_paid);
  const total = n(booking.total_amount);
  const due = n(booking.amount_due);

  return {
    logistics,
    labour,
    parts,
    repairsReference,
    other,
    subtotal,
    gstAmount,
    platformFee,
    discount,
    advance,
    total,
    due,
    gstPercent: GST_PCT,
  };
}

/** Before the final payment the money received is an advance; afterwards it is the whole payment. */
export function paidLabel(booking: Booking): string {
  const paidInFull = Boolean(booking.paid_at) && n(booking.amount_due) <= 0;
  return paidInFull ? "Total paid" : "Advance paid";
}

/** The advance already pays the whole bill, so there is nothing to send by UPI. */
export function advanceCoversBill(booking: Booking): boolean {
  return n(booking.total_amount) > 0 && n(booking.advance_paid) > 0 && n(booking.amount_due) <= 0;
}

/** Why the final payment is locked, or null when the customer can pay. */
export function payBlockReason(booking: Booking): string | null {
  const serviceMode = booking.service_mode || (booking.requires_pickup ? "pickup" : "workshop_visit");
  if (booking.bill_change_pending) {
    return "This bill needs your approval. Accept it above to unlock payment.";
  }
  if (serviceMode === "pickup" && !booking.drop_mode) {
    return "Save your return delivery choice above to unlock final payment (its fee is added to your total).";
  }
  return null;
}

export function canPayFinal(booking: Booking): boolean {
  return payBlockReason(booking) === null;
}

import type { BookingStatus } from "../types";
import { ownerCanEditBillStatus } from "./billingJourney";

export function ownerCanEditBill(status: string): boolean {
  return ownerCanEditBillStatus(status as BookingStatus);
}

export {
  ownerCanEditBillStatus,
  billEditPhase,
  billEditPhaseMessage,
  type BillEditPhase,
} from "./billingJourney";