import { DirectionsBike, DirectionsCar } from "@mui/icons-material";
import { useNavigate } from "react-router-dom";
import { useSnackbar } from "notistack";
import { useUpdateMeMutation } from "../../app/api";
import { useAppDispatch, useAppSelector } from "../../hooks/redux";
import { updateUser } from "../auth/authSlice";
import { customerHome, verticalPaths } from "../../lib/verticalPaths";
import { Button, Card, PageHeader } from "../../components/ui";
import type { ServiceVertical } from "../../types";
import { setVertical } from "./verticalSlice";

export default function VerticalChoosePage() {
  const user = useAppSelector((s) => s.auth.user);
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const [updateMe] = useUpdateMeMutation();
  const { enqueueSnackbar } = useSnackbar();

  const pick = async (vertical: ServiceVertical) => {
    dispatch(setVertical(vertical));
    try {
      const updated = await updateMe({ preferred_vertical: vertical }).unwrap();
      dispatch(updateUser(updated));
    } catch {
      enqueueSnackbar("Saved locally; could not sync preference", { variant: "warning" });
    }
    navigate(customerHome(vertical), { replace: true });
  };

  if (user?.role !== "customer") {
    navigate("/", { replace: true });
    return null;
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6 animate-fade-up py-4">
      <PageHeader
        title="What do you need today?"
        subtitle="Bike and car use separate consoles — nearby garages, pricing, and timelines differ."
      />

      <div className="grid sm:grid-cols-2 gap-4">
        <button
          type="button"
          onClick={() => pick("bike")}
          className="ui-card p-6 text-left hover:shadow-lg transition-shadow border-2 border-transparent hover:border-[var(--color-leaf)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-leaf)]"
        >
          <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--color-forest)] text-white mb-4">
            <DirectionsBike fontSize="large" />
          </span>
          <h2 className="font-display text-xl font-bold">Bike</h2>
          <p className="text-sm opacity-70 mt-2">
            Doorstep mechanics, same-day puncture &amp; breakdown, many nearby options in Chennai.
          </p>
          <p className="text-xs text-[var(--color-leaf)] font-semibold mt-4">Open bike console →</p>
        </button>

        <button
          type="button"
          onClick={() => pick("car")}
          className="ui-card p-6 text-left hover:shadow-lg transition-shadow border-2 border-transparent hover:border-[var(--color-amber)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-amber)]"
        >
          <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-800 text-white mb-4">
            <DirectionsCar fontSize="large" />
          </span>
          <h2 className="font-display text-xl font-bold">Car</h2>
          <p className="text-sm opacity-70 mt-2">
            Workshop pickup &amp; service, brand-aware estimates, fewer specialist garages — often 1–3 days.
          </p>
          <p className="text-xs text-[var(--color-amber)] font-semibold mt-4">Open car console →</p>
        </button>
      </div>

      <Card className="p-4">
        <p className="text-sm opacity-75">
          You can switch between bike and car anytime from the top bar. Bookings, garage, and nearby lists stay
          separate so nothing gets mixed up.
        </p>
        <Button
          type="button"
          variant="ghost"
          className="mt-2 text-sm"
          onClick={() => {
            const v = user.preferred_vertical === "car" ? "car" : "bike";
            navigate(verticalPaths.dashboard(v));
          }}
        >
          Skip — use last choice
        </Button>
      </Card>
    </div>
  );
}