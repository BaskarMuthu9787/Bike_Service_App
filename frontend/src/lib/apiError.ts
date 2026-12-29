export function apiErrorDetail(error: unknown, fallback: string): string {
  return (error as { data?: { detail?: string } })?.data?.detail || fallback;
}
