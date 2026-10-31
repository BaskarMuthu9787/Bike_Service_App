import type { ReactNode } from "react";
import type { RoleHeroVariant } from "../lib/roleTheme";

export function RoleHero({
  variant = "neutral",
  eyebrow,
  title,
  description,
  actions,
  compact,
  meta,
}: {
  variant?: RoleHeroVariant;
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
  compact?: boolean;
  meta?: ReactNode;
}) {
  return (
    <section
      className={`role-hero role-hero--${variant} ${compact ? "role-hero--compact" : ""}`}
      aria-label={eyebrow || title}
    >
      <div className="role-hero__glow" aria-hidden />
      <div className="role-hero__inner">
        <div className="role-hero__copy">
          {eyebrow && <p className="role-hero__eyebrow">{eyebrow}</p>}
          <h1 className="role-hero__title">{title}</h1>
          {description && <p className="role-hero__desc">{description}</p>}
          {meta && <div className="role-hero__meta">{meta}</div>}
        </div>
        {actions && <div className="role-hero__actions">{actions}</div>}
      </div>
    </section>
  );
}

export function EcosystemStrip({
  highlight = "customer",
}: {
  highlight?: "customer" | "mechanic" | "shop";
}) {
  const steps = [
    {
      id: "customer" as const,
      glyph: "🛵",
      label: "Rider",
      line: "Books service at home or workshop",
    },
    {
      id: "mechanic" as const,
      glyph: "🔧",
      label: "Mechanic",
      line: "Accepts jobs, repairs, shares estimates",
    },
    {
      id: "shop" as const,
      glyph: "🏪",
      label: "Parts shop",
      line: "Stock, discounts & walk-in sales",
    },
  ];

  return (
    <div className="eco-strip" role="img" aria-label="How riders, mechanics, and parts shops connect">
      {steps.map((step, i) => (
        <div key={step.id} className="eco-strip__flow">
          <div
            className={`eco-strip__node ${highlight === step.id ? "eco-strip__node--active" : ""}`}
          >
            <span className="eco-strip__glyph" aria-hidden>
              {step.glyph}
            </span>
            <div>
              <p className="eco-strip__label">{step.label}</p>
              <p className="eco-strip__line">{step.line}</p>
            </div>
          </div>
          {i < steps.length - 1 && (
            <span className="eco-strip__arrow" aria-hidden>
              →
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

export function RolePill({ label, title }: { label: string; title?: string }) {
  return (
    <span className="role-pill" title={title}>
      {label}
    </span>
  );
}
