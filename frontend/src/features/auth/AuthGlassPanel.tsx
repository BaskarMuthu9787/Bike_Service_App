import { useEffect, useRef, type ReactNode } from "react";

type AuthGlassPanelProps = {
  children: ReactNode;
  onClose: () => void;
  title: string;
  className?: string;
};

function motionAllowed() {
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export default function AuthGlassPanel({ children, onClose, title, className = "" }: AuthGlassPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!motionAllowed()) return;
    const onMove = (e: PointerEvent) => {
      const el = panelRef.current;
      if (!el) return;
      const nx = (e.clientX / window.innerWidth - 0.5) * 2;
      const ny = (e.clientY / window.innerHeight - 0.5) * 2;
      el.style.transform = `perspective(1200px) rotateY(${nx * 4}deg) rotateX(${-ny * 3}deg) translateZ(0)`;
    };
    const onLeave = () => {
      if (panelRef.current) panelRef.current.style.transform = "";
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return (
    <div
      ref={panelRef}
      className={`auth-glass-panel auth-glass-panel-shell w-full max-w-md animate-fade-up rounded-2xl relative flex max-h-[calc(100dvh-2rem)] min-h-0 flex-col overflow-hidden p-0 ${className}`}
    >
      <button
        type="button"
        onClick={onClose}
        className="absolute right-4 top-4 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-[var(--color-amber)] text-[var(--color-ink)] text-xl font-bold leading-none hover:brightness-110"
        aria-label={`Close ${title}`}
      >
        ×
      </button>
      <div className="auth-glass-panel-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-8 py-8">
        {children}
      </div>
    </div>
  );
}