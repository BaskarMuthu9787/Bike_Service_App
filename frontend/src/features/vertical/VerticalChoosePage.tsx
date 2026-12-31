import { useNavigate } from "react-router-dom";
import { useSnackbar } from "notistack";
import { useUpdateMeMutation } from "../../app/api";
import { useAppDispatch, useAppSelector } from "../../hooks/redux";
import { updateUser } from "../auth/authSlice";
import { customerHome, verticalPaths } from "../../lib/verticalPaths";
import ServiceIcon from "../../components/brand/ServiceIcon";
import { Button, PageHeader } from "../../components/ui";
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
    <div className="mx-auto max-w-3xl space-y-6 py-4">
      <PageHeader title="What do you need today?" subtitle="You can switch between bike and car any time from the menu." />

      <div className="grid gap-4 sm:grid-cols-2">
        {(
          [
            ["bike", "Bike or scooter", "A mechanic picks it up from your gate, or you take it to the workshop."],
            ["car", "Car", "Garage service with pickup. Most jobs take one to three days."],
          ] as const
        ).map(([value, title, text]) => (
          <button key={value} type="button" onClick={() => pick(value)} className="choice flex-col gap-4 p-6 text-left">
            <span className="flex h-28 w-full items-center justify-center rounded-lg bg-[var(--color-amber)] text-[#16241d]">
              <ServiceIcon service={value} sx={{ fontSize: 76 }} />
            </span>
            <span>
              <span className="block text-2xl font-bold leading-tight">{title}</span>
              <span className="mt-1 block text-muted">{text}</span>
            </span>
          </button>
        ))}
      </div>

      <Button
        type="button"
        variant="ghost"
        onClick={() => {
          const v = user.preferred_vertical === "car" ? "car" : "bike";
          navigate(verticalPaths.dashboard(v));
        }}
      >
        Skip and use my last choice
      </Button>
    </div>
  );
}
