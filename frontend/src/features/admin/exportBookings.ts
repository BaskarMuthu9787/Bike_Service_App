import { useSnackbar } from "notistack";
import { useAppSelector } from "../../hooks/redux";

/** Download admin bookings CSV with JWT (plain <a href> cannot send Bearer token). */
export async function downloadBookingsCsv(accessToken: string | null): Promise<void> {
  if (!accessToken) {
    throw new Error("Please sign in as admin first");
  }
  const base = import.meta.env.VITE_API_URL || "/api/v1";
  const res = await fetch(`${base}/reports/export/bookings.csv`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "text/csv",
    },
  });
  if (!res.ok) {
    let detail = `Export failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) detail = String(data.detail);
    } catch {
      /* ignore */
    }
    throw new Error(detail);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "bookings.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function useExportBookingsCsv() {
  const access = useAppSelector((s) => s.auth.access);
  const { enqueueSnackbar } = useSnackbar();

  return async () => {
    try {
      await downloadBookingsCsv(access);
      enqueueSnackbar("Bookings CSV downloaded", { variant: "success" });
    } catch (e) {
      enqueueSnackbar(e instanceof Error ? e.message : "Export failed", { variant: "error" });
    }
  };
}
