import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { useSnackbar } from "notistack";
import {
  useInitUpiPaymentMutation,
  usePendingUpiPaymentQuery,
  useReportUpiPaymentMutation,
} from "../app/api";
import { Button, Card } from "./ui";

type UpiChannel = "gpay" | "phonepe" | "paytm";

const CHANNEL_LABELS: Record<UpiChannel, string> = {
  gpay: "Google Pay",
  phonepe: "PhonePe",
  paytm: "Paytm",
};

type Props = {
  bookingId: number;
  purpose: "advance" | "final";
  amountLabel: string;
  onPaid?: () => void;
};

export default function UpiPaymentPanel({ bookingId, purpose, amountLabel, onPaid }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [channel, setChannel] = useState<UpiChannel | null>(null);
  const [upiUri, setUpiUri] = useState<string | null>(null);
  const [upiId, setUpiId] = useState("");
  const [amount, setAmount] = useState("");
  const [payeeName, setPayeeName] = useState("");
  const [paymentId, setPaymentId] = useState<number | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const { enqueueSnackbar } = useSnackbar();

  const { data: pendingData, refetch: refetchPending } = usePendingUpiPaymentQuery(
    { booking_id: bookingId, purpose },
    { skip: !bookingId },
  );
  const pending = pendingData?.payment;
  const [initUpi, { isLoading: initLoading }] = useInitUpiPaymentMutation();
  const [reportUpi, { isLoading: reporting }] = useReportUpiPaymentMutation();

  useEffect(() => {
    if (!upiUri) {
      setQrDataUrl(null);
      return;
    }
    QRCode.toDataURL(upiUri, { width: 220, margin: 2 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(null));
  }, [upiUri]);

  const selectChannel = async (ch: UpiChannel) => {
    setChannel(ch);
    try {
      const res = await initUpi({ booking_id: bookingId, purpose, channel: ch }).unwrap();
      setUpiUri(res.upi_uri);
      setUpiId(res.upi_id);
      setAmount(String(res.payment.amount));
      setPayeeName(res.payee_name);
      setPaymentId(res.payment.id);
      refetchPending();
    } catch (e: unknown) {
      const detail = (e as { data?: { detail?: string } })?.data?.detail;
      enqueueSnackbar(detail || "Could not start UPI payment", { variant: "error" });
      setChannel(null);
    }
  };

  const reportPaid = async () => {
    const id = paymentId ?? pending?.id;
    if (!id) return;
    try {
      await reportUpi({ payment_id: id }).unwrap();
      enqueueSnackbar("Thanks — waiting for mechanic to confirm", { variant: "success" });
      refetchPending();
      onPaid?.();
    } catch (e: unknown) {
      const detail = (e as { data?: { detail?: string } })?.data?.detail;
      enqueueSnackbar(detail || "Could not report payment", { variant: "error" });
    }
  };

  const awaitingConfirm = Boolean(pending?.customer_reported_at);

  if (awaitingConfirm) {
    return (
      <Card className="p-4 text-sm w-full">
        <p className="m-0 font-medium">
          {pending?.dispute_status === "open"
            ? `The workshop has not confirmed your payment of ₹${pending.amount}. Our team is checking it.`
            : `Payment of ₹${pending?.amount} reported. The workshop will confirm it${
                pending?.confirm_due_at
                  ? ` by ${new Date(pending.confirm_due_at).toLocaleTimeString("en-IN", {
                      hour: "numeric",
                      minute: "2-digit",
                    })}; after that our team steps in`
                  : ""
              }.`}
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-3 w-full">
      {!expanded ? (
        <Button type="button" onClick={() => setExpanded(true)}>
          Pay {amountLabel}
        </Button>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold">Pay {amountLabel}</p>
            <button
              type="button"
              className="text-xs text-muted underline bg-transparent border-0 cursor-pointer"
              onClick={() => setExpanded(false)}
            >
              Close
            </button>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wide opacity-60">Via UPI transaction</p>
            <div className="flex flex-wrap gap-2">
              {(["gpay", "phonepe", "paytm"] as UpiChannel[]).map((ch) => (
                <Button
                  key={ch}
                  type="button"
                  variant={channel === ch ? "primary" : "secondary"}
                  className="text-sm"
                  disabled={initLoading}
                  onClick={() => selectChannel(ch)}
                >
                  {CHANNEL_LABELS[ch]}
                </Button>
              ))}
            </div>
          </div>

          {channel && upiUri && (
            <Card className="p-4 space-y-3 bg-black/[0.02] dark:bg-white/[0.03]">
              <p className="font-display text-2xl font-semibold m-0">₹{amount}</p>
              <p className="text-sm font-medium">Pay with {CHANNEL_LABELS[channel]}</p>
              <p className="text-xs text-muted">
                Pay <span className="font-semibold text-[var(--color-forest)]">{payeeName}</span> · UPI{" "}
                <span className="font-mono">{upiId}</span>
              </p>
              {qrDataUrl && (
                <img src={qrDataUrl} alt="UPI QR code" className="mx-auto rounded-lg border border-[var(--color-border)]" />
              )}
              <p className="text-xs text-center text-muted">Scan in any UPI app, then tap below.</p>
              <Button type="button" className="w-full" disabled={reporting} onClick={reportPaid}>
                {reporting ? "Sending…" : "I have paid"}
              </Button>
            </Card>
          )}

          <div className="space-y-2 opacity-50 pointer-events-none select-none">
            <p className="text-xs font-bold uppercase tracking-wide">Via card transaction</p>
            <Button type="button" variant="secondary" disabled className="w-full">
              Card (coming soon)
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
