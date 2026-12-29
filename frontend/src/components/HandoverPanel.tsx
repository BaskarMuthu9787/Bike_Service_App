import { useState } from "react";
import { useSnackbar } from "notistack";
import {
  useResendHandoverOtpMutation,
  useSubmitHandoverMutation,
  useVerifyHandoverOtpMutation,
} from "../app/api";
import { apiErrorDetail } from "../lib/apiError";
import {
  FUEL_LEVELS,
  MIN_HANDOVER_PHOTOS,
  handoverFormError,
  handoverLegDue,
  handoverRecord,
} from "../lib/handover";
import type { Booking } from "../types";
import { Button, Card, Field, SelectField } from "./ui";

/** Runner's screen: vehicle proof first, then the code the customer reads out. */
export default function HandoverPanel({
  booking,
  onChanged,
}: {
  booking: Booking;
  onChanged?: () => void;
}) {
  const { enqueueSnackbar } = useSnackbar();
  const [photos, setPhotos] = useState<File[]>([]);
  const [odometer, setOdometer] = useState("");
  const [fuel, setFuel] = useState("");
  const [otp, setOtp] = useState("");
  const [editing, setEditing] = useState(false);
  const [submitHandover, { isLoading: submitting }] = useSubmitHandoverMutation();
  const [resendOtp, { isLoading: resending }] = useResendHandoverOtpMutation();
  const [verifyOtp, { isLoading: verifying }] = useVerifyHandoverOtpMutation();

  const leg = handoverLegDue(booking);
  if (!leg) return null;
  const record = handoverRecord(booking, leg);
  if (record?.verified_at) return null;

  const run = async (action: () => Promise<unknown>, success: string) => {
    try {
      await action();
      enqueueSnackbar(success, { variant: "success" });
      onChanged?.();
      return true;
    } catch (e) {
      enqueueSnackbar(apiErrorDetail(e, "Could not save the handover"), { variant: "error" });
      return false;
    }
  };

  const submit = async () => {
    const error = handoverFormError({ photos: photos.length, odometer, fuel });
    if (error) {
      enqueueSnackbar(error, { variant: "warning" });
      return;
    }
    const saved = await run(
      () =>
        submitHandover({ id: booking.id, odometer_km: odometer.trim(), fuel_level: fuel, photos }).unwrap(),
      "Proof saved — OTP sent to the customer",
    );
    if (saved) {
      setPhotos([]);
      setOtp("");
      setEditing(false);
    }
  };

  return (
    <Card className="p-4 space-y-4 border-[var(--color-leaf)]/40">
      <div>
        <h3 className="font-semibold">
          {leg === "pickup" ? "Pickup handover" : "Return handover"}
        </h3>
        <p className="text-sm text-muted mt-1">
          {leg === "pickup"
            ? "Record the vehicle's condition before you take it."
            : "Record the vehicle's condition before you hand it back."}
        </p>
      </div>

      {(!record || editing) && (
        <div className="space-y-3">
          <Field
            label={`Vehicle photos (at least ${MIN_HANDOVER_PHOTOS})`}
            name="handover-photos"
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => {
              const added = Array.from(e.target.files ?? []);
              setPhotos((current) => [...current, ...added]);
              e.target.value = "";
            }}
          />
          {photos.length > 0 && (
            <ul className="m-0 p-0 list-none space-y-1 text-sm">
              {photos.map((photo, index) => (
                <li key={`${photo.name}-${index}`} className="flex items-center justify-between gap-2">
                  <span className="truncate">{photo.name}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-xs"
                    onClick={() => setPhotos((current) => current.filter((_, i) => i !== index))}
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="grid sm:grid-cols-2 gap-3">
            <Field
              label="Odometer (km)"
              name="handover-odometer"
              inputMode="numeric"
              value={odometer}
              onChange={(e) => setOdometer(e.target.value)}
            />
            <SelectField
              label="Fuel level"
              name="handover-fuel"
              value={fuel}
              onChange={(e) => setFuel(e.target.value)}
            >
              <option value="">Choose level</option>
              {FUEL_LEVELS.map((level) => (
                <option key={level.value} value={level.value}>
                  {level.label}
                </option>
              ))}
            </SelectField>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={submitting} onClick={submit}>
              {submitting ? "Uploading…" : "Save proof and send OTP"}
            </Button>
            {editing && (
              <Button type="button" variant="secondary" onClick={() => setEditing(false)}>
                Back to OTP
              </Button>
            )}
          </div>
        </div>
      )}

      {record && !editing && (
        <div className="space-y-3">
          <p className="text-sm">
            {record.photo_ids.length} photos · {record.odometer_km} km · fuel{" "}
            {record.fuel_level_label}. Ask the customer for the 6-digit OTP in their app
            notifications.
          </p>
          <Field
            label="Customer OTP"
            name="handover-otp"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={verifying || otp.length !== 6}
              onClick={() =>
                run(
                  () => verifyOtp({ id: booking.id, otp }).unwrap(),
                  "Handover verified — mark the next step",
                )
              }
            >
              {verifying ? "Checking…" : "Verify OTP"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={resending}
              onClick={() => run(() => resendOtp(booking.id).unwrap(), "New OTP sent")}
            >
              {resending ? "Sending…" : "Resend OTP"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setEditing(true)}>
              Correct the details
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
