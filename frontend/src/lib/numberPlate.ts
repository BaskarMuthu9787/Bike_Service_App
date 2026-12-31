/** "tn09ab1234" → "TN 09 AB 1234". Anything that is not a normal registration is shown as typed. */
export function formatPlate(registration?: string | null): string {
  const raw = (registration || "").trim().toUpperCase();
  const match = raw.replace(/[\s-]/g, "").match(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/);
  return match ? match.slice(1).filter(Boolean).join(" ") : raw;
}

/** A mechanic nobody has rated yet is new, not a zero-star mechanic. */
export function ratingText(avg?: string | number | null, count?: number | null): string {
  if (!count) return "New, no ratings yet";
  return `★ ${Number(avg).toFixed(1)} from ${count} rating${count === 1 ? "" : "s"}`;
}

export function jobsText(jobs?: number | null): string {
  if (!jobs) return "";
  return `${jobs} job${jobs === 1 ? "" : "s"} done`;
}
