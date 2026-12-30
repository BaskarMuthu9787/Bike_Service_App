export function apiErrorDetail(error: unknown, fallback: string): string {
  return (error as { data?: { detail?: string } })?.data?.detail || fallback;
}

/** The server says this booking does not exist for the signed-in person. */
export function bookingGone(error: unknown): boolean {
  const status = (error as { status?: unknown } | undefined)?.status;
  return status === 404 || status === 403;
}
