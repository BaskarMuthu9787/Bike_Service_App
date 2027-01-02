import {
  Build,
  CheckCircle,
  CurrencyRupee,
  FactCheck,
  Flag,
  Handyman,
  HomeRepairService,
  HomeWork,
  Key,
  LocalShipping,
  ReceiptLong,
  Send,
  SportsMotorsports,
  Storefront,
  ThumbUp,
  TwoWheeler,
} from "@mui/icons-material";
import type { SvgIconProps } from "@mui/material";
import type { ComponentType } from "react";
import type { JobTimelineStep } from "../../lib/jobTimeline";

const ICONS: Partial<Record<JobTimelineStep, ComponentType<SvgIconProps>>> = {
  requested: Send,
  accepted: ThumbUp,
  on_the_way: SportsMotorsports,
  vehicle_picked_up: Key,
  on_the_way_to_workshop: Storefront,
  in_service: Build,
  awaiting_repair_approval: FactCheck,
  repair_finished: Handyman,
  waiting_approval: ReceiptLong,
  delivery_method: LocalShipping,
  payment_pending: CurrencyRupee,
  paid: CheckCircle,
  return_from_workshop: HomeRepairService,
  return_on_the_way: TwoWheeler,
  return_delivered: HomeWork,
  closed: Flag,
};

export default function StepIcon({ step }: { step: JobTimelineStep }) {
  const Icon = ICONS[step] || CheckCircle;
  return <Icon aria-hidden fontSize="inherit" />;
}
