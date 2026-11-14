import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { apiBlob, sessionUserStore } from "@/api/client";
import { Button } from "@/components/ui/button";
import { formatPeso } from "@/lib/utils";
import type { CustomerOrder } from "@/types/domain";

export function PaymentEvidence({ order }: { order: CustomerOrder }) {
  const [open, setOpen] = useState(false);
  const [fullSize, setFullSize] = useState(false);
  const [url, setUrl] = useState("");
  const proof = useQuery({
    queryKey: ["order-payment-proof", sessionUserStore.get()?.id, order._id],
    queryFn: ({ signal }) =>
      apiBlob(`/orders/${order._id}/payment-proof`, { signal, cache: "no-store" }),
    enabled: open,
    retry: false,
    gcTime: 0,
  });
  useEffect(() => {
    if (!proof.data || !open) {
      setUrl("");
      return;
    }
    const blobUrl = URL.createObjectURL(proof.data);
    setUrl(blobUrl);
    return () => URL.revokeObjectURL(blobUrl);
  }, [proof.data, open]);
  const payment = order.paymentSubmission;
  if (!payment) return null;
  return (
    <section className="space-y-3 rounded-2xl border p-4">
      <h3 className="font-semibold">Payment proof submitted</h3>
      <p className="text-sm">Awaiting store verification</p>
      <dl className="grid gap-3 break-words text-sm sm:grid-cols-2">
        <div>
          <dt className="font-medium">Sender</dt>
          <dd>{payment.senderName}</dd>
        </div>
        <div>
          <dt className="font-medium">Reference number</dt>
          <dd>{payment.reference}</dd>
        </div>
        <div>
          <dt className="font-medium">Amount paid</dt>
          <dd>
            {formatPeso(payment.amount)} of {formatPeso(order.total)}
          </dd>
        </div>
        <div>
          <dt className="font-medium">Payment time</dt>
          <dd>
            {new Intl.DateTimeFormat("en-PH", {
              dateStyle: "medium",
              timeStyle: "short",
              timeZone: payment.timeZone,
            }).format(new Date(payment.paidAt))}{" "}
            ({payment.timeZone})
          </dd>
        </div>
        {payment.sendingBank && (
          <div>
            <dt className="font-medium">Sending bank</dt>
            <dd>{payment.sendingBank}</dd>
          </div>
        )}
        {payment.note && (
          <div>
            <dt className="font-medium">Payment note</dt>
            <dd className="whitespace-pre-wrap">{payment.note}</dd>
          </div>
        )}
      </dl>
      {Number(payment.amount) !== Number(order.total) && (
        <p className="text-sm font-semibold text-amber-800">
          The reported payment differs from the order total.
        </p>
      )}
      <Button type="button" variant="outline" onClick={() => setOpen(!open)}>
        {open ? "Hide screenshot" : "View screenshot"}
      </Button>
      {open && proof.isFetching && <p role="status">Loading screenshot…</p>}
      {open && proof.isError && (
        <p role="alert">
          {proof.error.message}{" "}
          <Button type="button" variant="outline" onClick={() => void proof.refetch()}>
            Retry
          </Button>
        </p>
      )}
      {open && url && (
        <div className="space-y-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-pressed={fullSize}
            onClick={() => setFullSize(!fullSize)}
          >
            {fullSize ? "Fit screenshot" : "Zoom screenshot"}
          </Button>
          <section
            className="max-h-[55dvh] overflow-auto rounded-lg"
            tabIndex={fullSize ? 0 : undefined}
            aria-label="Payment screenshot viewer"
          >
            <img
              className={fullSize ? "max-w-none" : "max-w-full"}
              src={url}
              alt={`Payment screenshot for order ${order.orderNumber}`}
            />
          </section>
        </div>
      )}
    </section>
  );
}
