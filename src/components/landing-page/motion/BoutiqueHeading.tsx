import { useEffect, useRef, useState } from "react";
import { useLandingMotion } from "./LandingMotion";

/** Measure natural line breaks in a separate text copy; React retains ownership of all visible nodes. */
export function BoutiqueHeading({
  as: Tag = "h2",
  children,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement> & { as?: "h1" | "h2" | "h3" }) {
  const { boutique } = useLandingMotion();
  const root = useRef<HTMLHeadingElement>(null);
  const measure = useRef<HTMLSpanElement>(null);
  const text = typeof children === "string" ? children : undefined;
  const [lines, setLines] = useState<string[]>([]);
  useEffect(() => {
    const node = measure.current,
      heading = root.current;
    if (
      !boutique ||
      !text ||
      !node ||
      !heading ||
      typeof Range.prototype.getBoundingClientRect !== "function" ||
      typeof ResizeObserver === "undefined"
    )
      return;
    let active = true;
    const update = () => {
      if (!active || !node.firstChild) return;
      const result: string[] = [];
      let lastTop = -1;
      for (const match of text.matchAll(/\S+\s*/g)) {
        const range = document.createRange();
        range.setStart(node.firstChild, match.index);
        range.setEnd(node.firstChild, match.index + match[0].trimEnd().length);
        const top = Math.round(range.getBoundingClientRect().top);
        if (top !== lastTop) {
          result.push(match[0]);
          lastTop = top;
        } else result[result.length - 1] += match[0];
      }
      setLines((previous) => (previous.join("\n") === result.join("\n") ? previous : result));
    };
    update();
    document.fonts?.ready.then(update);
    const observer = new ResizeObserver(update);
    observer.observe(heading);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [boutique, text]);
  if (!boutique || !text) return <Tag {...props}>{children}</Tag>;
  return (
    <Tag
      {...props}
      ref={root}
      data-lp-motion={undefined}
      className={`lp-boutique-heading ${props.className ?? ""}`}
    >
      <span className="lp-boutique-measure" aria-hidden="true" ref={measure}>
        {text}
      </span>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {(lines.length ? lines : [text]).map((line, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: Repeated text lines need distinct positional masks; they have no component state.
          <span className="lp-boutique-line-mask" key={`${index}:${line}`}>
            <span
              data-lp-motion="heading"
              data-lp-motion-key={`line:${index}:${line}`}
              className="lp-boutique-line"
            >
              {line}
            </span>
          </span>
        ))}
      </span>
    </Tag>
  );
}
