import { useParams } from "react-router-dom";
import BookingBillingPanel from "../../components/BookingBillingPanel";

/** Dedicated billing / estimate / UPI view — open `/bookings/:id/billing` in a new browser tab */
export default function BookingBillingPage() {
  const { id } = useParams();
  const bookingId = Number(id);

  if (!Number.isFinite(bookingId)) {
    return <p className="p-4 text-sm">Invalid booking id</p>;
  }

  return (
    <div className="min-h-dvh bg-[var(--color-surface)]">
      <div className="mx-auto max-w-2xl px-4 py-6">
        <BookingBillingPanel bookingId={bookingId} standalone />
      </div>
    </div>
  );
}