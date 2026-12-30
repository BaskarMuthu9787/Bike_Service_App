import LoadError from "../../components/LoadError";
import { useForm } from "react-hook-form";
import { useSnackbar } from "notistack";
import { DirectionsBike } from "@mui/icons-material";
import { useCreateBikeMutation, useDeleteBikeMutation, useGetBikesQuery } from "../../app/api";
import {
  Button,
  Card,
  EmptyState,
  Field,
  LoadingState,
  PageHeader,
  PageSection,
} from "../../components/ui";

export default function BikesPage() {
  const { data: bikes = [], isLoading, isError, refetch } = useGetBikesQuery();
  const [createBike, { isLoading: saving }] = useCreateBikeMutation();
  const [removeBike] = useDeleteBikeMutation();
  const { register, handleSubmit, reset } = useForm({
    defaultValues: {
      brand: "",
      model: "",
      year: new Date().getFullYear(),
      registration_number: "",
      color: "",
      is_primary: false,
    },
  });
  const { enqueueSnackbar } = useSnackbar();

  const onSubmit = handleSubmit(async (data) => {
    try {
      await createBike({
        ...data,
        year: Number(data.year),
        is_primary: Boolean(data.is_primary),
      }).unwrap();
      reset();
      enqueueSnackbar("Bike added", { variant: "success" });
    } catch {
      enqueueSnackbar("Could not add bike", { variant: "error" });
    }
  });

  return (
    <div className="grid lg:grid-cols-2 gap-8 animate-fade-up">
      <section>
        <PageHeader title="My bikes" subtitle="Your garage for doorstep service" />
        {isLoading ? (
          <LoadingState label="Loading bikes" />
        ) : isError && bikes.length === 0 ? (
          <LoadError onRetry={refetch} />
        ) : bikes.length === 0 ? (
          <EmptyState
            title="No bikes yet"
            description="Add your first two-wheeler to start booking."
          />
        ) : (
          <ul className="space-y-3">
            {bikes.map((b) => (
              <li key={b.id} className="ui-card p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="shrink-0 flex h-14 w-14 items-center justify-center rounded-xl bg-gradient-to-br from-[var(--color-forest)] to-[var(--color-leaf)] text-white"
                    aria-hidden
                  >
                    <DirectionsBike />
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold flex flex-wrap items-center gap-2">
                      {b.brand} {b.model}
                      {b.is_primary && (
                        <span className="text-[10px] uppercase tracking-wide rounded-full bg-[var(--color-mint)]/40 text-[var(--color-forest)] px-2 py-0.5 font-bold">
                          Primary
                        </span>
                      )}
                    </p>
                    <p className="text-sm text-muted">
                      {b.registration_number} · {b.year}
                      {b.color ? ` · ${b.color}` : ""}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  className="!text-red-600 text-sm shrink-0"
                  onClick={async () => {
                    await removeBike(b.id);
                    enqueueSnackbar("Removed", { variant: "info" });
                  }}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Card className="p-5 h-fit surface-elevated">
        <PageSection title="Add a bike" description="Register a two-wheeler for faster booking.">
        <form onSubmit={onSubmit} className="space-y-3">
          <Field label="Brand" {...register("brand", { required: true })} />
          <Field label="Model" {...register("model", { required: true })} />
          <Field label="Year" type="number" {...register("year", { required: true })} />
          <Field
            label="Registration"
            placeholder="TN09AB1234"
            {...register("registration_number", { required: true })}
          />
          <Field label="Color" {...register("color")} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" {...register("is_primary")} /> Primary bike
          </label>
          <Button type="submit" className="w-full" disabled={saving}>
            {saving ? "Saving…" : "Save bike"}
          </Button>
        </form>
        </PageSection>
      </Card>
    </div>
  );
}
