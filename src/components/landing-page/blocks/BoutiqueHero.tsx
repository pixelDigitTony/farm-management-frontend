import { useRef, useState } from "react";
import { useMotionScope } from "../motion/LandingMotion";
import { useBoutiqueHero } from "../motion/useBoutiqueHero";

export function BoutiqueHero({
  identity,
  images,
  title,
  children,
  background,
  flow,
}: {
  identity: string;
  images: React.ReactNode[];
  title: string;
  children: React.ReactNode;
  background?: React.ReactNode;
  flow?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState<Set<number>>(() => new Set());
  const available = images
    .map((image, index) => ({ image, index }))
    .filter(({ index }) => !failed.has(index));
  const visible = available.slice(0, 4);
  useMotionScope(root, identity);
  useBoutiqueHero(root, identity, visible.length);
  return (
    <div
      className="lp-lookbook"
      ref={root}
      data-lp-motion-scope=""
      data-photo-count={visible.length}
      data-boutique-flow={flow || !visible.length || undefined}
    >
      <div className="lp-lookbook-stage">
        <div className="lp-lookbook-art" aria-hidden="true">
          <span className="lp-lookbook-echo" data-lp-motion="heading" data-lp-motion-key="echo">
            {title}
          </span>
        </div>
        <div className="lp-lookbook-photos" data-boutique-owned="">
          {visible.map(({ image, index }, order) => (
            <figure
              key={index}
              data-boutique-frame=""
              className={`lp-lookbook-photo lp-lookbook-photo-${order}`}
              onErrorCapture={() => setFailed((current) => new Set(current).add(index))}
            >
              {image}
            </figure>
          ))}
        </div>
        {background && <div className="lp-lookbook-background">{background}</div>}
        <div className="lp-lookbook-copy">{children}</div>
      </div>
      {available.length > 4 && (
        <section className="lp-lookbook-more" aria-label="More collection images">
          {available.slice(4).map(({ image, index }) => (
            <div key={index}>{image}</div>
          ))}
        </section>
      )}
    </div>
  );
}
