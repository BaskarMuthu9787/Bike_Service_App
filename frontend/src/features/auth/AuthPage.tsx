import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { useSnackbar } from "notistack";
import { useLoginMutation, useRegisterMutation, useRequestOtpMutation, useVerifyOtpMutation } from "../../app/api";
import { logout, setCredentials } from "./authSlice";
import { useAppDispatch } from "../../hooks/redux";

type Mode = "login" | "register" | "otp";

const BIKE_SLIDES = [
  { src: "/images/bikes/royal-enfield.jpg", label: "Royal Enfield" },
  { src: "/images/bikes/ktm-duke.jpg", label: "KTM Duke" },
  { src: "/images/bikes/sport-mt.jpg", label: "Yamaha MT / Sport" },
  { src: "/images/bikes/adventure.jpg", label: "Adventure Tourer" },
];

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
    // Clear stale JWT from Edge/localStorage so login is not blocked by an old Bearer token.
    dispatch(logout());
  }, [dispatch]);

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

  const goHome = (role: string) => {
    if (role === "super_admin") navigate("/super-admin");
    else if (role === "admin") navigate("/admin");
    else if (role === "mechanic") navigate("/mechanic");
    else if (role === "shop_owner") navigate("/shop");
    else navigate("/dashboard");
  };

  const onLogin = handleSubmit(async (data) => {
    try {
      const res = await login({ email: data.email, password: data.password }).unwrap();
      dispatch(setCredentials(res));
      enqueueSnackbar("Welcome back", { variant: "success" });
      goHome(res.user.role);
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
      enqueueSnackbar(detail || "Invalid email or password", { variant: "error" });
    }
  });

  const onRegister = handleSubmit(async (data) => {
    try {
      const res = await signup(data).unwrap();
      dispatch(setCredentials(res));
      enqueueSnackbar("Account created", { variant: "success" });
      goHome(res.user.role);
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
      goHome(res.user.role);
    } catch {
      enqueueSnackbar("Invalid OTP", { variant: "error" });
    }
  });

  return (
    <div className="relative min-h-screen overflow-hidden bg-black">
      {BIKE_SLIDES.map((bike, i) => (
        <div
          key={bike.src}
          className="absolute inset-0 transition-opacity duration-[1200ms] ease-in-out"
          style={{ opacity: i === slide ? 1 : 0, zIndex: i === slide ? 1 : 0 }}
          aria-hidden={i !== slide}
        >
          <img
            src={bike.src}
            alt={bike.label}
            className={`h-full w-full object-cover ${i === slide ? "auth-kenburns" : ""}`}
          />
        </div>
      ))}

      <div className="absolute inset-0 z-[2] bg-gradient-to-r from-black/55 via-black/30 to-black/25 pointer-events-none" />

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

      <div className="relative z-[3] min-h-screen grid lg:grid-cols-2">
        <div className="flex flex-col justify-end p-8 sm:p-10 xl:p-14 text-white pt-20 lg:pt-10">
          <p className="mb-2 text-sm font-semibold uppercase tracking-[0.2em] text-[var(--color-amber)]">
            {BIKE_SLIDES[slide].label}
          </p>
          <p className="font-display text-4xl sm:text-5xl xl:text-6xl font-bold leading-tight mb-3">
            Chennai BikeCare
          </p>
          <p className="text-base sm:text-lg text-white/90 max-w-md mb-6">
            Doorstep service for Royal Enfield, KTM Duke, MT, Apache, and every two-wheeler across Chennai.
          </p>
          <div className="flex items-center gap-2" role="tablist" aria-label="Bike slideshow">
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

        <div className="flex items-center justify-center lg:justify-end p-6 lg:pr-10 xl:pr-16 pb-10">
          {showAuth && (
            <div className="w-full max-w-md animate-fade-up rounded-2xl bg-black/35 border-2 border-[var(--color-amber)] p-8 shadow-[0_24px_70px_rgba(0,0,0,0.45)] relative backdrop-blur-[2px]">
              <button
                type="button"
                onClick={() => setShowAuth(false)}
                className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-[var(--color-amber)] text-[var(--color-ink)] text-xl font-bold leading-none hover:brightness-110"
                aria-label="Close sign in"
              >
                ×
              </button>
              <h1 className="font-display text-2xl font-bold mb-1 text-white pr-10">
                {mode === "login" ? "Sign in" : mode === "register" ? "Create account" : "Mobile OTP"}
              </h1>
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
                  <input className="input" placeholder="Email" type="email" {...register("email", { required: true })} />
                  <input className="input" placeholder="Password" type="password" {...register("password", { required: true })} />
                  <button className="btn-primary w-full" disabled={loggingIn}>
                    {loggingIn ? "Signing in…" : "Sign in"}
                  </button>
                </form>
              )}

              {mode === "register" && (
                <form onSubmit={onRegister} className="space-y-3">
                  <input className="input" placeholder="First name" {...register("first_name", { required: true })} />
                  <input className="input" placeholder="Last name" {...register("last_name")} />
                  <input className="input" placeholder="Email" type="email" {...register("email", { required: true })} />
                  <input className="input" placeholder="Phone" {...register("phone")} />
                  <input className="input" placeholder="Password" type="password" {...register("password", { required: true })} />
                  <label className="block text-xs text-white/70">
                    Account type
                    <select className="input mt-1" {...register("role")} defaultValue="customer">
                      <option value="customer">Customer</option>
                      <option value="mechanic">Mechanic</option>
                      <option value="shop_owner">Shop owner</option>
                    </select>
                  </label>
                  <button className="btn-primary w-full" disabled={registering}>
                    {registering ? "Creating…" : "Create account"}
                  </button>
                </form>
              )}

              {mode === "otp" && (
                <div className="space-y-3">
                  <input
                    className="input"
                    placeholder="Phone e.g. 9876543210"
                    value={otpPhone}
                    onChange={(e) => setOtpPhone(e.target.value)}
                  />
                  {!otpSent ? (
                    <button className="btn-primary w-full" type="button" onClick={sendOtp} disabled={requesting}>
                      Send OTP
                    </button>
                  ) : (
                    <form onSubmit={onVerifyOtp} className="space-y-3">
                      {debugOtp && (
                        <p className="text-xs text-[var(--color-ink)] bg-[var(--color-amber)] p-2.5 rounded-lg font-semibold">
                          Dev OTP: {debugOtp}
                        </p>
                      )}
                      <input className="input" placeholder="OTP" {...register("otp", { required: true })} />
                      <input className="input" placeholder="First name (new users)" {...register("first_name")} />
                      <button className="btn-primary w-full" disabled={verifying}>
                        Verify & continue
                      </button>
                    </form>
                  )}
                </div>
              )}

              <p className="mt-6 text-xs text-white/50 leading-relaxed">
                Demo: customer@demo.com / Customer@123 · mechanic@demo.com / Mechanic@123 · shop@demo.com / Shop@123 · admin@bikeservice.chennai / Admin@12345
              </p>
              <button
                type="button"
                onClick={() => setShowAuth(false)}
                className="mt-4 inline-flex items-center text-sm font-bold text-[var(--color-amber)] hover:underline"
              >
                ← Back
              </button>
            </div>
          )}
        </div>
      </div>

      <style>{`
        .input {
          width: 100%;
          border: 1.5px solid rgba(255, 255, 255, 0.18);
          border-radius: 10px;
          padding: 12px 14px;
          background: rgba(0, 0, 0, 0.28);
          color: #fff;
          font: inherit;
        }
        .input::placeholder { color: rgba(255, 255, 255, 0.42); }
        .input:focus {
          outline: none;
          border-color: var(--color-amber);
          box-shadow: 0 0 0 3px rgba(233, 168, 37, 0.28);
          background: rgba(0, 0, 0, 0.4);
        }
        .btn-primary {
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
        .btn-primary:hover { filter: brightness(1.06); }
        .btn-primary:disabled { opacity: .6; }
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
