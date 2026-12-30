import type { ReactNode } from "react";

export type BikeSlide = { src: string; label: string };

type AuthPhotoFallbackProps = {
  slides: BikeSlide[];
  activeSlide: number;
};

export default function AuthPhotoFallback({ slides, activeSlide }: AuthPhotoFallbackProps) {
  return (
    <>
      {slides.map((bike, i) => (
        <div
          key={bike.src}
          className="absolute inset-0 transition-opacity duration-[1200ms] ease-in-out"
          style={{ opacity: i === activeSlide ? 1 : 0, zIndex: i === activeSlide ? 1 : 0 }}
          aria-hidden={i !== activeSlide}
        >
          <img
            src={bike.src}
            alt={bike.label}
            className={`h-full w-full object-cover ${i === activeSlide ? "auth-kenburns" : ""}`}
          />
        </div>
      ))}
    </>
  );
}

export function AuthBackdropGradients({ children }: { children?: ReactNode }) {
  return (
    <>
      <div className="absolute inset-0 z-[2] bg-gradient-to-r from-black/60 via-black/35 to-black/20 pointer-events-none" />
      <div className="auth-showroom-vignette pointer-events-none" aria-hidden />
      {children}
    </>
  );
}