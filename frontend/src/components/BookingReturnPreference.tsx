import { useEffect, useMemo, useState } from "react";
import { useSnackbar } from "notistack";
import {
  useDrivingRouteQuery,
  useLazyReverseGeocodeQuery,
  useSetReturnPreferenceMutation,
} from "../app/api";
import LocationMap from "./LocationMap";
import { Button, Card, Field } from "./ui";
import { DROP_MODE_LABELS, type Booking, type DropMode } from "../types";
import { mechanicMapPoint, roundGpsCoord } from "../lib/maps";
import { tripPriceText, tripFee } from "../lib/tripFee";

type Props = {
  booking: Booking;
  onSaved: () => void;
};

export default function BookingReturnPreference({ booking, onSaved }: Props) {
  const { enqueueSnackbar } = useSnackbar();
  const [setPreference, { isLoading }] = useSetReturnPreferenceMutation();
  const [reverseGeocode] = useLazyReverseGeocodeQuery();

  const initialMode = (booking.drop_mode || "") as DropMode | "";
  const [dropMode, setDropMode] = useState<DropMode | "">(initialMode);
  const [addressLine, setAddressLine] = useState(booking.drop_address_line || "");
  const [landmark, setLandmark] = useState(booking.drop_landmark || "");
  const [city, setCity] = useState(booking.drop_city || booking.city || "");
  const [pincode, setPincode] = useState(booking.drop_pincode || "");
  const [contactName, setContactName] = useState(booking.drop_contact_name || "");
  const [contactPhone, setContactPhone] = useState(booking.drop_contact_phone || "");
  const [lat, setLat] = useState(
    Number(booking.drop_latitude) || Number(booking.latitude) || 13.0827,
  );
  const [lng, setLng] = useState(
    Number(booking.drop_longitude) || Number(booking.longitude) || 80.2707,
  );

  useEffect(() => {
    setDropMode((booking.drop_mode || "") as DropMode | "");
    setAddressLine(booking.drop_address_line || "");
    setLandmark(booking.drop_landmark || "");
    setCity(booking.drop_city || booking.city || "");
    setPincode(booking.drop_pincode || "");
    setContactName(booking.drop_contact_name || "");
    setContactPhone(booking.drop_contact_phone || "");
    if (booking.drop_latitude != null) setLat(Number(booking.drop_latitude));
    if (booking.drop_longitude != null) setLng(Number(booking.drop_longitude));
  }, [booking]);

  const fillFromMap = async (latitude: number, longitude: number) => {
    const rLat = roundGpsCoord(latitude);
    const rLng = roundGpsCoord(longitude);
    setLat(rLat);
    setLng(rLng);
    try {
      const geo = await reverseGeocode({ lat: rLat, lng: rLng }).unwrap();
      if (geo.display_name) setAddressLine(geo.display_name.split(",").slice(0, 2).join(", "));
      if (geo.city) setCity(geo.city);
      if (geo.pincode) setPincode(geo.pincode);
    } catch {
      /* keep manual entry */
    }
  };

  const save = async () => {
    if (!dropMode) {
      enqueueSnackbar("Choose how you want your vehicle back", { variant: "warning" });
      return;
    }
    try {
      await setPreference({
        id: booking.id,
        drop_mode: dropMode,
        drop_address_line: dropMode === "return_to_custom" ? addressLine : undefined,
        drop_landmark: dropMode === "return_to_custom" ? landmark : undefined,
        drop_city: dropMode === "return_to_custom" ? city : undefined,
        drop_pincode: dropMode === "return_to_custom" ? pincode : undefined,
        drop_latitude: dropMode === "return_to_custom" ? lat : undefined,
        drop_longitude: dropMode === "return_to_custom" ? lng : undefined,
        drop_contact_name: dropMode === "return_to_custom" ? contactName : undefined,
        drop_contact_phone: dropMode === "return_to_custom" ? contactPhone : undefined,
      }).unwrap();
      enqueueSnackbar("Return option saved — total updated", { variant: "success" });
      onSaved();
    } catch (e: unknown) {
      const detail = (e as { data?: { detail?: string } })?.data?.detail;
      enqueueSnackbar(detail || "Could not save return option", { variant: "error" });
    }
  };

  // The fee is measured from the workshop, not from where the mechanic is now.
  const workshop = mechanicMapPoint(booking.mechanic_detail, "workshop_visit");
  const dropRouteArgs = useMemo(() => {
    if (!workshop) return null;
    if (dropMode === "return_to_pickup") {
      return {
        from_lat: workshop.lat,
        from_lng: workshop.lng,
        to_lat: Number(booking.latitude),
        to_lng: Number(booking.longitude),
      };
    }
    if (dropMode === "return_to_custom") {
      return {
        from_lat: workshop.lat,
        from_lng: workshop.lng,
        to_lat: lat,
        to_lng: lng,
      };
    }
    return null;
  }, [workshop, dropMode, booking.latitude, booking.longitude, lat, lng]);
  const { data: dropRoutePreview, isFetching: dropRouteLoading } = useDrivingRouteQuery(
    dropRouteArgs!,
    { skip: !dropRouteArgs },
  );

  const pickupKm = Number(booking.pickup_distance_km ?? 0);
  const savedDropKm = Number(booking.drop_distance_km ?? 0);
  const pickupFee = Number(booking.pickup_fee ?? 0);
  const savedDropFee = Number(booking.drop_fee ?? 0);
  const previewDropKm =
    !dropMode
      ? null
      : dropMode === "workshop_pickup"
      ? 0
      : dropRoutePreview?.found && dropRoutePreview.distance_km != null
        ? dropRoutePreview.distance_km
        : booking.drop_mode === dropMode
          ? savedDropKm
          : null;
  const previewDropFee =
    previewDropKm == null ? null : dropMode === "workshop_pickup" ? 0 : tripFee(previewDropKm, booking.vertical);
  const dropKm =
    booking.drop_mode && booking.drop_mode === dropMode ? savedDropKm : previewDropKm ?? savedDropKm;
  const dropFee =
    booking.drop_mode && booking.drop_mode === dropMode
      ? savedDropFee
      : previewDropFee ?? savedDropFee;

  return (
    <Card className="p-4 space-y-4">
      <div>
        <h3 className="font-semibold">How do you want your vehicle back?</h3>
        <p className="text-xs text-muted mt-1">
          Pickup and return delivery each cost {tripPriceText(booking.vertical)}. Choose an option before paying the final bill.
        </p>
      </div>

      <fieldset className="space-y-2 text-sm">
        {(Object.keys(DROP_MODE_LABELS) as DropMode[]).map((mode) => (
          <label key={mode} className="flex items-start gap-2 cursor-pointer">
            <input
              type="radio"
              name="drop_mode"
              checked={dropMode === mode}
              onChange={() => setDropMode(mode)}
              className="mt-1"
            />
            <span>
              <span className="font-medium block">{DROP_MODE_LABELS[mode]}</span>
              {mode === "workshop_pickup" && (
                <span className="text-xs text-muted">No delivery fee. You go to the workshop.</span>
              )}
              {mode === "return_to_pickup" && (
                <span className="text-xs text-muted">Mechanic returns to your pickup address.</span>
              )}
              {mode === "return_to_custom" && (
                <span className="text-xs text-muted">
                  New drop point + contact person for handover.
                </span>
              )}
            </span>
          </label>
        ))}
      </fieldset>

      {dropMode === "return_to_custom" && (
        <div className="space-y-3 border-t border-[var(--color-border)] pt-3">
          <p className="text-sm font-medium">Drop location</p>
          <LocationMap
            lat={lat}
            lng={lng}
            onChange={fillFromMap}
            height="220px"
            centerLabel="Drop here"
          />
          <Field label="Address" value={addressLine} onChange={(e) => setAddressLine(e.target.value)} />
          <Field label="Landmark" value={landmark} onChange={(e) => setLandmark(e.target.value)} />
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="City" value={city} onChange={(e) => setCity(e.target.value)} />
            <Field label="Pincode" value={pincode} onChange={(e) => setPincode(e.target.value)} />
          </div>
          <p className="text-sm font-medium">Handover contact</p>
          <Field label="Contact name" value={contactName} onChange={(e) => setContactName(e.target.value)} />
          <Field
            label="Contact phone"
            type="tel"
            value={contactPhone}
            onChange={(e) => setContactPhone(e.target.value)}
          />
        </div>
      )}

      {(pickupKm > 0 || dropKm > 0 || pickupFee > 0 || dropFee > 0 || dropMode) && (
        <div className="rounded-lg bg-[var(--color-surface-muted)] p-3 text-sm space-y-1">
          <p>
            Pickup (workshop → you): {pickupKm.toFixed(2)} km by road → ₹{pickupFee.toFixed(2)}
          </p>
          <p>
            Return delivery:{" "}
            {!dropMode
              ? "choose an option above"
              : dropMode === "workshop_pickup"
              ? "none (you collect at workshop)"
              : dropRouteLoading && dropMode !== booking.drop_mode
                ? "calculating road km…"
                : `${Number(dropKm).toFixed(2)} km by road → ₹${Number(dropFee).toFixed(2)}`}
            {dropMode && dropMode !== booking.drop_mode && previewDropKm != null && (
              <span className="text-xs text-muted"> (estimate — confirm to lock in bill)</span>
            )}
          </p>
          <p className="font-semibold">
            Logistics subtotal: ₹{(pickupFee + Number(dropFee)).toFixed(2)}
          </p>
        </div>
      )}

      <Button type="button" disabled={isLoading} onClick={save}>
        {isLoading ? "Saving…" : booking.drop_mode ? "Update return option" : "Confirm return option"}
      </Button>
    </Card>
  );
}