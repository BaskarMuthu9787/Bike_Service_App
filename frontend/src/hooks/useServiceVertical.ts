import { useOutletContext } from "react-router-dom";
import { useAppSelector } from "./redux";
import type { ServiceVertical } from "../types";

export function useServiceVertical(): ServiceVertical {
  const fromOutlet = useOutletContext<{ vertical?: ServiceVertical } | undefined>();
  const fromStore = useAppSelector((s) => s.vertical.current);
  return fromOutlet?.vertical ?? fromStore ?? "bike";
}