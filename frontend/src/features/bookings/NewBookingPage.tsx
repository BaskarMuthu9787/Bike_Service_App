import LoadError from "../../components/LoadError";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useSnackbar } from "notistack";
import {
  useCreateBookingMutation,
  useGetBookingQuery,
  useGetBikesQuery,
  useGetCarsQuery,
  useLazyReverseGeocodeQuery,
  useMechanicReviewsQuery,
  useNearbyMechanicsQuery,
  useDrivingRouteQuery,
  useBookingPricePreviewQuery,
} from "../../app/api";
import {
  CAR_SERVICE_TYPES,
  SERVICE_MODE_LABELS,
  SERVICE_TYPES,
  type BookingServiceMode,
  type MechanicProfile,
} from "../../types";
import { useServiceVertical } from "../../hooks/useServiceVertical";
import { verticalPaths } from "../../lib/verticalPaths";
import { googleMapsDirectionsUrl, googleMapsSearchUrl } from "../../lib/maps";
import { formatRupees, pickupFeeNote } from "../../lib/pricePreview";
import { tripPriceText } from "../../lib/tripFee";
import LocationMap from "../../components/LocationMap";
import NumberPlate from "../../components/brand/NumberPlate";
import ServiceIcon from "../../components/brand/ServiceIcon";
import { formatPlate, jobsText, ratingText } from "../../lib/numberPlate";
import BookingMediaUpload, {
  getBookingMediaFiles,
  validateBookingMediaItems,
  type BookingMediaItem,
} from "../../components/BookingMediaUpload";
import {
  Button,
  ButtonLink,
  Card,
  EmptyState,
  LoadingState,
  Field,
  PageHeader,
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

/** Where the map pin starts before the customer moves it. */
const CITY_CENTRE = { lat: 13.0827, lng: 80.2707 };

const BIKE_STEPS = ["Your bike", "The problem", "Your address", "Choose a mechanic", "Check and book"];
const CAR_STEPS = ["Your car", "The problem", "Your address", "Choose a garage", "Check and book"];

export default function NewBookingPage() {
  const vertical = useServiceVertical();
  const isCar = vertical === "car";
  const STEPS = isCar ? CAR_STEPS : BIKE_STEPS;
  const serviceTypeOptions = isCar ? CAR_SERVICE_TYPES : SERVICE_TYPES;
  const bikesQuery = useGetBikesQuery(undefined, { skip: isCar });
  const carsQuery = useGetCarsQuery(undefined, { skip: !isCar });
  const { data: bikes = [] } = bikesQuery;
  const { data: cars = [] } = carsQuery;
  const garage = isCar ? carsQuery : bikesQuery;
  const [createBooking, { isLoading }] = useCreateBookingMutation();
  const [searchParams] = useSearchParams();
  const [step, setStep] = useState(0);
  // A service tile on the home screen opens this page with that service already chosen.
  const wantedService = searchParams.get("service");
  const { register, handleSubmit, setValue, watch, getValues, setFocus } = useForm({
    defaultValues: {
      bike: "",
      car: "",
      vertical,
      service_type: (serviceTypeOptions.find((s) => s.value === wantedService)?.value ??
        (isCar ? "periodic_service" : "general_service")) as string,
      estimated_days: isCar ? 2 : undefined,
      issue_description: "",
      address_line: "",
      city: "Chennai",
      pincode: "",
      landmark: "",
      service_mode: "pickup" as BookingServiceMode,
      is_immediate: true,
      latitude: CITY_CENTRE.lat,
      longitude: CITY_CENTRE.lng,
      scheduled_at: "",
    },
  });
  const lat = Number(watch("latitude"));
  const pinNotMoved = lat === CITY_CENTRE.lat && Number(watch("longitude")) === CITY_CENTRE.lng;
  const lng = Number(watch("longitude"));
  const serviceMode = watch("service_mode") as BookingServiceMode;
  // Mechanics come online and leave while the customer is filling this in.
  const { data: nearby = [] } = useNearbyMechanicsQuery(
    { lat, lng, service_mode: serviceMode, vertical },
    { pollingInterval: 15000, refetchOnMountOrArgChange: true },
  );
  const fromBookingId = Number(searchParams.get("from_booking"));
  const { data: previousBooking } = useGetBookingQuery(fromBookingId, {
    skip: !Number.isFinite(fromBookingId) || fromBookingId <= 0,
  });
  const excludedMechanicId =
    previousBooking?.mechanic_detail?.id ??
    (typeof previousBooking?.mechanic === "number" ? previousBooking.mechanic : null);
  const visibleNearby = nearby.filter((m) => m.id !== excludedMechanicId);
  const [selectedMechanicId, setSelectedMechanicId] = useState<number | null>(null);
  const [mediaItems, setMediaItems] = useState<BookingMediaItem[]>([]);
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

  const selectedMechanic = visibleNearby.find((m) => m.id === selectedMechanicId);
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
  const {
    data: pricePreview,
    isFetching: previewLoading,
    isError: previewError,
  } = useBookingPricePreviewQuery(
    {
      mechanic_id: selectedMechanicId!,
      lat,
      lng,
      service_mode: serviceMode,
      vertical,
    },
    { skip: !selectedMechanicId || step < 3 },
  );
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
    if (fromUrl && visibleNearby.some((m) => m.id === fromUrl)) {
      setSelectedMechanicId(fromUrl);
      setStep(3);
    }
  }, [searchParams, visibleNearby]);

  useEffect(() => {
    setSelectedMechanicId(null);
  }, [serviceMode]);

  useEffect(() => {
    if (!previousBooking) return;
    if (previousBooking.bike) setValue("bike", String(previousBooking.bike));
    if (previousBooking.car) setValue("car", String(previousBooking.car));
    setValue("service_type", previousBooking.service_type);
    setValue("issue_description", previousBooking.issue_description);
    setValue("address_line", previousBooking.address_line);
    setValue("city", previousBooking.city || "Chennai");
    setValue("pincode", previousBooking.pincode || "");
    setValue("landmark", previousBooking.landmark || "");
    setValue("latitude", Number(previousBooking.latitude));
    setValue("longitude", Number(previousBooking.longitude));
    if (previousBooking.service_mode) setValue("service_mode", previousBooking.service_mode);
    setValue("is_immediate", previousBooking.is_immediate);
    if (previousBooking.estimated_days) setValue("estimated_days", previousBooking.estimated_days);
    setSelectedMechanicId(null);
    setStep(3);
  }, [previousBooking, setValue]);

  const useMyLocation = () => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        fillAddressFromCoordinates(pos.coords.latitude, pos.coords.longitude);
      },
      () => enqueueSnackbar("Could not get GPS", { variant: "error" }),
    );
  };

  const mainVehicle = isCar ? cars.find((c) => c.is_primary) || cars[0] : bikes.find((b) => b.is_primary) || bikes[0];
  const mainVehicleId = mainVehicle?.id;
  useEffect(() => {
    const field = isCar ? "car" : "bike";
    if (mainVehicleId && !getValues(field)) setValue(field, String(mainVehicleId));
  }, [isCar, mainVehicleId, getValues, setValue]);

  // Each step starts at its top, not where the last one was scrolled to.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [step]);

  const missing = () => {
    const v = getValues();
    if (step === 0) return isCar ? "Choose a car first" : "Choose a bike first";
    if (step === 1) {
      if (!v.issue_description.trim()) return "Tell the mechanic what is wrong";
      return "Choose a date and time";
    }
    if (step === 2) return "Enter the address, or pin it on the map";
    return isCar ? "Choose a garage" : "Choose a mechanic";
  };

  const canNext = () => {
    const v = getValues();
    if (step === 0) return Boolean(isCar ? v.car : v.bike);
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
      enqueueSnackbar(missing(), { variant: "warning" });
      // Bring the empty box into view; it can be above the Continue button.
      if (step === 1 && !getValues("issue_description").trim()) setFocus("issue_description");
      if (step === 2) setFocus("address_line");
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
    const mediaErr = validateBookingMediaItems(mediaItems);
    if (mediaErr) {
      enqueueSnackbar(mediaErr, { variant: "error" });
      setStep(1);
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
    form.append("vertical", vertical);
    form.append("preferred_mechanic", String(selectedMechanicId));
    if (isCar && data.estimated_days) {
      form.append("estimated_days", String(data.estimated_days));
    }
    getBookingMediaFiles(mediaItems).forEach((f) => form.append("media", f));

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

  const vehicles = isCar ? cars : bikes;
  if (garage.isLoading) return <LoadingState label="Loading your garage" />;
  if (garage.isError && !garage.data) return <LoadError onRetry={garage.refetch} />;
  if (vehicles.length === 0) {
    return (
      <div className="max-w-xl">
        <PageHeader
          title={isCar ? "Book car service" : "Book bike service"}
          subtitle={isCar ? "Add a car before booking" : "Add a bike before booking"}
        />
        <EmptyState
          title={isCar ? "No cars in your garage" : "No bikes in your garage"}
          description={
            isCar
              ? "Add at least one car to book workshop or pickup service."
              : "Add at least one bike to raise a service request."
          }
          action={
            <ButtonLink to={verticalPaths.vehicles(vertical)}>
              {isCar ? "Add a car" : "Add a bike"}
            </ButtonLink>
          }
        />
      </div>
    );
  }

  const selectedBike = bikes.find((b) => String(b.id) === String(watch("bike")));
  const selectedCar = cars.find((c) => String(c.id) === String(watch("car")));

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
            ? "Sending…"
            : selectedMechanic
              ? `Request ${selectedMechanic.user.full_name}`
              : "Send request"}
        </Button>
      )}
    </>
  );

  return (
    <WizardShell
      title={isCar ? "Book car service" : "Book bike service"}
      subtitle={
        isCar
          ? "Five short steps. Garage jobs often take more than a day."
          : "Five short steps. You choose the mechanic."
      }
      stepper={<Stepper steps={STEPS} current={step} />}
      footer={footer}
    >
      <div className="flex flex-col gap-5">
        {step === 0 && (
          <fieldset className="m-0 border-0 p-0">
            <legend className="mb-3 p-0 text-xl font-bold">
              {isCar ? "Which car needs service?" : "Which bike needs service?"}
            </legend>
            <div className="grid gap-3">
              {vehicles.map((v) => (
                <label key={v.id} className="choice items-center gap-4 p-4">
                  <input
                    type="radio"
                    value={String(v.id)}
                    className="sr-only"
                    {...register(isCar ? "car" : "bike", { required: true })}
                  />
                  <span className="choice__icon">
                    <ServiceIcon service={vertical} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-lg font-bold leading-tight">
                      {v.brand} {v.model}
                    </span>
                    <span className="mt-1.5 block">
                      <NumberPlate registration={v.registration_number} />
                    </span>
                  </span>
                </label>
              ))}
            </div>
            <ButtonLink to={verticalPaths.vehicles(vertical)} variant="ghost" className="mt-2">
              {isCar ? "Add another car" : "Add another bike"}
            </ButtonLink>
          </fieldset>
        )}

        {step === 1 && (
          <>
            <fieldset className="m-0 border-0 p-0">
              <legend className="mb-3 p-0 text-xl font-bold">What does it need?</legend>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {serviceTypeOptions.map((s) => (
                  <label key={s.value} className="choice items-center gap-1.5 p-2 sm:gap-2.5 sm:p-2.5">
                    <input type="radio" value={s.value} className="sr-only" {...register("service_type")} />
                    <span className="choice__icon !h-8 !w-8 sm:!h-10 sm:!w-10">
                      <ServiceIcon service={s.value} fontSize="small" />
                    </span>
                    <span className="min-w-0 text-sm font-semibold leading-tight sm:text-base">{s.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <TextAreaField
              label="Tell the mechanic what is wrong"
              placeholder={isCar ? "For example: AC is not cooling, noise from the front left wheel" : "For example: back tyre is flat, bike is parked at the gate"}
              {...register("issue_description", { required: true })}
            />
            {isCar && (
              <Field
                label="How many days can the garage keep it?"
                type="number"
                min={1}
                max={14}
                {...register("estimated_days", { valueAsNumber: true })}
              />
            )}
            <fieldset className="m-0 border-0 p-0">
              <legend className="mb-2 p-0 font-semibold">
                {isCar ? "How does your car reach the garage?" : "How does your bike reach the workshop?"}
              </legend>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {(["pickup", "workshop_visit"] as BookingServiceMode[]).map((mode) => (
                  <label key={mode} className="choice flex-col p-3.5">
                    <input type="radio" value={mode} className="sr-only" {...register("service_mode")} />
                    <span className="font-bold">{mode === "pickup" ? "Pick it up from me" : "I'll take it there"}</span>
                    <span className="mt-0.5 text-sm leading-snug text-muted">
                      {mode === "pickup"
                        ? `Pickup costs ${tripPriceText(vertical)}, measured from the workshop. Return delivery costs the same way.`
                        : "No pickup fee. You go to the mechanic's workshop."}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="m-0 border-0 p-0">
              <legend className="mb-2 p-0 font-semibold">When?</legend>
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { now: true, label: "As soon as possible" },
                  { now: false, label: "Choose a time" },
                ].map((o) => (
                  <label key={o.label} className="choice items-center p-3.5 font-bold leading-tight">
                    <input
                      type="radio"
                      name="when"
                      className="sr-only"
                      checked={watch("is_immediate") === o.now}
                      onChange={() => setValue("is_immediate", o.now)}
                    />
                    {o.label}
                  </label>
                ))}
              </div>
            </fieldset>
            {!watch("is_immediate") && (
              <Field label="Date and time" type="datetime-local" {...register("scheduled_at", { required: true })} />
            )}
            <BookingMediaUpload
              items={mediaItems}
              onItemsChange={setMediaItems}
              onNotify={(message, variant = "warning") => enqueueSnackbar(message, { variant })}
            />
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
            {pinNotMoved && !geocodeLoading && (
              <p className="m-0 rounded-lg bg-[var(--color-amber)] px-3.5 py-2.5 font-semibold leading-snug text-[#16241d]">
                The pin is still at the city centre. Tap Use GPS or tap your street on the map, so we
                can find mechanics near you.
              </p>
            )}
            {geocodeLoading && (
              <p className="text-xs text-muted">Fetching address from map…</p>
            )}
            <LocationMap
              lat={lat}
              lng={lng}
              onChange={(a, b) => {
                fillAddressFromCoordinates(a, b);
              }}
              markers={visibleNearby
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
          <div className="flex flex-col gap-3">
            {previousBooking && (
              <p className="text-sm m-0">
                Previous request {previousBooking.booking_number} was{" "}
                {previousBooking.status === "timed_out" ? "timed out" : "rejected"}. Choose another
                mechanic for the same vehicle and issue.
              </p>
            )}
            {visibleNearby.length > 0 && (
              <p className="m-0 text-muted">
                {visibleNearby.length} online now.{" "}
                {serviceMode === "workshop_visit"
                  ? "The nearest workshop is first."
                  : "The nearest mechanic is first."}
              </p>
            )}
            {visibleNearby.length === 0 && (
              <EmptyState
                title={isCar ? "No garage is online near your pin" : "No mechanic is online near your pin"}
                description={
                  pinNotMoved
                    ? "Your pin is still at the city centre. Go back and move it to your street."
                    : "Go back to check the pin, or try again in a few minutes."
                }
              />
            )}
            <ul className="space-y-2">
              {visibleNearby.map((m: MechanicProfile) => {
                const active = selectedMechanicId === m.id;
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedMechanicId(m.id)}
                      className="choice w-full flex-col px-4 py-3.5 text-left"
                      aria-pressed={active}
                    >
                      <div className="flex w-full items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className="shrink-0 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--color-forest)] text-white font-bold"
                            aria-hidden
                          >
                            {mechanicInitials(m.user.full_name || "?")}
                          </span>
                          <div className="min-w-0">
                            <p className="m-0 text-lg font-bold leading-tight">{m.user.full_name}</p>
                            <p className="m-0 mt-0.5 text-sm text-muted">
                              {[ratingText(m.rating_avg, m.rating_count), jobsText(m.jobs_completed)]
                                .filter(Boolean)
                                .join(", ")}
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 text-lg font-bold">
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
                        ? "The road route is not available right now"
                        : "Could not load driving route"}{" "}
                      ({selectedMechanic?.distance_km ?? "—"} km in a straight line)
                    </p>
                  )}
                  {!routeLoading && !routeError && drivingRoute && !drivingRoute.found && (
                    <p className="text-xs text-muted">
                      No road route found ({selectedMechanic?.distance_km ?? "—"} km in a straight line)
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
                  <p className="m-0 font-semibold">Reviews of {selectedMechanic?.user.full_name}</p>
                  <p className="m-0 text-muted">
                    {ratingText(selectedMechanic?.rating_avg, selectedMechanic?.rating_count)}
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
          <div className="flex flex-col gap-4">
            <h2 className="m-0 text-xl font-bold">Check your booking</h2>
            <SummaryGrid
              items={[
                {
                  label: isCar ? "Car" : "Bike",
                  value: isCar
                    ? selectedCar
                      ? `${selectedCar.brand} ${selectedCar.model} (${formatPlate(selectedCar.registration_number)})`
                      : "—"
                    : selectedBike
                      ? `${selectedBike.brand} ${selectedBike.model} (${formatPlate(selectedBike.registration_number)})`
                      : "—",
                },
                {
                  label: "Service",
                  value: serviceTypeOptions.find((s) => s.value === watch("service_type"))?.label || "—",
                },
                ...(isCar
                  ? [
                      {
                        label: "Days needed",
                        value: `${watch("estimated_days") || 1} day(s), estimated`,
                      },
                    ]
                  : []),
                { label: "Problem", value: watch("issue_description") || "—" },
                {
                  label: "Pickup",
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
                {
                  label: "Photos and videos",
                  value:
                    mediaItems.length === 0
                      ? "None"
                      : `${mediaItems.length} file${mediaItems.length === 1 ? "" : "s"}`,
                },
              ]}
            />
            <Card className="!border-[var(--color-forest)] bg-[var(--color-tint)] p-4 space-y-2">
              <h3 className="m-0 text-lg font-bold">Price before repairs</h3>
              {previewLoading && <p className="text-sm text-muted m-0">Calculating pickup fee and advance…</p>}
              {previewError && (
                <p className="text-sm text-muted m-0">Could not load the price preview. You can still submit.</p>
              )}
              {pricePreview && (
                <>
                  {serviceMode === "pickup" && (
                    <>
                      <p className="text-sm m-0">
                        Pickup distance: {pricePreview.pickup_distance_km} km
                        {pricePreview.fee_estimated ? " (estimated)" : " by road"}
                      </p>
                      <p className="text-sm m-0">Pickup fee: {formatRupees(pricePreview.pickup_fee)}</p>
                    </>
                  )}
                  <p className="text-sm m-0">
                    {isCar
                      ? `Advance (only if you want): ${formatRupees(pricePreview.advance_amount)}. It is taken off your bill.`
                      : `Advance due after booking: ${formatRupees(pricePreview.advance_amount)}`}
                  </p>
                  {isCar && Number(pricePreview.cancellation_fee) === 0 && (
                    <p className="text-sm m-0">
                      Cancelling is free until you approve the repairs. After that you pay for ordered parts, finished
                      work and pickup trips.
                    </p>
                  )}
                  {Number(pricePreview.cancellation_fee) > 0 && (
                    <p className="text-sm m-0">
                      Cancelling is free until a mechanic accepts. After that it costs at least{" "}
                      {formatRupees(pricePreview.cancellation_fee)}.
                    </p>
                  )}
                  <p className="m-0 text-sm text-muted">
                    {pickupFeeNote(pricePreview)} GST is added on the final bill.
                  </p>
                </>
              )}
            </Card>
          </div>
        )}
      </div>
    </WizardShell>
  );
}
