import { useState } from "react";
import { useSnackbar } from "notistack";
import { usePaymentHistoryQuery } from "../../app/api";
import { useAppSelector } from "../../hooks/redux";
import type { Payment } from "../../types";
import { Button, Card, EmptyState, LoadingState, PageHeader } from "../../components/ui";

async function downloadInvoicePdf(payment: Payment, accessToken: string | null) {
  if (!accessToken) {
    throw new Error("Please sign in again");
  }
  const base = import.meta.env.VITE_API_URL || "/api/v1";
  const res = await fetch(`${base}/payments/${payment.id}/invoice/`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) {
    let detail = `Download failed (${res.status})`;
    const ct = res.headers.get("content-type") || "";
    if (ct.includes("application/json")) {
      try {
        const data = await res.json();
        if (data?.detail) detail = String(data.detail);
      } catch {
        /* ignore */
      }
    }
    throw new Error(detail);
  }
  const blob = await res.blob();
  if (!blob.size || !blob.type.includes("pdf")) {
    throw new Error("Invoice file was not returned. Try again or contact support.");
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${payment.invoice_number || `invoice-${payment.id}`}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function downloadHistoryReport(accessToken: string | null) {
  if (!accessToken) throw new Error("Please sign in again");
  const base = import.meta.env.VITE_API_URL || "/api/v1";
  const res = await fetch(`${base}/payments/history/report/`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) {
    let detail = `Download failed (${res.status})`;
    const ct = res.headers.get("content-type") || "";
    if (ct.includes("application/json")) {
      try {
        const data = await res.json();
        if (data?.detail) detail = String(data.detail);
      } catch {
        /* ignore */
      }
    }
    throw new Error(detail);
  }
  const blob = await res.blob();
  if (!blob.size || !blob.type.includes("pdf")) {
    throw new Error("Report file was not returned. Try again.");
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "chennai-bikecare-payment-history.pdf";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** "captured" is the payment company's word for received. */
const paymentStatus = (status: string) => (status === "captured" ? "paid" : status.replace(/_/g, " "));

export default function PaymentsPage() {
  const { data: payments = [], isLoading } = usePaymentHistoryQuery();
  const access = useAppSelector((s) => s.auth.access);
  const { enqueueSnackbar } = useSnackbar();
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [downloadingReport, setDownloadingReport] = useState(false);

  const onDownload = async (p: Payment) => {
    setDownloadingId(p.id);
    try {
      await downloadInvoicePdf(p, access);
      enqueueSnackbar("Invoice downloaded", { variant: "success" });
    } catch (e) {
      enqueueSnackbar(e instanceof Error ? e.message : "Download failed", { variant: "error" });
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Payment history"
        subtitle="Download any bill, or all of them in one PDF"
        actions={
          payments.length > 0 ? (
            <Button
              type="button"
              variant="secondary"
              disabled={downloadingReport}
              onClick={async () => {
                setDownloadingReport(true);
                try {
                  await downloadHistoryReport(access);
                  enqueueSnackbar("Payment report downloaded", { variant: "success" });
                } catch (e) {
                  enqueueSnackbar(e instanceof Error ? e.message : "Download failed", {
                    variant: "error",
                  });
                } finally {
                  setDownloadingReport(false);
                }
              }}
            >
              {downloadingReport ? "Preparing…" : "Download full report (PDF)"}
            </Button>
          ) : undefined
        }
      />

      {isLoading ? (
        <LoadingState label="Loading payments" />
      ) : payments.length === 0 ? (
        <EmptyState
          title="No payments yet"
          description="Payments appear here after you pay for a completed service."
        />
      ) : (
        <>
          <ul className="md:hidden space-y-3">
            {payments.map((p) => (
              <li key={p.id} className="ui-card p-4 space-y-2">
                <div className="flex justify-between gap-2">
                  <p className="font-semibold">
                    {p.invoice_number || p.razorpay_order_id}
                  </p>
                  <span className="font-display text-lg font-bold">₹{p.amount}</span>
                </div>
                <p className="text-sm text-muted first-letter:uppercase">
                  {p.purpose}, {paymentStatus(p.status)}
                </p>
                {(p.invoice_pdf || p.invoice_number) && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-sm"
                    disabled={downloadingId === p.id}
                    onClick={() => onDownload(p)}
                  >
                    {downloadingId === p.id ? "Downloading…" : "Download PDF"}
                  </Button>
                )}
              </li>
            ))}
          </ul>

          <Card className="hidden md:block overflow-x-auto p-0">
            <table className="ui-table">
              <caption className="sr-only">Payment history</caption>
              <thead className="border-b border-[var(--color-border)] opacity-50">
                <tr>
                  <th scope="col" className="px-4 py-3">Invoice</th>
                  <th scope="col" className="px-4 py-3">Amount</th>
                  <th scope="col" className="px-4 py-3">Purpose</th>
                  <th scope="col" className="px-4 py-3">Status</th>
                  <th scope="col" className="px-4 py-3">PDF</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} className="border-b border-[var(--color-border)]">
                    <td className="px-4 py-3">{p.invoice_number || p.razorpay_order_id}</td>
                    <td className="px-4 py-3">₹{p.amount}</td>
                    <td className="px-4 py-3 capitalize">{p.purpose}</td>
                    <td className="px-4 py-3 first-letter:uppercase">{paymentStatus(p.status)}</td>
                    <td className="px-4 py-3">
                      {p.invoice_pdf || p.invoice_number ? (
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={downloadingId === p.id}
                          onClick={() => onDownload(p)}
                        >
                          {downloadingId === p.id ? "Downloading…" : "Download"}
                        </Button>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </div>
  );
}
