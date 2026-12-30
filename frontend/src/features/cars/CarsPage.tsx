import LoadError from "../../components/LoadError";
import { useForm } from "react-hook-form";
import { useSnackbar } from "notistack";
import { DirectionsCar } from "@mui/icons-material";
import { useCreateCarMutation, useDeleteCarMutation, useGetCarsQuery } from "../../app/api";
import {
  Button,
  Card,
  EmptyState,
  Field,
  LoadingState,
  PageHeader,
  PageSection,
  SelectField,
} from "../../components/ui";

const SEGMENTS = [
  { value: "hatchback", label: "Hatchback" },
  { value: "sedan", label: "Sedan" },
  { value: "suv", label: "SUV" },
  { value: "muv", label: "MUV / MPV" },
  { value: "luxury", label: "Luxury" },
  { value: "other", label: "Other" },
];

export default function CarsPage() {
  const { data: cars = [], isLoading, isError, refetch } = useGetCarsQuery();
  const [createCar, { isLoading: saving }] = useCreateCarMutation();
  const [removeCar] = useDeleteCarMutation();
  const { register, handleSubmit, reset } = useForm({
    defaultValues: {
      brand: "",
      model: "",
      variant: "",
      year: new Date().getFullYear(),
      registration_number: "",
      color: "",
      segment: "sedan",
      fuel_type: "petrol",
      is_primary: false,
    },
  });
  const { enqueueSnackbar } = useSnackbar();

  const onSubmit = handleSubmit(async (data) => {
    try {
      await createCar({
        ...data,
        year: Number(data.year),
        is_primary: Boolean(data.is_primary),
      }).unwrap();
      reset();
      enqueueSnackbar("Car added to garage", { variant: "success" });
    } catch {
      enqueueSnackbar("Could not add car", { variant: "error" });
    }
  });

  return (
    <div className="grid lg:grid-cols-2 gap-8 animate-fade-up">
      <section>
        <PageHeader
          title="My cars"
          subtitle="Workshop pickup, periodic service, and brand-aware estimates"
        />
        {isLoading ? (
          <LoadingState label="Loading cars" />
        ) : isError && cars.length === 0 ? (
          <LoadError onRetry={refetch} />
        ) : cars.length === 0 ? (
          <EmptyState
            title="No cars yet"
            description="Add your vehicle to book garage pickup and multi-day service."
          />
        ) : (
          <ul className="space-y-3">
            {cars.map((c) => (
              <li key={c.id} className="ui-card p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="shrink-0 flex h-14 w-14 items-center justify-center rounded-xl bg-slate-800 text-white"
                    aria-hidden
                  >
                    <DirectionsCar />
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold flex flex-wrap items-center gap-2">
                      {c.brand} {c.model}
                      {c.variant ? ` ${c.variant}` : ""}
                      {c.is_primary && (
                        <span className="text-[10px] uppercase tracking-wide rounded-full bg-amber-100 text-amber-900 px-2 py-0.5 font-bold">
                          Primary
                        </span>
                      )}
                    </p>
                    <p className="text-sm text-muted">
                      {c.registration_number} · {c.year}
                      {c.segment ? ` · ${c.segment}` : ""}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="danger"
                  className="text-xs shrink-0"
                  onClick={async () => {
                    try {
                      await removeCar(c.id).unwrap();
                      enqueueSnackbar("Removed", { variant: "success" });
                    } catch {
                      enqueueSnackbar("Could not remove", { variant: "error" });
                    }
                  }}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <PageSection title="Add car">
        <Card className="p-5 space-y-3">
          <form onSubmit={onSubmit} className="space-y-3">
            <Field label="Brand" {...register("brand", { required: true })} placeholder="Hyundai" />
            <Field label="Model" {...register("model", { required: true })} placeholder="i20" />
            <Field label="Variant" {...register("variant")} placeholder="Sportz 1.2" />
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Year" type="number" {...register("year", { required: true })} />
              <Field label="Registration" {...register("registration_number", { required: true })} />
            </div>
            <SelectField label="Segment" {...register("segment")}>
              {SEGMENTS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </SelectField>
            <SelectField label="Fuel" {...register("fuel_type")}>
              <option value="petrol">Petrol</option>
              <option value="diesel">Diesel</option>
              <option value="cng">CNG</option>
              <option value="electric">Electric</option>
              <option value="hybrid">Hybrid</option>
            </SelectField>
            <Field label="Color" {...register("color")} />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" {...register("is_primary")} />
              Primary car
            </label>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save car"}
            </Button>
          </form>
        </Card>
      </PageSection>
    </div>
  );
}