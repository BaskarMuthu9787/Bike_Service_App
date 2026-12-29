import type { NotificationItem } from "../types";

/** The page where the person who got the alert has to act. */
export function notificationPath(notification: Pick<NotificationItem, "data">): string | null {
  const screen = notification.data?.screen;
  if (screen === "disputes") return "/admin/disputes";
  const bookingId = notification.data?.booking_id;
  if (!bookingId) return null;
  if (screen === "billing") return `/bookings/${bookingId}/billing`;
  if (screen === "work-approval") return `/bookings/${bookingId}/work-approval`;
  return `/bookings/${bookingId}`;
}
