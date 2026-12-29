import { Navigate } from "react-router-dom";
import { useAppSelector } from "../../hooks/redux";
import { customerHome } from "../../lib/verticalPaths";

/** Sends legacy /dashboard URLs to the active bike or car console. */
export default function LegacyCustomerRedirect() {
  const vertical = useAppSelector((s) => s.vertical.current);
  const user = useAppSelector((s) => s.auth.user);
  const pref = user?.preferred_vertical;
  const target = vertical || (pref === "car" || pref === "bike" ? pref : null);
  return <Navigate to={customerHome(target)} replace />;
}