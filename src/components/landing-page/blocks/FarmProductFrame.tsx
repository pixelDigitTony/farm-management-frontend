import { type CSSProperties, useEffect, useState } from "react";
import { StoredImage } from "@/components/StoredImage";
import type { FarmProductCrop, FarmVessel } from "@/types/landing-page";
import { computeFitDimensions, FARM_VESSEL_META, resolveProductCrop } from "./farm-market-frames";

// Track frame asset decode failures once per URL so broken vessel assets degrade cleanly to contained images.
const failedFrameUrls = new Set<string>();

export function FarmProductFrame({
  vessel,
  imageUrl,
  productName,
  productKey,
  crops,
  className,
}: {
  vessel: FarmVessel;
  imageUrl?: string;
  productName: string;
  productKey: string;
  crops?: FarmProductCrop[];
  className?: string;
}) {
  const meta = FARM_VESSEL_META[vessel];
  const crop = resolveProductCrop(productKey, crops, imageUrl);
  const [decoded, setDecoded] = useState<{ url: string; ratio: number }>();
  const naturalRatio = decoded && decoded.url === imageUrl ? decoded.ratio : 1;
  const [failedPhoto, setFailedPhoto] = useState<string>();
  const [frameFailed, setFrameFailed] = useState(() => failedFrameUrls.has(meta.frameUrl));

  useEffect(() => {
    if (failedFrameUrls.has(meta.frameUrl)) {
      setFrameFailed(true);
      return;
    }
    setFrameFailed(false);
    if (typeof Image === "undefined") return;
    let cancelled = false;
    const probe = new Image();
    probe.onerror = () => {
      failedFrameUrls.add(meta.frameUrl);
      if (!cancelled) setFrameFailed(true);
    };
    probe.src = meta.frameUrl;
    return () => {
      cancelled = true;
    };
  }, [meta.frameUrl]);

  const fitSize = crop.fit ? computeFitDimensions(vessel, naturalRatio) : undefined;
  const platterStyle = {
    "--farm-cx": `${crop.x}%`,
    "--farm-cy": `${crop.y}%`,
    "--farm-magnify": String(crop.zoom / 100),
    ...(fitSize
      ? {
          "--farm-fit-w": `${fitSize.widthPercent.toFixed(3)}%`,
          "--farm-fit-h": `${fitSize.heightPercent.toFixed(3)}%`,
        }
      : {}),
  } as CSSProperties;

  const missingPhoto = !imageUrl || failedPhoto === imageUrl;

  return (
    <span className={`lp-farm-mount ${className ?? ""}`} aria-hidden="true">
      <span
        className={`lp-farm-platter ${meta.className} ${crop.fit ? "lp-farm-whole" : ""} ${frameFailed ? "lp-farm-frame-fallback" : ""}`}
        style={platterStyle}
      >
        <span className="lp-farm-well">
          {missingPhoto ? (
            <span className="lp-farm-unavailable-label">
              {frameFailed ? productName : "Photo unavailable"}
            </span>
          ) : (
            <span className="lp-farm-crop">
              <StoredImage
                src={imageUrl}
                loading="lazy"
                alt=""
                draggable={false}
                placeholder="skeleton"
                onLoad={(event) => {
                  const img = event.currentTarget;
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    setDecoded({ url: imageUrl, ratio: img.naturalWidth / img.naturalHeight });
                  }
                }}
                onError={() => setFailedPhoto(imageUrl)}
              />
            </span>
          )}
          {frameFailed && !missingPhoto && (
            <span className="lp-farm-fallback-photo">{productName}</span>
          )}
        </span>
      </span>
    </span>
  );
}
