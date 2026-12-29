import { useAppSelector } from "../../hooks/redux";
import BookingsPage from "../bookings/BookingsPage";
import PartsSearchPage from "../parts/PartsSearchPage";
import LegacyCustomerRedirect from "./LegacyCustomerRedirect";

/** /bookings — customers → bike/car list; mechanics, admins → job list */
export function BookingsRouteEntry() {
  const role = useAppSelector((s) => s.auth.user?.role);
  if (role === "customer") return <LegacyCustomerRedirect />;
  return <BookingsPage />;
}

/** /parts — customers → bike/car parts; mechanics, admins → parts search */
export function PartsRouteEntry() {
  const role = useAppSelector((s) => s.auth.user?.role);
  if (role === "customer") return <LegacyCustomerRedirect />;
  return <PartsSearchPage />;
}