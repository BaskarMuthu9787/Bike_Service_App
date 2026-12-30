import { useCallback, useRef, type ReactNode } from "react";

type TiltSurfaceProps = {
  children: ReactNode;
  className?: string;
  /** Max tilt in degrees */
  intensity?: number;
};

function motionAllowed() {
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export default function TiltSurface({
  children,
  className = "",
  intensity = 7,
}: TiltSurfaceProps) {
  const ref = useRef<HTMLDivElement>(null);

  const reset = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.transform = "";
    el.style.boxShadow = "";
  }, []);

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!motionAllowed()) return;
      const el = ref.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width - 0.5;
      const py = (e.clientY - rect.top) / rect.height - 0.5;
      el.style.transform = `perspective(920px) rotateX(${-py * intensity}deg) rotateY(${px * intensity}deg) translateY(-2px)`;
      el.style.boxShadow = "var(--shadow-dash-lift)";
    },
    [intensity],
  );

  return (
    <div
      ref={ref}
      className={`dash-tilt-surface ${className}`}
      onPointerMove={onPointerMove}
      onPointerLeave={reset}
      onPointerCancel={reset}
      onBlur={reset}
    >
      {children}
    </div>
  );
}