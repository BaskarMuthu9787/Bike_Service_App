import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { useSnackbar } from "notistack";
import { useLoginMutation, useRegisterMutation, useRequestOtpMutation, useVerifyOtpMutation } from "../../app/api";
import { logout, setCredentials } from "./authSlice";
import { useAppDispatch } from "../../hooks/redux";
import { customerHome } from "../../lib/verticalPaths";
import { setVertical } from "../vertical/verticalSlice";
import type { ServiceVertical } from "../../types";
import ScooterScene from "../../components/brand/ScooterScene";
import { Button, Field, SelectField } from "../../components/ui";

type Mode = "login" | "register" | "otp";

const SIGNUP_ROLES = ["customer", "mechanic", "shop_owner", "car_showroom"];

export default function AuthPage({ initial = "login" }: { initial?: Mode }) {
  const [mode, setMode] = useState<Mode>(initial);
  const [searchParams] = useSearchParams();
  const wantedRole = searchParams.get("role") || "";
  const signupRole = SIGNUP_ROLES.includes(wantedRole) ? wantedRole : "customer";
  const [otpPhone, setOtpPhone] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [debugOtp, setDebugOtp] = useState("");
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
    else if (role === "car_showroom") navigate("/showroom");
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
          "We can't reach the server. Check your internet connection and try again.",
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
    } catch (err) {
      const wrong = Object.values((err as { data?: Record<string, string[]> })?.data ?? {}).flat()[0];
      enqueueSnackbar(typeof wrong === "string" ? wrong : "Registration failed", { variant: "error" });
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

  const heading =
    mode === "login" ? "Sign in" : mode === "register" ? "Create your account" : "Sign in with OTP";

  return (
    <div className="grid min-h-dvh bg-[var(--color-surface)] lg:grid-cols-[1.1fr_1fr]">
      <div className="flex flex-col justify-between overflow-hidden bg-[var(--color-amber)] text-[#16241d]">
        <div className="px-5 pt-5 sm:px-8 lg:px-12 lg:pt-10">
          <Link to="/" className="brand-plate brand-plate--on-yellow no-underline" aria-label="Chennai BikeCare home">
            Chennai BikeCare
          </Link>
          <p className="mb-0 mt-12 hidden max-w-lg text-6xl font-extrabold leading-none tracking-tight [font-stretch:88%] lg:block">
            We pick up your bike, fix it and bring it back
          </p>
        </div>
        <ScooterScene className="mx-auto mt-3 block w-full max-w-md lg:max-w-none" />
      </div>

      <main className="flex items-start justify-center px-5 py-8 sm:px-8 lg:items-center">
        <div className="w-full max-w-md">
          <h1 className="m-0 text-4xl font-bold leading-tight">{heading}</h1>
          <p className="mb-6 mt-1 text-muted">
            {mode === "register"
              ? "It takes about a minute. You can book right after."
              : "Customers, mechanics and shops all sign in here."}
          </p>

          {apiReachable === false && (
            <div
              className="mb-5 rounded-lg border border-[var(--color-danger)] px-4 py-3 text-[var(--color-danger)]"
              role="alert"
            >
              We can't reach the server right now. Check your internet connection and reload this page.
              {import.meta.env.DEV && (
                <span className="mt-1 block text-sm">
                  For developers: run <code>python manage.py runserver</code> in the backend folder.
                </span>
              )}
            </div>
          )}

          {mode === "login" && (
            <form onSubmit={onLogin} className="space-y-4">
              <Field
                label="Email or phone"
                type="text"
                autoComplete="username"
                required
                {...register("email", { required: true })}
              />
              <Field
                label="Password"
                type="password"
                autoComplete="current-password"
                required
                {...register("password", { required: true })}
              />
              <Button type="submit" className="w-full !min-h-[50px] text-lg" disabled={loggingIn}>
                {loggingIn ? "Signing in…" : "Sign in"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="w-full !min-h-[50px]"
                onClick={() => setMode("otp")}
              >
                Use a mobile OTP instead
              </Button>
            </form>
          )}

          {mode === "register" && (
            <form onSubmit={onRegister} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="First name"
                  autoComplete="given-name"
                  required
                  {...register("first_name", { required: true })}
                />
                <Field label="Last name" autoComplete="family-name" {...register("last_name")} />
              </div>
              <Field
                label="Email"
                type="email"
                autoComplete="email"
                required
                {...register("email", { required: true })}
              />
              <Field
                label="Phone"
                type="tel"
                autoComplete="tel"
                hint="Your mechanic calls this number about pickup."
                {...register("phone")}
              />
              <Field
                label="Password"
                type="password"
                autoComplete="new-password"
                required
                {...register("password", { required: true })}
              />
              <SelectField label="I am a" {...register("role")} defaultValue={signupRole}>
                <option value="customer">Customer</option>
                <option value="mechanic">Mechanic</option>
                <option value="shop_owner">Parts shop owner</option>
                <option value="car_showroom">Car showroom</option>
              </SelectField>
              <Button type="submit" className="w-full !min-h-[50px] text-lg" disabled={registering}>
                {registering ? "Creating…" : "Create account"}
              </Button>
            </form>
          )}

          {mode === "otp" && (
            <div className="space-y-4">
              <Field
                label="Mobile number"
                type="tel"
                autoComplete="tel"
                placeholder="9876543210"
                value={otpPhone}
                onChange={(e) => setOtpPhone(e.target.value)}
              />
              {!otpSent ? (
                <Button className="w-full !min-h-[50px] text-lg" type="button" onClick={sendOtp} disabled={requesting}>
                  {requesting ? "Sending…" : "Send OTP"}
                </Button>
              ) : (
                <form onSubmit={onVerifyOtp} className="space-y-4">
                  {debugOtp && (
                    <p className="m-0 rounded-lg bg-[var(--color-amber)] p-3 font-semibold text-[#16241d]">
                      Test OTP: {debugOtp}
                    </p>
                  )}
                  <Field
                    label="OTP"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    {...register("otp", { required: true })}
                  />
                  <Field label="First name" hint="Only needed if you are new here." {...register("first_name")} />
                  <Button type="submit" className="w-full !min-h-[50px] text-lg" disabled={verifying}>
                    {verifying ? "Checking…" : "Verify and continue"}
                  </Button>
                </form>
              )}
              <Button type="button" variant="secondary" className="w-full" onClick={() => setMode("login")}>
                Use email and password
              </Button>
            </div>
          )}

          <div className="mt-7 flex flex-wrap items-center gap-x-3 border-t border-[var(--color-border)] pt-5">
            <span className="text-muted">
              {mode === "register" ? "Already have an account?" : "New to Chennai BikeCare?"}
            </span>
            <Button
              type="button"
              variant="ghost"
              className="underline underline-offset-4"
              onClick={() => setMode(mode === "register" ? "login" : "register")}
            >
              {mode === "register" ? "Sign in" : "Create account"}
            </Button>
          </div>

          {import.meta.env.DEV && (
            <details className="mt-4 text-sm text-muted">
              <summary className="cursor-pointer">Demo accounts (testing only)</summary>
              <ul className="mt-2 space-y-1 pl-4">
                <li>customer@demo.com / Customer@123</li>
                <li>mechanic@demo.com / Mechanic@123</li>
                <li>shop@demo.com / Shop@123</li>
                <li>showroom@demo.com / Showroom@123</li>
                <li>admin@bikeservice.chennai / Admin@12345</li>
              </ul>
            </details>
          )}
        </div>
      </main>
    </div>
  );
}
