import { useState } from "react";
import { Link } from "react-router-dom";
import {
  useGetBookingsQuery,
  useGetBikesQuery,
  useGetCarsQuery,
} from "../../app/api";
import { useAppSelector } from "../../hooks/redux";
import StatusBadge from "../../components/StatusBadge";
import NearbyMechanics from "../../components/dashboard/NearbyMechanics";
import RideTracker from "../../components/tracking/RideTracker";
import NumberPlate from "../../components/brand/NumberPlate";
import ServiceIcon from "../../components/brand/ServiceIcon";
import {
  BookingListCard,
  ButtonLink,
  Card,
  EmptyState,
  LoadingState,
  PageSection,
} from "../../components/ui";
import type { BookingStatus } from "../../types";
import { CAR_SERVICE_TYPES, SERVICE_TYPES } from "../../types";
import { useServiceVertical } from "../../hooks/useServiceVertical";
import { verticalPaths } from "../../lib/verticalPaths";
import { hasPendingRepairReview } from "../../lib/repairApproval";

const BIKE_SHORTCUTS = ["puncture", "battery", "breakdown", "general_service", "oil_change", "brake"];
const CAR_SHORTCUTS = ["periodic_service", "car_breakdown", "ac_service", "battery", "brake", "denting_painting"];

export default function CustomerDashboard() {
  const user = useAppSelector((s) => s.auth.user);
  const vertical = useServiceVertical();
  const isCar = vertical === "car";
  const paths = verticalPaths;
  const { data: bikes = [], isLoading: bikesLoading } = useGetBikesQuery(undefined, { skip: isCar });
  const { data: cars = [], isLoading: carsLoading } = useGetCarsQuery(undefined, { skip: !isCar });
  const { data: bookings = [], isLoading: bookingsLoading } = useGetBookingsQuery(
    { vertical },
    { pollingInterval: 20000 },
  );
  const hasSavedLocation = Boolean(Number(user?.latitude));
  const lat = Number(user?.latitude) || 13.0827;
  const lng = Number(user?.longitude) || 80.2707;

  const active = bookings.filter(
    (b) => !["closed", "cancelled", "rejected", "timed_out", "paid"].includes(b.status),
  );
  const activeBooking = active[0];
  const recent = bookings.slice(0, 4);
  const primaryBike = bikes.find((b) => b.is_primary) || bikes[0];
  const primaryCar = cars.find((c) => c.is_primary) || cars[0];
  const serviceTypes = isCar ? CAR_SERVICE_TYPES : SERVICE_TYPES;

  const serviceLabel = (code: string) =>
    serviceTypes.find((s) => s.value === code)?.label || code.replace(/_/g, " ");

  const primary = isCar ? primaryCar : primaryBike;
  const vehicleCount = isCar ? cars.length : bikes.length;
  const garageLoading = isCar ? carsLoading : bikesLoading;
  const shortcuts = (isCar ? CAR_SHORTCUTS : BIKE_SHORTCUTS).map((code) => ({ code, label: serviceLabel(code) }));

  return (
    <div className="page-stack">
      <section className="flex flex-wrap items-center justify-between gap-5 rounded-xl bg-[var(--color-amber)] p-5 text-[#16241d] md:p-7">
        <div>
          <h1 className="m-0 text-4xl font-extrabold leading-none md:text-5xl">
            Vanakkam, {user?.first_name || (isCar ? "driver" : "rider")}
          </h1>
          {primary ? (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              <NumberPlate registration={primary.registration_number} size="md" />
              <span className="text-lg font-semibold">
                {primary.brand} {primary.model}
              </span>
              <Link to={paths.vehicles(vertical)} className="font-semibold text-[#16241d] underline underline-offset-4">
                {vehicleCount > 1 ? `All ${vehicleCount} ${isCar ? "cars" : "bikes"}` : isCar ? "My cars" : "My bikes"}
              </Link>
            </div>
          ) : (
            <p className="mb-0 mt-2 text-lg">
              {garageLoading
                ? "Loading your garage…"
                : `Add your ${isCar ? "car" : "bike"} once, then book in a few taps.`}
            </p>
          )}
        </div>
        {primary || garageLoading ? (
          <ButtonLink to={paths.newBooking(vertical)} className="!min-h-[52px] w-full !px-7 text-lg sm:w-auto">
            Book service
          </ButtonLink>
        ) : (
          <ButtonLink to={paths.vehicles(vertical)} className="!min-h-[52px] w-full !px-7 text-lg sm:w-auto">
            {isCar ? "Add my car" : "Add my bike"}
          </ButtonLink>
        )}
      </section>

      {activeBooking && (
        <Card className="!border-[var(--color-forest)] p-4 md:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="choice__icon">
                <ServiceIcon service={activeBooking.service_type} />
              </span>
              <div className="min-w-0">
                <h2 className="m-0 text-2xl font-bold leading-tight">{serviceLabel(activeBooking.service_type)}</h2>
                <p className="m-0 text-sm text-muted">{activeBooking.booking_number}</p>
              </div>
            </div>
            <StatusBadge status={activeBooking.status} />
          </div>
          <div className="mt-5">
            <RideTracker key={activeBooking.id} booking={activeBooking} />
          </div>
          <p className="mb-0 mt-4 line-clamp-2 text-muted">{activeBooking.issue_description}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <ButtonLink to={`/bookings/${activeBooking.id}`} className="w-full sm:w-auto">
              Track and chat
            </ButtonLink>
            {(activeBooking.status === "in_service" || activeBooking.status === "awaiting_repair_approval") && (
              <ButtonLink
                to={`/bookings/${activeBooking.id}/work-approval`}
                variant={hasPendingRepairReview(activeBooking) ? "amber" : "secondary"}
                className="w-full sm:w-auto"
              >
                {hasPendingRepairReview(activeBooking) ? "Approve repairs" : "Repair list"}
              </ButtonLink>
            )}
            {active.length > 1 && (
              <ButtonLink to={paths.bookings(vertical)} variant="secondary" className="w-full sm:w-auto">
                {`${active.length - 1} more in progress`}
              </ButtonLink>
            )}
          </div>
        </Card>
      )}

      <PageSection title={isCar ? "What does your car need?" : "What does your bike need?"}>
        <ul className="grid grid-cols-2 gap-3 p-0 md:grid-cols-3">
          {shortcuts.map((s) => (
            <li key={s.code} className="list-none">
              <Link
                to={`${paths.newBooking(vertical)}?service=${s.code}`}
                className="choice h-full flex-col items-start gap-2.5 p-3.5 sm:flex-row sm:items-center"
              >
                <span className="choice__icon">
                  <ServiceIcon service={s.code} />
                </span>
                <span className="font-bold leading-tight">{s.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </PageSection>

      <div className="grid lg:grid-cols-5 gap-6">
        <section className="lg:col-span-3">
          <PageSection
            title="Recent bookings"
            actions={
              <Link to={paths.bookings(vertical)} className="font-semibold text-[var(--color-leaf)] underline underline-offset-4">
                View all
              </Link>
            }
          >
          {bookingsLoading ? (
            <LoadingState label="Loading bookings" />
          ) : recent.length === 0 ? (
            <EmptyState
              title="No bookings yet"
              description={
                isCar
                  ? "Your garage bookings will show here."
                  : "Your bookings will show here, with live status and chat."
              }
              action={<ButtonLink to={paths.newBooking(vertical)}>Book now</ButtonLink>}
            />
          ) : (
            <ul className="space-y-3">
              {recent.map((b) => (
                <li key={b.id}>
                  <BookingListCard
                    to={`/bookings/${b.id}`}
                    bookingNumber={b.booking_number}
                    title={serviceLabel(b.service_type)}
                    subtitle={b.issue_description}
                    status={b.status as BookingStatus}
                    service={b.service_type}
                    plate={b.bike_detail?.registration_number || b.car_detail?.registration_number}
                  />
                </li>
              ))}
            </ul>
          )}
          </PageSection>
        </section>

        <section className="lg:col-span-2 flex flex-col">
          <PageSection
            className="flex flex-1 flex-col"
            title={isCar ? "Garages online now" : "Mechanics online now"}
            description={
              hasSavedLocation
                ? undefined
                : "Distances are from the city centre until you pin your address in a booking."
            }
          >
            <NearbyMechanics
              key={vertical}
              lat={lat}
              lng={lng}
              hasSavedLocation={hasSavedLocation}
              vertical={vertical}
            />
          </PageSection>

        </section>
      </div>
    </div>
  );
}
