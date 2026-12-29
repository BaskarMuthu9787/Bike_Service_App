import { useCallback, useEffect, useState } from "react";
import { useSnackbar } from "notistack";
import { useShareTripMutation } from "../app/api";
import { Button, Card } from "./ui";
import { roundGpsCoord } from "../lib/maps";
import type { Booking } from "../types";

type Props = {
  booking: Booking;
  role: "customer" | "mechanic";
  tripShareUrl?: string | null;
  fieldRunnerName?: string;
  onShared?: () => void;
};

const TRAVEL_STATUSES = new Set(["on_the_way", "return_on_the_way"]);

export default function BookingTripShare({
  booking,
  role,
  tripShareUrl,
  fieldRunnerName,
  onShared,
}: Props) {
  const { enqueueSnackbar } = useSnackbar();
  const [shareTrip, { isLoading }] = useShareTripMutation();
  const [geoDenied, setGeoDenied] = useState(false);

  const isPickup =
    booking.service_mode === "pickup" || (booking.service_mode == null && booking.requires_pickup);
  const active = isPickup && TRAVEL_STATUSES.has(booking.status);

  const url = tripShareUrl || booking.trip_share_url || "";

  const syncLocation = useCallback(() => {
    if (role !== "mechanic" || !active || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      () => setGeoDenied(false),
      () => setGeoDenied(true),
      { enableHighAccuracy: true, timeout: 12000 },
    );
  }, [role, active]);

  useEffect(() => {
    if (role === "mechanic" && active) syncLocation();
  }, [role, active, syncLocation]);

  if (!active && !url) return null;

  const legLabel =
    booking.trip_share_leg === "return" || booking.status === "return_on_the_way"
      ? "return delivery"
      : "pickup";

  const handleShare = () => {
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        setGeoDenied(false);
        try {
          await shareTrip({
            id: booking.id,
            latitude: roundGpsCoord(pos.coords.latitude),
            longitude: roundGpsCoord(pos.coords.longitude),
          }).unwrap();
          enqueueSnackbar("Trip link sent to customer", { variant: "success" });
          onShared?.();
        } catch (e: unknown) {
          const detail = (e as { data?: { detail?: string } })?.data?.detail;
          enqueueSnackbar(detail || "Could not share trip", { variant: "error" });
        }
      },
      () => {
        setGeoDenied(true);
        enqueueSnackbar("Allow location access to share your live route", { variant: "warning" });
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  return (
    <Card className="p-4 space-y-3 border border-[var(--color-leaf)]/30 bg-[var(--color-surface-muted)]/40">
      <h3 className="font-semibold text-sm">Google Maps trip ({legLabel})</h3>
      {role === "customer" && (
        <>
          <p className="text-xs text-muted">
            {fieldRunnerName ? (
              <>
                When <strong>{fieldRunnerName}</strong> shares the trip, open Google Maps to see their live driving
                route to you. You also get an in-app notification when the link is ready.
              </>
            ) : (
              <>
                When your mechanic shares the trip, open Google Maps to see the driving route from their position to
                you. Ask them to share again if they have moved.
              </>
            )}
          </p>
          {url ? (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="ui-btn ui-btn-primary inline-flex no-underline text-sm"
            >
              Track on Google Maps
            </a>
          ) : (
            <p className="text-sm text-muted">Waiting for mechanic to share the trip link…</p>
          )}
          {booking.trip_share_updated_at && (
            <p className="text-[10px] text-muted">
              Last updated {new Date(booking.trip_share_updated_at).toLocaleString()}
            </p>
          )}
        </>
      )}
      {role === "mechanic" && active && (
        <>
          <p className="text-xs text-muted">
            After marking <strong>On the way</strong> or starting <strong>return delivery</strong>,
            enable location and share so the customer can follow the route in Google Maps.
          </p>
          {geoDenied && (
            <p className="text-xs text-amber-800 dark:text-amber-200">
              Location is blocked — allow it in the browser, then share again.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={isLoading} onClick={handleShare}>
              {isLoading ? "Sharing…" : "Share trip with customer"}
            </Button>
            {url && (
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="ui-btn ui-btn-secondary text-sm no-underline"
              >
                Preview in Maps
              </a>
            )}
          </div>
        </>
      )}
    </Card>
  );
}