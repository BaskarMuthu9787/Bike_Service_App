import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { Link } from "react-router-dom";
import NumberPlate from "./brand/NumberPlate";
import ServiceIcon from "./brand/ServiceIcon";
import StatusBadge from "./StatusBadge";
import type { BookingStatus } from "../types";

type ButtonVariant = "primary" | "secondary" | "amber" | "danger" | "ghost";

const btnVariant: Record<ButtonVariant, string> = {
  primary: "ui-btn-primary",
  secondary: "ui-btn-secondary",
  amber: "ui-btn-amber",
  danger: "ui-btn-danger",
  ghost: "ui-btn-ghost",
};

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return <button className={`ui-btn ${btnVariant[variant]} ${className}`} {...props} />;
}

export function ButtonLink({
  to,
  variant = "primary",
  className = "",
  children,
}: {
  to: string;
  variant?: ButtonVariant;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link to={to} className={`ui-btn ${btnVariant[variant]} ${className}`}>
      {children}
    </Link>
  );
}

export function Card({
  className = "",
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return <div className={`ui-card ${className}`}>{children}</div>;
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 mb-6">
      <div>
        <h1 className="m-0 text-3xl font-bold leading-tight md:text-4xl">{title}</h1>
        {subtitle && <p className="mt-1 mb-0" style={{ color: "var(--color-muted)" }}>{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <Card className="p-8 text-center border-dashed">
      <p className="font-display text-xl font-bold mb-1">{title}</p>
      {description && (
        <p className="mx-auto mb-4 max-w-md" style={{ color: "var(--color-muted)" }}>
          {description}
        </p>
      )}
      {action}
    </Card>
  );
}

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <span className="sr-only">{label}</span>
      <div className="skeleton h-10 w-1/3" />
      <div className="skeleton h-40 w-full" />
    </div>
  );
}

export function Field({
  label,
  id,
  hint,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const fieldId = id || props.name;
  return (
    <label className="block space-y-1.5" htmlFor={fieldId}>
      <span className="font-semibold">{label}</span>
      <input id={fieldId} className="ui-field" {...props} />
      {hint && <span className="text-sm" style={{ color: "var(--color-muted)" }}>{hint}</span>}
    </label>
  );
}

export function SelectField({
  label,
  id,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string; children: ReactNode }) {
  const fieldId = id || props.name;
  return (
    <label className="block space-y-1.5" htmlFor={fieldId}>
      <span className="font-semibold">{label}</span>
      <select id={fieldId} className="ui-field" {...props}>
        {children}
      </select>
    </label>
  );
}

export function TextAreaField({
  label,
  id,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) {
  const fieldId = id || props.name;
  return (
    <label className="block space-y-1.5" htmlFor={fieldId}>
      <span className="font-semibold">{label}</span>
      <textarea id={fieldId} className="ui-field min-h-24" {...props} />
    </label>
  );
}

export function KpiCard({
  label,
  value,
  hint,
  to,
  accent,
}: {
  label: string;
  value: string | number;
  hint?: string;
  to?: string;
  accent?: boolean;
}) {
  const inner = (
    <>
      <p className={`m-0 text-sm ${accent ? "text-white/85" : "text-muted"}`}>{label}</p>
      <p className="font-display mb-0 mt-1 text-3xl font-bold leading-none">{value}</p>
      {hint && (
        <p className={`mb-0 mt-1.5 truncate text-sm ${accent ? "text-white/85" : "text-muted"}`}>{hint}</p>
      )}
    </>
  );
  const className = `block rounded-xl px-4 py-4 no-underline ${
    accent ? "bg-[var(--color-forest)] text-white" : "ui-card text-[var(--color-ink)]"
  } ${to ? "hover:border-[var(--color-leaf)]" : ""}`;

  if (to) {
    return (
      <Link to={to} className={className}>
        {inner}
      </Link>
    );
  }
  return <div className={className}>{inner}</div>;
}

export function PageSection({
  title,
  description,
  actions,
  children,
  className = "",
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={className}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="m-0 text-xl font-bold">{title}</h2>
          {description && <p className="text-sm text-muted mt-0.5">{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function FilterChips<T extends string>({
  options,
  value,
  onChange,
  ariaLabel = "Filter",
}: {
  options: { key: T; label: string }[];
  value: T;
  onChange: (key: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div className="flex flex-wrap gap-2 mb-4" role="tablist" aria-label={ariaLabel}>
      {options.map((f) => (
        <button
          key={f.key}
          type="button"
          role="tab"
          aria-selected={value === f.key}
          onClick={() => onChange(f.key)}
          className={`min-h-10 rounded-full px-4 py-1.5 text-sm font-semibold border cursor-pointer transition ${
            value === f.key
              ? "bg-[var(--color-forest)] text-white border-[var(--color-forest)]"
              : "border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-ink)] hover:border-[var(--color-leaf)]"
          }`}
        >
          {f.label}
        </button>
      ))}
    </div>
  );
}

export function BookingListCard({
  to,
  bookingNumber,
  title,
  subtitle,
  status,
  service,
  plate,
}: {
  to: string;
  bookingNumber: string;
  title: string;
  subtitle?: string;
  status: BookingStatus;
  /** Service code, for the icon. */
  service?: string;
  /** Registration number of the vehicle. */
  plate?: string | null;
}) {
  return (
    <Link to={to} className="choice items-start gap-3 p-4">
      {service && (
        <span className="choice__icon">
          <ServiceIcon service={service} />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <p className="m-0 text-lg font-bold leading-tight first-letter:uppercase">{title}</p>
          <StatusBadge status={status} />
        </div>
        {subtitle && <p className="mb-0 mt-1 line-clamp-2 leading-snug text-muted">{subtitle}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {plate && <NumberPlate registration={plate} />}
          <span className="text-sm text-muted">{bookingNumber}</span>
        </div>
      </div>
    </Link>
  );
}

export function SummaryGrid({
  items,
}: {
  items: { label: string; value: ReactNode }[];
}) {
  return (
    <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-3">
      {items.map((item) => (
        <div key={item.label} className="border-b border-[var(--color-border)] pb-2 sm:border-0 sm:pb-0">
          <dt className="text-sm text-muted">{item.label}</dt>
          <dd className="m-0 font-semibold break-words">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function WizardShell({
  title,
  subtitle,
  stepper,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  stepper?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={title} subtitle={subtitle} />
      {stepper}
      <Card className="p-5 md:p-6 mb-4">{children}</Card>
      {footer && (
        <div className="sticky bottom-[56px] z-10 -mx-4 px-4 py-3 md:static md:mx-0 md:px-0 md:py-0 md:pb-0 border-t md:border-0 border-[var(--color-border)] bg-[var(--color-sand)]/95 md:bg-transparent backdrop-blur-sm md:backdrop-blur-none">
          <div className="flex flex-wrap gap-2 justify-between">{footer}</div>
        </div>
      )}
    </div>
  );
}

export function Stepper({
  steps,
  current,
  expandable = false,
}: {
  steps: string[];
  current: number;
  /** Long lists stay folded; the bar and the current step are always visible. */
  expandable?: boolean;
}) {
  const next = steps[current + 1];
  return (
    <div className="mb-4">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="m-0 text-lg font-bold leading-tight">{steps[current]}</p>
        <p className="m-0 text-sm text-muted">
          Step {current + 1} of {steps.length}
        </p>
      </div>
      <div className="steps-bar" aria-hidden>
        {steps.map((step, i) => (
          <span key={step} className={i < current || (expandable && i === steps.length - 1 && i === current) ? "is-done" : i === current ? "is-active" : ""} />
        ))}
      </div>
      {next && <p className="mb-0 mt-2 text-sm text-muted">Next: {next}</p>}
      {expandable && (
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-semibold text-[var(--color-leaf)]">
            See all {steps.length} steps
          </summary>
          <ol className="mt-3 space-y-1.5 p-0" aria-label="Progress">
            {steps.map((step, i) => (
              <li
                key={step}
                className={`flex list-none items-center gap-2.5 ${i > current ? "text-muted" : ""} ${i === current ? "font-bold" : ""}`}
                aria-current={i === current ? "step" : undefined}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                    i < current
                      ? "bg-[var(--color-forest)] text-white"
                      : i === current
                        ? "bg-[var(--color-amber)] text-[#16241d]"
                        : "border border-[var(--color-border)]"
                  }`}
                  aria-hidden
                >
                  {i < current ? "✓" : i + 1}
                </span>
                {step}
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}

export function PageRouteSkeleton() {
  return (
    <div className="page-stack" aria-hidden>
      <div className="skeleton h-10 w-2/5 max-w-xs" />
      <div className="skeleton h-4 w-3/5 max-w-md" />
      <div className="skeleton h-36 w-full rounded-2xl" />
      <div className="skeleton h-48 w-full rounded-2xl" />
    </div>
  );
}
