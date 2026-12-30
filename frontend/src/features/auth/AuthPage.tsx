import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { useSnackbar } from "notistack";
import { useLoginMutation, useRegisterMutation, useRequestOtpMutation, useVerifyOtpMutation } from "../../app/api";
import { logout, setCredentials } from "./authSlice";
import { useAppDispatch } from "../../hooks/redux";
import { customerHome } from "../../lib/verticalPaths";
import { setVertical } from "../vertical/verticalSlice";
import type { ServiceVertical } from "../../types";
import AuthGlassPanel from "./AuthGlassPanel";
import AuthPhotoFallback, { AuthBackdropGradients } from "./AuthPhotoFallback";

type Mode = "login" | "register" | "otp";

const BIKE_SLIDES = [
  { src: "/images/bikes/royal-enfield.jpg", label: "Royal Enfield" },
  { src: "/images/bikes/ktm-duke.jpg", label: "KTM Duke" },
  { src: "/images/bikes/sport-mt.jpg", label: "Yamaha MT / Sport" },
  { src: "/images/bikes/adventure.jpg", label: "Adventure & car care" },
] as const;

export default function AuthPage({ initial = "login" }: { initial?: Mode }) {
  const [mode, setMode] = useState<Mode>(initial);
  const [showAuth, setShowAuth] = useState(initial === "register");
  const [otpPhone, setOtpPhone] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [debugOtp, setDebugOtp] = useState("");
  const [slide, setSlide] = useState(0);
  const [apiReachable, setApiReachable] = useState<boolean | null>(null);
  const { register, handleSubmit } = useForm();
  const [login, { isLoading: loggingIn }] = useLoginMutation();
  const [signup, { isLoading: registering }] = useRegisterMutation();
  const [requestOtp, { isLoading: requesting }] = useRequestOtpMutation();
  const [verifyOtp, { isLoading: verifying }] = useVerifyOtpMutation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { enqueueSnackbar } = useSnackbar();

  useEffect(() => {
    dispatch(logout());
  }, [dispatch]);

  useEffect(() => {
    const prevHtml = document.documentElement.style.overflow;
    const prevBody = document.body.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = prevHtml;
      document.body.style.overflow = prevBody;
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      setSlide((s) => (s + 1) % BIKE_SLIDES.length);
    }, 4500);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const base = (import.meta.env.VITE_API_URL || "/api/v1").replace(/\/$/, "");
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 4_000);
    fetch(`${base}/health/`, { signal: ctrl.signal })
      .then((r) => setApiReachable(r.ok))
      .catch(() => setApiReachable(false))
      .finally(() => window.clearTimeout(timer));
  }, []);

  const goHome = (role: string, user?: { preferred_vertical?: ServiceVertical }) => {
    if (role === "super_admin") navigate("/super-admin");
    else if (role === "admin") navigate("/admin");
    else if (role === "mechanic") navigate("/mechanic");
    else if (role === "shop_owner") navigate("/shop");
    else if (role === "customer") {
      const pv = user?.preferred_vertical;
      if (pv === "bike" || pv === "car") {
        dispatch(setVertical(pv));
        navigate(customerHome(pv));
      } else {
        navigate("/choose-vertical");
      }
    } else navigate("/dashboard");
  };

  const onLogin = handleSubmit(async (data) => {
    try {
      const res = await login({ email: data.email, password: data.password }).unwrap();
      dispatch(setCredentials(res));
      enqueueSnackbar("Welcome back", { variant: "success" });
      goHome(res.user.role, res.user);
    } catch (err: unknown) {
      const status =
        err && typeof err === "object" && "status" in err ? (err as { status?: string | number }).status : undefined;
      if (status === "FETCH_ERROR" || status === "TIMEOUT_ERROR") {
        enqueueSnackbar(
          "Cannot reach the API. Start the backend: cd backend && python manage.py runserver",
          { variant: "error" },
        );
        return;
      }
      const detail =
        err &&
        typeof err === "object" &&
        "data" in err &&
        err.data &&
        typeof err.data === "object" &&
        "detail" in err.data
          ? String((err.data as { detail: unknown }).detail)
          : "";
      if (detail.toLowerCase().includes("token")) {
        dispatch(logout());
        enqueueSnackbar("Session expired — please sign in again", { variant: "error" });
        return;
      }
      const emailErr =
        err &&
        typeof err === "object" &&
        "data" in err &&
        err.data &&
        typeof err.data === "object" &&
        "email" in err.data &&
        Array.isArray((err.data as { email?: string[] }).email)
          ? (err.data as { email: string[] }).email[0]
          : "";
      enqueueSnackbar(detail || emailErr || "Invalid email, phone, or password", { variant: "error" });
    }
  });

  const onRegister = handleSubmit(async (data) => {
    try {
      const res = await signup(data).unwrap();
      dispatch(setCredentials(res));
      enqueueSnackbar("Account created", { variant: "success" });
      goHome(res.user.role, res.user);
    } catch {
      enqueueSnackbar("Registration failed", { variant: "error" });
    }
  });

  const sendOtp = async () => {
    try {
      const res = await requestOtp({ phone: otpPhone, purpose: "login" }).unwrap();
      setOtpSent(true);
      if (res.debug_otp) setDebugOtp(res.debug_otp);
      enqueueSnackbar("OTP sent", { variant: "success" });
    } catch {
      enqueueSnackbar("Could not send OTP", { variant: "error" });
    }
  };

  const onVerifyOtp = handleSubmit(async (data) => {
    try {
      const res = await verifyOtp({
        phone: otpPhone,
        otp: data.otp,
        purpose: "login",
        first_name: data.first_name || "",
      }).unwrap();
      dispatch(setCredentials(res));
      goHome(res.user.role, res.user);
    } catch {
      enqueueSnackbar("Invalid OTP", { variant: "error" });
    }
  });

  const panelTitle = mode === "login" ? "Sign in" : mode === "register" ? "Create account" : "Mobile OTP";

  return (
    <div className="relative h-dvh max-h-dvh min-h-0 overflow-hidden bg-[#050807]">
      <AuthPhotoFallback slides={[...BIKE_SLIDES]} activeSlide={slide} />

      <AuthBackdropGradients />

      {!showAuth && (
        <nav className="absolute top-4 right-4 z-20 flex flex-col items-end gap-2 sm:top-6 sm:right-6">
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setShowAuth(true);
              }}
              className="rounded-lg bg-[var(--color-amber)] px-5 py-2 text-sm font-bold text-[var(--color-ink)] shadow hover:brightness-105 transition"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setShowAuth(true);
              }}
              className="rounded-lg bg-[var(--color-amber)] px-5 py-2 text-sm font-bold text-[var(--color-ink)] shadow hover:brightness-105 transition"
            >
              Create account
            </button>
          </div>
          <Link
            to="/"
            className="rounded-lg px-3 py-2 text-sm font-medium text-white/90 hover:bg-white/10 transition"
          >
            ← Back to home
          </Link>
        </nav>
      )}

      <div className="auth-page-grid relative z-[3] grid h-full min-h-0 grid-cols-1 overflow-hidden lg:grid-cols-2">
        <div className="auth-hero-copy flex min-h-0 flex-col justify-end overflow-hidden p-6 sm:p-10 xl:p-14 text-white pt-16 lg:pt-10">
          <p className="mb-2 text-sm font-semibold uppercase tracking-[0.2em] text-[var(--color-amber)]">
            {BIKE_SLIDES[slide].label}
          </p>
          <p className="font-display text-4xl sm:text-5xl xl:text-6xl font-bold leading-tight mb-3">
            Chennai BikeCare
          </p>
          <p className="text-base sm:text-lg text-white/90 max-w-md mb-4">
            Doorstep bike service and workshop car care — Royal Enfield, KTM, city cars, and more across Chennai.
          </p>
          <div className="flex items-center gap-2" role="tablist" aria-label="Vehicle showcase">
            {BIKE_SLIDES.map((bike, i) => (
              <button
                key={bike.label}
                type="button"
                role="tab"
                aria-selected={i === slide}
                aria-label={bike.label}
                onClick={() => setSlide(i)}
                className={`h-1.5 rounded-full transition-all ${
                  i === slide ? "w-10 bg-[var(--color-amber)]" : "w-3 bg-white/45 hover:bg-white/70"
                }`}
              />
            ))}
          </div>
        </div>

        <div className="flex h-full min-h-0 items-center justify-center overflow-hidden p-4 sm:p-6 lg:justify-end lg:pr-10 xl:pr-16">
          {showAuth && (
            <AuthGlassPanel title={panelTitle} onClose={() => setShowAuth(false)}>
              <h1 className="font-display text-2xl font-bold mb-1 text-white pr-10">{panelTitle}</h1>
              <p className="text-sm text-white/65 mb-6">
                Customers, mechanics, and admins use the same portal.
              </p>

              {apiReachable === false && (
                <div
                  className="mb-4 rounded-lg border border-red-400/60 bg-red-950/80 px-3 py-2.5 text-xs text-red-100 leading-relaxed"
                  role="alert"
                >
                  Cannot reach the API at{" "}
                  <code className="text-red-50">{import.meta.env.VITE_API_URL || "/api/v1"}</code>.
                  Start the backend:{" "}
                  <code className="text-red-50">cd backend &amp;&amp; python manage.py runserver</code>
                  , then hard-refresh this page (Ctrl+Shift+R).
                </div>
              )}

              <div className="flex gap-1.5 mb-6 p-1.5 rounded-xl bg-black/25 border border-white/15">
                {(["login", "register", "otp"] as Mode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={`flex-1 rounded-lg py-2.5 text-sm font-bold capitalize transition ${
                      mode === m
                        ? "bg-[var(--color-amber)] text-[var(--color-ink)] shadow-[0_4px_14px_rgba(233,168,37,0.45)]"
                        : "text-white/60 hover:text-white hover:bg-white/10"
                    }`}
                  >
                    {m === "otp" ? "OTP" : m}
                  </button>
                ))}
              </div>

              {mode === "login" && (
                <form onSubmit={onLogin} className="space-y-3">
                  <input
                    className="auth-input"
                    placeholder="Email or phone"
                    type="text"
                    autoComplete="username"
                    {...register("email", { required: true })}
                  />
                  <input
                    className="auth-input"
                    placeholder="Password"
                    type="password"
                    {...register("password", { required: true })}
                  />
                  <button className="auth-btn-primary w-full" disabled={loggingIn}>
                    {loggingIn ? "Signing in…" : "Sign in"}
                  </button>
                </form>
              )}

              {mode === "register" && (
                <form onSubmit={onRegister} className="space-y-3">
                  <input className="auth-input" placeholder="First name" {...register("first_name", { required: true })} />
                  <input className="auth-input" placeholder="Last name" {...register("last_name")} />
                  <input className="auth-input" placeholder="Email" type="email" {...register("email", { required: true })} />
                  <input className="auth-input" placeholder="Phone" {...register("phone")} />
                  <input
                    className="auth-input"
                    placeholder="Password"
                    type="password"
                    {...register("password", { required: true })}
                  />
                  <label className="block text-xs text-white/70">
                    Account type
                    <select className="auth-input mt-1" {...register("role")} defaultValue="customer">
                      <option value="customer">Customer</option>
                      <option value="mechanic">Mechanic</option>
                      <option value="shop_owner">Shop owner</option>
                    </select>
                  </label>
                  <button className="auth-btn-primary w-full" disabled={registering}>
                    {registering ? "Creating…" : "Create account"}
                  </button>
                </form>
              )}

              {mode === "otp" && (
                <div className="space-y-3">
                  <input
                    className="auth-input"
                    placeholder="Phone e.g. 9876543210"
                    value={otpPhone}
                    onChange={(e) => setOtpPhone(e.target.value)}
                  />
                  {!otpSent ? (
                    <button className="auth-btn-primary w-full" type="button" onClick={sendOtp} disabled={requesting}>
                      Send OTP
                    </button>
                  ) : (
                    <form onSubmit={onVerifyOtp} className="space-y-3">
                      {debugOtp && (
                        <p className="text-xs text-[var(--color-ink)] bg-[var(--color-amber)] p-2.5 rounded-lg font-semibold">
                          Dev OTP: {debugOtp}
                        </p>
                      )}
                      <input className="auth-input" placeholder="OTP" {...register("otp", { required: true })} />
                      <input className="auth-input" placeholder="First name (new users)" {...register("first_name")} />
                      <button className="auth-btn-primary w-full" disabled={verifying}>
                        Verify & continue
                      </button>
                    </form>
                  )}
                </div>
              )}

              {import.meta.env.DEV && <p className="mt-6 text-xs text-white/50 leading-relaxed">
                Demo: customer@demo.com / Customer@123 · mechanic@demo.com / Mechanic@123 · shop@demo.com / Shop@123 ·
                admin@bikeservice.chennai / Admin@12345
              </p>}
              <button
                type="button"
                onClick={() => setShowAuth(false)}
                className="mt-4 inline-flex items-center text-sm font-bold text-[var(--color-amber)] hover:underline"
              >
                ← Back
              </button>
            </AuthGlassPanel>
          )}
        </div>
      </div>

      <style>{`
        .auth-input {
          width: 100%;
          border: 1.5px solid rgba(255, 255, 255, 0.18);
          border-radius: 10px;
          padding: 12px 14px;
          background: rgba(0, 0, 0, 0.28);
          color: #fff;
          font: inherit;
        }
        .auth-input::placeholder { color: rgba(255, 255, 255, 0.42); }
        .auth-input:focus {
          outline: none;
          border-color: var(--color-amber);
          box-shadow: 0 0 0 3px rgba(233, 168, 37, 0.28);
          background: rgba(0, 0, 0, 0.4);
        }
        .auth-btn-primary {
          background: var(--color-amber);
          color: var(--color-ink);
          border: none;
          border-radius: 10px;
          padding: 13px 14px;
          font-weight: 700;
          font-size: 0.95rem;
          cursor: pointer;
          box-shadow: 0 8px 24px rgba(233, 168, 37, 0.4);
        }
        .auth-btn-primary:hover { filter: brightness(1.06); }
        .auth-btn-primary:disabled { opacity: .6; }
        @keyframes auth-kenburns {
          from { transform: scale(1) translate(0, 0); }
          to { transform: scale(1.12) translate(-1.5%, -1%); }
        }
        .auth-kenburns {
          animation: auth-kenburns 4.5s ease-out forwards;
          will-change: transform;
        }
      `}</style>
    </div>
  );
}