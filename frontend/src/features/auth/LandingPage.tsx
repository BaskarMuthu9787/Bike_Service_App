import { Link, Navigate } from "react-router-dom";
import NumberPlate from "../../components/brand/NumberPlate";
import ScooterScene from "../../components/brand/ScooterScene";
import ServiceIcon from "../../components/brand/ServiceIcon";
import { useAppSelector } from "../../hooks/redux";
import { homePathForRole } from "../../lib/roleHome";
import { TRIP_PRICE_TEXT } from "../../lib/tripFee";
import { SERVICE_TYPES } from "../../types";

const HOME_SERVICES = [
  "puncture",
  "battery",
  "breakdown",
  "general_service",
  "oil_change",
  "brake",
  "chain",
  "engine",
];

const JOURNEY = [
  ["Tell us the problem", "Choose your bike, the service and where it is parked. Add photos if they help."],
  ["Pick your mechanic", "See who is online near you, how far they are and what other customers said."],
  ["We collect the bike", "Photos of its condition are saved, and you give an OTP when you hand it over."],
  ["You approve the repair", "The mechanic lists each job with its price. You choose what to do now or later."],
  ["Pay, then get it back", "Pay the bill you accepted by UPI. Have the bike returned, or collect it yourself."],
];

export default function LandingPage() {
  const user = useAppSelector((s) => s.auth.user);
  if (user) {
    return <Navigate to={homePathForRole(user.role)} replace />;
  }

  const services = HOME_SERVICES.map((code) => SERVICE_TYPES.find((s) => s.value === code)!);

  return (
    <div className="min-h-screen bg-[var(--color-surface)]">
      <div className="overflow-hidden bg-[var(--color-amber)] text-[#16241d]">
        <header className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4">
          <span className="brand-plate brand-plate--on-yellow">Chennai BikeCare</span>
          <Link
            to="/login"
            className="ui-btn !bg-transparent !text-[#16241d] !px-3 !underline underline-offset-4"
          >
            Sign in
          </Link>
        </header>

        <section className="mx-auto max-w-6xl px-4 pt-6 md:pt-10">
          <div className="grid items-end gap-6 md:grid-cols-[1fr_1.15fr]">
            <div className="md:pb-10 lg:pb-14">
              <h1 className="m-0 text-[2.75rem] font-extrabold leading-[0.98] tracking-tight sm:text-6xl md:text-5xl lg:text-7xl">
                We pick up your bike, fix it and bring it back
              </h1>
              <p className="mt-5 max-w-md text-lg leading-snug">
                Book a mechanic near you in Chennai. You see every repair and its price before the
                work starts.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link to="/register" className="ui-btn ui-btn-primary !min-h-[52px] !px-7 text-lg">
                  Book a service
                </Link>
                <a href="#how-it-works" className="ui-btn !min-h-[52px] !bg-white !text-[#16241d]">
                  See how it works
                </a>
              </div>
            </div>
            <ScooterScene className="block w-full" />
          </div>
        </section>
      </div>

      <main>
        <section className="mx-auto max-w-6xl px-4 py-14 md:py-20">
          <h2 className="m-0 text-3xl font-bold md:text-4xl">What does your bike need?</h2>
          <ul className="mt-7 grid grid-cols-2 gap-3 p-0 lg:grid-cols-4">
            {services.map((s) => (
              <li key={s.value} className="list-none">
                <Link to="/register" className="choice h-full flex-col items-start gap-3 p-4 sm:flex-row sm:items-center">
                  <span className="choice__icon">
                    <ServiceIcon service={s.value} />
                  </span>
                  <span className="text-lg font-semibold leading-tight">{s.label}</span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-muted">
            Clutch, accident repair and other work can be booked too. Have a car? Choose Car after you
            sign in for periodic service, AC, denting and painting.
          </p>
        </section>

        <section id="how-it-works" className="bg-[var(--color-tint)] py-14 md:py-20">
          <div className="mx-auto max-w-6xl px-4">
            <h2 className="m-0 text-3xl font-bold md:text-4xl">From your gate and back to it</h2>
            <ol className="mt-9 grid gap-0 p-0 lg:grid-cols-5 lg:gap-5">
              {JOURNEY.map(([title, text], i) => (
                <li key={title} className="relative flex list-none gap-4 pb-8 last:pb-0 lg:block lg:pb-0">
                  {i < JOURNEY.length - 1 && (
                    <span
                      className="absolute bottom-0 left-[21px] top-11 w-[3px] bg-[var(--color-forest)] lg:bottom-auto lg:left-11 lg:right-[-20px] lg:top-[21px] lg:h-[3px] lg:w-auto"
                      aria-hidden
                    />
                  )}
                  <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--color-forest)] pt-0.5 text-xl font-bold text-white">
                    {i + 1}
                  </span>
                  <div className="lg:mt-4">
                    <h3 className="m-0 text-xl font-bold leading-tight">{title}</h3>
                    <p className="mb-0 mt-1.5 leading-snug text-muted">{text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto grid max-w-6xl gap-10 px-4 py-14 md:py-20 lg:grid-cols-2 lg:gap-16">
          <div>
            <h2 className="m-0 text-3xl font-bold md:text-4xl">You know the cost before you say yes</h2>
            <dl className="mt-6 divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
              {[
                ["Pickup or return", TRIP_PRICE_TEXT, "GST and a platform fee are added on the bill. Visiting the workshop yourself has no trip fee."],
                ["Repairs", "Priced by your mechanic", "You approve each job first, then accept the final bill."],
                ["Cancelling", "Free until a mechanic accepts", "After that you see the exact charge before you confirm."],
              ].map(([term, price, note]) => (
                <div key={term} className="py-4">
                  <dt className="text-muted">{term}</dt>
                  <dd className="m-0 text-xl font-bold leading-snug">{price}</dd>
                  <dd className="m-0 mt-0.5 leading-snug text-muted">{note}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="self-start rounded-2xl bg-[var(--color-forest)] p-7 text-white md:p-9">
            <NumberPlate registration="TN09BC2027" size="lg" />
            <h2 className="mb-0 mt-6 text-3xl font-bold leading-tight">Your bike stays yours to track</h2>
            <p className="mt-3 text-lg leading-snug text-white/90">
              Each step shows in the app as it happens. Chat with the mechanic, open the trip in
              Google Maps when they share it, and see the photos taken when your bike changes hands.
            </p>
            <p className="mb-0 mt-3 text-lg leading-snug text-white/90">
              A mechanic can take jobs only after our team approves them.
            </p>
          </div>
        </section>

        <section className="border-t border-[var(--color-border)]">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-5 px-4 py-10">
            <div>
              <h2 className="m-0 text-2xl font-bold">Run a workshop in Chennai?</h2>
              <p className="mb-0 mt-1 text-muted">
                Get jobs near you, send bills from your phone and add your own pickup team.
              </p>
            </div>
            <Link to="/register?role=mechanic" className="ui-btn ui-btn-secondary">
              Join as a mechanic
            </Link>
          </div>
        </section>
      </main>

      <footer className="bg-[#16241d] text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-8">
          <span className="brand-plate">Chennai BikeCare</span>
          <p className="m-0 text-white/75">Bike and car service with pickup and return, across Chennai.</p>
        </div>
      </footer>
    </div>
  );
}
