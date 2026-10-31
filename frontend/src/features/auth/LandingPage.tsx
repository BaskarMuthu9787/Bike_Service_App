import { Link, Navigate } from "react-router-dom";
import { useAppSelector } from "../../hooks/redux";
import { homePathForRole } from "../../lib/roleHome";

export default function LandingPage() {
  const user = useAppSelector((s) => s.auth.user);
  if (user) {
    return <Navigate to={homePathForRole(user.role)} replace />;
  }

  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5">
        <span className="font-display text-xl font-bold">Chennai BikeCare</span>
        <div className="flex gap-2">
          <Link to="/login" className="rounded-lg px-4 py-2 text-sm font-medium no-underline text-[var(--color-ink)]">
            Sign in
          </Link>
          <Link
            to="/register"
            className="rounded-lg bg-[var(--color-forest)] px-4 py-2 text-sm font-medium text-white no-underline"
          >
            Get started
          </Link>
        </div>
      </header>

      <section className="relative mx-auto max-w-6xl px-4 pb-16 pt-4">
        <div className="relative min-h-[70vh] overflow-hidden rounded-3xl">
          <img
            src="https://images.unsplash.com/photo-1449426468159-d96dbf08f19f?auto=format&fit=crop&w=1800&q=80"
            alt="Motorcycle service"
            className="absolute inset-0 h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/45 to-transparent" />
          <div className="relative z-10 flex min-h-[70vh] max-w-xl flex-col justify-center p-8 md:p-14 text-white animate-fade-up">
            <p className="font-display text-4xl md:text-6xl font-bold leading-[1.05] mb-4">
              Chennai BikeCare
            </p>
            <p className="text-lg text-white/85 mb-8">
              Book verified mechanics for puncture, battery, engine, and full service — at your gate in T Nagar, Adyar, Velachery, and beyond.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                to="/register"
                className="rounded-xl bg-[var(--color-amber)] px-6 py-3 font-semibold text-[var(--color-ink)] no-underline"
              >
                Book a service
              </Link>
              <Link
                to="/login"
                className="rounded-xl border border-white/40 px-6 py-3 font-semibold text-white no-underline"
              >
                Mechanic login
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-20 grid md:grid-cols-3 gap-8">
        {[
          ["Live tracking", "Follow mechanic location and job status in real time."],
          ["Transparent pricing", "Estimates with labour, parts, GST, and PDF invoices."],
          ["Secure payments", "Razorpay with advance and full payment support."],
        ].map(([t, d]) => (
          <div key={t} className="animate-fade-up">
            <h3 className="font-display text-xl font-semibold mb-2">{t}</h3>
            <p className="text-[var(--color-ink)]/70 text-sm leading-relaxed">{d}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
