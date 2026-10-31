import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { Link } from "react-router-dom";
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
        <h1 className="font-display text-3xl font-bold">{title}</h1>
        {subtitle && <p className="text-sm mt-1" style={{ color: "var(--color-muted)" }}>{subtitle}</p>}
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
      <p className="font-display text-lg font-semibold mb-1">{title}</p>
      {description && (
        <p className="text-sm mb-4" style={{ color: "var(--color-muted)" }}>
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
      <span className="text-sm font-medium">{label}</span>
      <input id={fieldId} className="ui-field" {...props} />
      {hint && <span className="text-xs" style={{ color: "var(--color-muted)" }}>{hint}</span>}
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
      <span className="text-sm font-medium">{label}</span>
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
      <span className="text-sm font-medium">{label}</span>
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
      <p
        className={`text-[11px] uppercase tracking-wide font-semibold ${
          accent || to ? "text-[var(--color-amber)]" : "opacity-55"
        }`}
      >
        {label}
      </p>
      <p className="font-display text-3xl font-bold mt-1">{value}</p>
      {hint && <p className="text-xs opacity-50 mt-1 truncate">{hint}</p>}
    </>
  );
  const className = `block rounded-2xl px-4 py-4 no-underline ${
    accent
      ? "bg-[var(--color-forest)] text-white"
      : to
        ? "bg-[var(--color-ink)] text-white"
        : "ui-card text-[var(--color-ink)]"
  }`;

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
          <h2 className="font-display text-lg font-semibold">{title}</h2>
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
          className={`rounded-full px-3 py-1.5 text-xs font-semibold border cursor-pointer transition ${
            value === f.key
              ? "bg-[var(--color-forest)] text-white border-[var(--color-forest)]"
              : "border-[var(--color-border)] text-muted hover:bg-[var(--color-border)]/30"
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
}: {
  to: string;
  bookingNumber: string;
  title: string;
  subtitle?: string;
  status: BookingStatus;
}) {
  return (
    <Link
      to={to}
      className="ui-card flex items-center justify-between gap-3 p-4 no-underline text-[var(--color-ink)] hover:shadow-md transition-shadow"
    >
      <div className="min-w-0 flex-1">
        <p className="font-semibold capitalize">{title}</p>
        <p className="text-xs text-muted font-mono mt-0.5">{bookingNumber}</p>
        {subtitle && <p className="text-sm text-muted mt-1 line-clamp-2">{subtitle}</p>}
      </div>
      <div className="flex flex-col items-end gap-2 shrink-0">
        <StatusBadge status={status} />
        <span className="text-[var(--color-leaf)] text-lg" aria-hidden>›</span>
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
    <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
      {items.map((item) => (
        <div key={item.label} className="border-b border-[var(--color-border)] pb-2 sm:border-0 sm:pb-0">
          <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{item.label}</dt>
          <dd className="mt-0.5 font-medium">{item.value}</dd>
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
    <div className="mx-auto max-w-2xl animate-fade-up">
      <PageHeader title={title} subtitle={subtitle} />
      {stepper}
      <Card className="p-5 md:p-6 mb-4">{children}</Card>
      {footer && (
        <div className="sticky bottom-0 z-10 -mx-4 px-4 py-3 md:static md:mx-0 md:px-0 md:py-0 border-t md:border-0 border-[var(--color-border)] bg-[var(--color-sand)]/95 md:bg-transparent backdrop-blur-sm md:backdrop-blur-none">
          <div className="flex flex-wrap gap-2 justify-between">{footer}</div>
        </div>
      )}
    </div>
  );
}

export function Stepper({
  steps,
  current,
  compactLabel,
}: {
  steps: string[];
  current: number;
  compactLabel?: boolean;
}) {
  const pct = steps.length > 1 ? ((current + 1) / steps.length) * 100 : 100;
  return (
    <div className="mb-4 space-y-2">
      {compactLabel && (
        <p className="text-xs font-semibold text-muted">
          Step {current + 1} of {steps.length}: <span className="text-[var(--color-ink)]">{steps[current]}</span>
        </p>
      )}
      <div className="h-1.5 rounded-full bg-[var(--color-border)] overflow-hidden" aria-hidden>
        <div
          className="h-full rounded-full bg-[var(--color-forest)] transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
      <ol className="flex flex-wrap gap-2" aria-label="Progress">
        {steps.map((step, i) => {
          const active = i === current;
          const done = i < current;
          return (
            <li
              key={step}
              className={`rounded-full px-3 py-1 text-xs font-semibold border ${
                active
                  ? "bg-[var(--color-forest)] text-white border-[var(--color-forest)]"
                  : done
                    ? "bg-[var(--color-mint)]/30 border-[var(--color-leaf)] text-[var(--color-forest)]"
                    : "border-[var(--color-border)] opacity-60"
              }`}
              aria-current={active ? "step" : undefined}
            >
              {i + 1}. {step}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function PageRouteSkeleton() {
  return (
    <div className="page-stack animate-fade-up" aria-hidden>
      <div className="skeleton h-10 w-2/5 max-w-xs" />
      <div className="skeleton h-4 w-3/5 max-w-md" />
      <div className="skeleton h-36 w-full rounded-2xl" />
      <div className="skeleton h-48 w-full rounded-2xl" />
    </div>
  );
}
