import {
  AcUnit,
  BatteryChargingFull,
  Bolt,
  Build,
  CarCrash,
  DirectionsCar,
  FormatPaint,
  Handyman,
  Link as ChainLink,
  LocalShipping,
  OilBarrel,
  Settings,
  StopCircle,
  Toll,
  TireRepair,
  TwoWheeler,
  WarningAmber,
} from "@mui/icons-material";
import type { SvgIconProps } from "@mui/material";
import type { ComponentType } from "react";

const ICONS: Record<string, ComponentType<SvgIconProps>> = {
  general_service: Build,
  periodic_service: Build,
  breakdown: WarningAmber,
  car_breakdown: WarningAmber,
  puncture: TireRepair,
  tyre_alignment: TireRepair,
  battery: BatteryChargingFull,
  engine: Settings,
  brake: StopCircle,
  oil_change: OilBarrel,
  chain: ChainLink,
  clutch: Toll,
  accident_repair: CarCrash,
  pickup_service: LocalShipping,
  ac_service: AcUnit,
  denting_painting: FormatPaint,
  car_electrical: Bolt,
  custom: Handyman,
  bike: TwoWheeler,
  car: DirectionsCar,
};

export default function ServiceIcon({ service, ...props }: { service: string } & SvgIconProps) {
  const Icon = ICONS[service] || Build;
  return <Icon aria-hidden {...props} />;
}
