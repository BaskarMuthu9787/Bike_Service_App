import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useSnackbar } from "notistack";
import {
  useCreateBookingMutation,
  useGetBikesQuery,
  useLazyReverseGeocodeQuery,
  useMechanicReviewsQuery,
  useNearbyMechanicsQuery,
  useDrivingRouteQuery,
} from "../../app/api";
import {
  SERVICE_MODE_LABELS,
  SERVICE_TYPES,
  type BookingServiceMode,
  type MechanicProfile,
} from "../../types";
import { googleMapsDirectionsUrl, googleMapsSearchUrl } from "../../lib/maps";
import LocationMap from "../../components/LocationMap";
import {
  Button,
  ButtonLink,
  Card,
  EmptyState,
  Field,
  PageHeader,
  SelectField,
  Stepper,
  SummaryGrid,
  TextAreaField,
  WizardShell,
} from "../../components/ui";

function mechanicEndpoint(m: MechanicProfile, serviceMode: BookingServiceMode) {
  const isWorkshop = serviceMode === "workshop_visit";
  const lat = isWorkshop ? m.base_latitude : m.current_latitude;
  const lng = isWorkshop ? m.base_longitude : m.current_longitude;
  if (lat == null || lng == null) return null;
  return { lat: Number(lat), lng: Number(lng) };
}

function mechanicInitials(name: string) {
  return name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

const STEPS = ["Bike", "Issue", "Location", "Mechanic", "Confirm"];

export default function NewBookingPage() {
  const { data: bikes = [] } = useGetBikesQuery();
  const [createBooking, { isLoading }] = useCreateBookingMutation();
  const [searchParams] = useSearchParams();
  const [step, setStep] = useState(0);
  const { register, handleSubmit, setValue, watch, getValues } = useForm({
    defaultValues: {
      bike: "",
      service_type: "general_service",
      issue_description: "",
      address_line: "",
      city: "Chennai",
      pincode: "",
      landmark: "",
      service_mode: "pickup" as BookingServiceMode,
      is_immediate: true,
      latitude: 13.0827,
      longitude: 80.2707,
      scheduled_at: "",
    },
  });
  const lat = Number(watch("latitude"));
  const lng = Number(watch("longitude"));
  const serviceMode = watch("service_mode") as BookingServiceMode;
  const { data: nearby = [] } = useNearbyMechanicsQuery({ lat, lng, service_mode: serviceMode });
  const [selectedMechanicId, setSelectedMechanicId] = useState<number | null>(null);
  const [files, setFiles] = useState<FileList | null>(null);
  const [geocodeLoading, setGeocodeLoading] = useState(false);
  const [triggerReverseGeocode] = useLazyReverseGeocodeQuery();
  const navigate = useNavigate();
  const { enqueueSnackbar } = useSnackbar();

  const roundCoord = (n: number) => Math.round(n * 1e6) / 1e6;

  const fillAddressFromCoordinates = async (latitude: number, longitude: number) => {
    const lat = roundCoord(latitude);
    const lng = roundCoord(longitude);
    setValue("latitude", lat);
    setValue("longitude", lng);
    setGeocodeLoading(true);
    try {
      const data = await triggerReverseGeocode({ lat, lng }).unwrap();
      if (data.address_line) setValue("address_line", data.address_line);
      if (data.city) setValue("city", data.city);
      if (data.pincode) setValue("pincode", data.pincode);
      if (data.landmark) setValue("landmark", data.landmark);
      if (data.found === false && !data.address_line) {
        enqueueSnackbar(
          "Location pinned. No street address from map — please type address manually.",
          { variant: "info" },
        );
        return;
      }
      enqueueSnackbar("Address filled from location — please verify", { variant: "success" });
    } catch {
      enqueueSnackbar(
        "Location pinned. Could not fetch address — fill street and pincode manually.",
        { variant: "info" },
      );
    } finally {
      setGeocodeLoading(false);
    }
  };

  const selectedMechanic = nearby.find((m) => m.id === selectedMechanicId);
  const mechanicPoint = selectedMechanic ? mechanicEndpoint(selectedMechanic, serviceMode) : null;
  const routeQueryArgs = useMemo(() => {
    if (!mechanicPoint) return null;
    if (serviceMode === "pickup") {
      return {
        from_lat: mechanicPoint.lat,
        from_lng: mechanicPoint.lng,
        to_lat: lat,
        to_lng: lng,
      };
    }
    return {
      from_lat: lat,
      from_lng: lng,
      to_lat: mechanicPoint.lat,
      to_lng: mechanicPoint.lng,
    };
  }, [mechanicPoint, serviceMode, lat, lng]);
  const {
    data: drivingRoute,
    isFetching: routeLoading,
    isError: routeError,
    error: routeFetchError,
  } = useDrivingRouteQuery(routeQueryArgs!, {
    skip: !routeQueryArgs,
    refetchOnMountOrArgChange: true,
  });
  const routeHttpStatus =
    routeFetchError && typeof routeFetchError === "object" && "status" in routeFetchError
      ? Number(routeFetchError.status)
      : null;
  const { data: reviews = [], isFetching: reviewsLoading } = useMechanicReviewsQuery(
    selectedMechanicId!,
    { skip: !selectedMechanicId },
  );

  useEffect(() => {
    const fromUrl = Number(searchParams.get("mechanic"));
    if (fromUrl && nearby.some((m) => m.id === fromUrl)) {
      setSelectedMechanicId(fromUrl);
      setStep(3);
    }
  }, [searchParams, nearby]);

  useEffect(() => {
    setSelectedMechanicId(null);
  }, [serviceMode]);

  const useMyLocation = () => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        fillAddressFromCoordinates(pos.coords.latitude, pos.coords.longitude);
      },
      () => enqueueSnackbar("Could not get GPS", { variant: "error" }),
    );
  };

  const canNext = () => {
    const v = getValues();
    if (step === 0) return Boolean(v.bike);
    if (step === 1) {
      const scheduledOk = v.is_immediate || Boolean(String(v.scheduled_at).trim());
      return Boolean(v.service_type && v.issue_description.trim() && scheduledOk);
    }
    if (step === 2) return Boolean(v.address_line.trim());
    if (step === 3) return Boolean(selectedMechanicId);
    return true;
  };

  const next = () => {
    if (!canNext()) {
      enqueueSnackbar("Please complete this step", { variant: "warning" });
      return;
    }
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  };

  const onSubmit = handleSubmit(async (data) => {
    if (!selectedMechanicId) {
      enqueueSnackbar("Choose a nearby mechanic first", { variant: "warning" });
      setStep(3);
      return;
    }
    const form = new FormData();
    const roundCoord = (n: number) => Math.round(n * 1e6) / 1e6;
    Object.entries(data).forEach(([k, v]) => {
      if (v === "" || v === undefined || v === null) return;
      if (k === "latitude" || k === "longitude") {
        form.append(k, String(roundCoord(Number(v))));
        return;
      }
      if (typeof v === "boolean") form.append(k, v ? "true" : "false");
      else form.append(k, String(v));
    });
    form.append("preferred_mechanic", String(selectedMechanicId));
    if (files) Array.from(files).forEach((f) => form.append("media", f));

    try {
      const booking = await createBooking(form).unwrap();
      enqueueSnackbar("Service requested", { variant: "success" });
      navigate(`/bookings/${booking.id}`);
    } catch (e: unknown) {
      const err = e as { data?: Record<string, unknown> };
      let detail = "Failed to create booking";
      if (err.data) {
        if (typeof err.data.detail === "string") detail = err.data.detail;
        else {
          const first = Object.values(err.data).flat()[0];
          if (typeof first === "string") detail = first;
          else if (Array.isArray(first) && typeof first[0] === "string") detail = first[0];
        }
      }
      enqueueSnackbar(detail, { variant: "error" });
    }
  });

  if (bikes.length === 0) {
    return (
      <div className="max-w-xl animate-fade-up">
        <PageHeader title="Raise service request" subtitle="Add a bike before booking" />
        <EmptyState
          title="No bikes in your garage"
          description="Add at least one bike to raise a service request."
          action={<ButtonLink to="/bikes">Add a bike</ButtonLink>}
        />
      </div>
    );
  }

  const selectedBike = bikes.find((b) => String(b.id) === String(watch("bike")));

  const footer = (
    <>
      <Button
        type="button"
        variant="secondary"
        disabled={step === 0}
        onClick={() => setStep((s) => Math.max(0, s - 1))}
      >
        Back
      </Button>
      {step < STEPS.length - 1 ? (
        <Button type="button" onClick={next}>
          Continue
        </Button>
      ) : (
        <Button type="button" disabled={isLoading} onClick={() => onSubmit()}>
          {isLoading
            ? "Submitting…"
            : selectedMechanic
              ? `Request ${selectedMechanic.user.full_name}`
              : "Submit request"}
        </Button>
      )}
    </>
  );

  return (
    <WizardShell
      title="Raise service request"
      subtitle="Guided booking · pick a mechanic after viewing ratings"
      stepper={<Stepper steps={STEPS} current={step} compactLabel />}
      footer={footer}
    >
      <div className="space-y-4">
        {step === 0 && (
          <SelectField label="Select bike" {...register("bike", { required: true })}>
            <option value="">Choose bike</option>
            {bikes.map((b) => (
              <option key={b.id} value={b.id}>
                {b.brand} {b.model} ({b.registration_number})
              </option>
            ))}
          </SelectField>
        )}

        {step === 1 && (
          <>
            <SelectField label="Service type" {...register("service_type")}>
              {SERVICE_TYPES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </SelectField>
            <TextAreaField
              label="Describe the issue"
              placeholder="What's wrong with the bike?"
              {...register("issue_description", { required: true })}
            />
            <fieldset className="space-y-2 text-sm">
              <legend className="font-medium">How should service happen?</legend>
              {(["pickup", "workshop_visit"] as BookingServiceMode[]).map((mode) => (
                <label key={mode} className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="radio"
                    value={mode}
                    className="mt-1"
                    {...register("service_mode")}
                  />
                  <span>
                    <span className="font-medium block">
                      {mode === "pickup" ? "Pickup from my location" : "Visit mechanic workshop"}
                    </span>
                    <span className="text-muted text-xs">{SERVICE_MODE_LABELS[mode]}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <fieldset className="space-y-2 text-sm">
              <legend className="font-medium">When?</legend>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" checked={watch("is_immediate")} onChange={() => setValue("is_immediate", true)} />
                As soon as possible
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  checked={!watch("is_immediate")}
                  onChange={() => setValue("is_immediate", false)}
                />
                Schedule for later
              </label>
            </fieldset>
            {!watch("is_immediate") && (
              <Field label="Schedule" type="datetime-local" {...register("scheduled_at", { required: true })} />
            )}
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium">Photos / video (optional)</span>
              <input type="file" multiple accept="image/*,video/*" onChange={(e) => setFiles(e.target.files)} />
            </label>
          </>
        )}

        {step === 2 && (
          <>
            <Field label="Address" placeholder="Street address" {...register("address_line", { required: true })} />
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Landmark" {...register("landmark")} />
              <Field label="Pincode" {...register("pincode")} />
            </div>
            <Field label="City" {...register("city")} />
            <p className="text-xs text-muted">
              {serviceMode === "pickup"
                ? "Pin where the mechanic should pick up your bike."
                : "Pin your location — we use it to find workshops near you."}
            </p>
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium">Pin on map</p>
              <Button
                type="button"
                variant="ghost"
                disabled={geocodeLoading}
                onClick={useMyLocation}
              >
                {geocodeLoading ? "Looking up…" : "Use GPS"}
              </Button>
            </div>
            {geocodeLoading && (
              <p className="text-xs text-muted">Fetching address from map…</p>
            )}
            <LocationMap
              lat={lat}
              lng={lng}
              onChange={(a, b) => {
                fillAddressFromCoordinates(a, b);
              }}
              markers={nearby
                .slice(0, 8)
                .map((m) => {
                  const isWorkshop = serviceMode === "workshop_visit";
                  const lat = isWorkshop ? m.base_latitude : m.current_latitude;
                  const lng = isWorkshop ? m.base_longitude : m.current_longitude;
                  if (!lat || !lng) return null;
                  return {
                    lat: Number(lat),
                    lng: Number(lng),
                    label: isWorkshop ? `${m.user.full_name} (workshop)` : m.user.full_name,
                  };
                })
                .filter(Boolean) as { lat: number; lng: number; label: string }[]}
            />
          </>
        )}

        {step === 3 && (
          <div className="space-y-3">
            <p className="text-sm opacity-70">
              {serviceMode === "workshop_visit"
                ? "Sorted by distance to each mechanic's workshop."
                : "Sorted by distance to each mechanic's live location."}{" "}
              {nearby.length} online nearby.
            </p>
            {nearby.length === 0 && (
              <EmptyState
                title="No mechanics online nearby"
                description="Adjust your location or try again shortly."
              />
            )}
            <ul className="space-y-2">
              {nearby.map((m: MechanicProfile) => {
                const active = selectedMechanicId === m.id;
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedMechanicId(m.id)}
                      className={`w-full text-left rounded-xl border px-4 py-3 transition-all bg-transparent cursor-pointer ${
                        active
                          ? "border-[var(--color-forest)] ring-2 ring-[var(--color-forest)]/30 bg-[var(--color-forest)]/8"
                          : "border-[var(--color-border)] hover:border-[var(--color-leaf)]"
                      }`}
                      aria-pressed={active}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex gap-3 min-w-0">
                          <span
                            className="shrink-0 flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-[var(--color-forest)] to-[var(--color-leaf)] text-white text-sm font-bold"
                            aria-hidden
                          >
                            {mechanicInitials(m.user.full_name || "?")}
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-sm">{m.user.full_name}</p>
                            <p className="text-xs text-muted mt-0.5">
                              ★ {m.rating_avg} ({m.rating_count}) · {m.jobs_completed} jobs
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 rounded-md bg-[var(--color-border)]/50 px-2 py-1 text-xs font-bold">
                          {m.distance_km ?? "—"} km
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
            {selectedMechanicId && mechanicPoint && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-medium">
                    {serviceMode === "pickup" ? "Route to you" : "Route to workshop"}
                  </p>
                  {routeLoading && <p className="text-xs text-muted">Loading route…</p>}
                  {!routeLoading && drivingRoute?.found && drivingRoute.distance_km != null && (
                    <p className="text-xs font-semibold text-[var(--color-forest)]">
                      ~{drivingRoute.distance_km} km by road
                      {drivingRoute.duration_min != null ? ` · ~${drivingRoute.duration_min} min` : ""}
                    </p>
                  )}
                  {!routeLoading && routeError && (
                    <p className="text-xs text-muted">
                      {routeHttpStatus === 404
                        ? "Route API not found — restart the backend server and try again."
                        : "Could not load driving route"}{" "}
                      · straight-line {selectedMechanic?.distance_km ?? "—"} km
                    </p>
                  )}
                  {!routeLoading && !routeError && drivingRoute && !drivingRoute.found && (
                    <p className="text-xs text-muted">
                      No road route found · straight-line {selectedMechanic?.distance_km ?? "—"} km
                    </p>
                  )}
                </div>
                <LocationMap
                  lat={lat}
                  lng={lng}
                  height="240px"
                  centerLabel="Your location"
                  fitRoute={Boolean(drivingRoute?.found && drivingRoute.positions?.length)}
                  routePositions={
                    drivingRoute?.found ? (drivingRoute.positions as [number, number][]) : undefined
                  }
                  markers={[
                    {
                      lat: mechanicPoint.lat,
                      lng: mechanicPoint.lng,
                      label:
                        serviceMode === "workshop_visit"
                          ? `${selectedMechanic?.user.full_name} (workshop)`
                          : selectedMechanic?.user.full_name || "Mechanic",
                    },
                  ]}
                />
                <div className="flex flex-wrap gap-2">
                  <a
                    href={googleMapsSearchUrl(mechanicPoint.lat, mechanicPoint.lng)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ui-btn ui-btn-secondary text-xs no-underline"
                  >
                    Open in maps
                  </a>
                  <a
                    href={googleMapsDirectionsUrl(
                      routeQueryArgs?.from_lat ?? lat,
                      routeQueryArgs?.from_lng ?? lng,
                      routeQueryArgs?.to_lat ?? mechanicPoint.lat,
                      routeQueryArgs?.to_lng ?? mechanicPoint.lng,
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ui-btn ui-btn-primary text-xs no-underline"
                  >
                    Directions (traffic)
                  </a>
                </div>
              </div>
            )}
            {selectedMechanicId && (
              <Card className="p-4 space-y-2 bg-black/[0.02] dark:bg-white/[0.03]">
                <div className="flex justify-between gap-2 text-sm">
                  <p className="font-semibold">Reviews · {selectedMechanic?.user.full_name}</p>
                  <p className="text-[var(--color-forest)] font-semibold text-xs">
                    ★ {selectedMechanic?.rating_avg}
                  </p>
                </div>
                {reviewsLoading && <p className="text-xs opacity-50">Loading…</p>}
                {!reviewsLoading && reviews.length === 0 && (
                  <p className="text-sm opacity-60">No reviews yet.</p>
                )}
                <ul className="space-y-2 max-h-40 overflow-y-auto">
                  {reviews.slice(0, 5).map((r) => (
                    <li key={r.id} className="text-sm border border-[var(--color-border)] rounded-lg px-3 py-2">
                      <span className="font-semibold">{r.customer_name}</span>
                      <span className="text-[var(--color-amber)] ml-2">{"★".repeat(r.rating)}</span>
                      {r.comment && <p className="opacity-80 mt-1">{r.comment}</p>}
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        )}

        {step === 4 && (
          <div className="space-y-3">
            <h3 className="font-display text-lg font-semibold">Confirm request</h3>
            <SummaryGrid
              items={[
                {
                  label: "Bike",
                  value: selectedBike ? `${selectedBike.brand} ${selectedBike.model}` : "—",
                },
                {
                  label: "Service",
                  value: SERVICE_TYPES.find((s) => s.value === watch("service_type"))?.label || "—",
                },
                { label: "Issue", value: watch("issue_description") || "—" },
                {
                  label: "Service mode",
                  value: SERVICE_MODE_LABELS[serviceMode],
                },
                {
                  label: "When",
                  value: watch("is_immediate")
                    ? "As soon as possible"
                    : watch("scheduled_at") || "Scheduled",
                },
                {
                  label: "Address",
                  value: `${watch("address_line")}, ${watch("city")}`,
                },
                { label: "Mechanic", value: selectedMechanic?.user.full_name || "—" },
              ]}
            />
          </div>
        )}
      </div>
    </WizardShell>
  );
}
