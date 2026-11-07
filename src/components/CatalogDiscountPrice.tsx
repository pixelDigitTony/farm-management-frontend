import type { CSSProperties } from "react";
import {
  countdown,
  type DiscountPricing,
  discountStatus,
  effectivePrice,
  type ProductDiscount,
  useCatalogClock,
} from "@/lib/catalog-discounts";
import { formatPeso } from "@/lib/utils";
import { Badge } from "./ui/badge";

type PriceTypography = { body?: CSSProperties; label?: CSSProperties };

export function LiveDiscountCountdown({
  discount,
  typography,
}: {
  discount?: ProductDiscount | null;
  typography?: PriceTypography;
}) {
  const now = useCatalogClock();
  return <DiscountCountdown discount={discount} now={now} typography={typography} />;
}

export function DiscountCountdown({
  discount,
  now,
  typography,
}: {
  discount?: ProductDiscount | null;
  now: number;
  typography?: PriceTypography;
}) {
  if (!discount) return null;
  const status = discountStatus(discount, now);
  if (status !== "Active" && status !== "Scheduled") return null;
  return (
    <div className="space-y-1 text-xs">
      <Badge tone={status === "Active" ? "green" : "amber"} style={typography?.label}>
        {status === "Scheduled" ? "Upcoming · " : ""}
        {discount.type === "PERCENTAGE"
          ? `${discount.value}% off`
          : `${formatPeso(discount.value)} off`}
      </Badge>
      {status === "Scheduled" && (
        <p className="tabular-nums" style={typography?.body}>
          Starts in {countdown(discount.startsAt, now)}
        </p>
      )}
      <p className="tabular-nums" style={typography?.body}>
        Ends in {countdown(discount.endsAt, now)}
      </p>
    </div>
  );
}

export function CatalogDiscountPrice({
  pricing,
  now,
  from = false,
  showCountdown = true,
  liveCountdown = false,
  typography,
}: {
  pricing: DiscountPricing;
  now: number;
  from?: boolean;
  showCountdown?: boolean;
  liveCountdown?: boolean;
  typography?: PriceTypography;
}) {
  const price = effectivePrice(pricing, now);
  const original = Number(pricing.originalPrice ?? pricing.price ?? 0);
  return (
    <div className="space-y-2">
      <p className="font-bold" style={typography?.body}>
        {from ? "From " : ""}
        {original > price && (
          <del className="mr-2 text-sm font-normal opacity-60" style={typography?.body}>
            {formatPeso(original)}
          </del>
        )}
        {formatPeso(price)}
      </p>
      {showCountdown &&
        (liveCountdown ? (
          <LiveDiscountCountdown discount={pricing.discount} typography={typography} />
        ) : (
          <DiscountCountdown discount={pricing.discount} now={now} typography={typography} />
        ))}
    </div>
  );
}
