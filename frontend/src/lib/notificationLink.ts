import type { NotificationItem } from "../types";

/** The page where the person who got the alert has to act. */
export function notificationPath(notification: Pick<NotificationItem, "data">): string | null {
  const screen = notification.data?.screen;
  if (screen === "showroom") return "/showroom";
  if (screen === "showrooms") return "/admin/showrooms";
  if (screen === "mechanics") return "/admin/mechanics";
  if (screen === "disputes") return "/admin/disputes";
  // A finished run: the booking itself is no longer open to the colleague.
  if (screen === "runs") return "/mechanic";
  const bookingId = notification.data?.booking_id;
  if (!bookingId) return null;
  if (screen === "billing") return `/bookings/${bookingId}/billing`;
  if (screen === "work-approval") return `/bookings/${bookingId}/work-approval`;
  return `/bookings/${bookingId}`;
}
