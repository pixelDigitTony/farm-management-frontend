import type { MotionOwner, MotionRole } from "./motion-profiles";

export const boutiqueScenes: Record<MotionOwner, string> = {
  SECTION: "field",
  HEADER: "cover",
  HERO: "lookbook",
  TEXT: "editorial",
  MENU: "menu",
  CATALOG: "arrivals",
  MEDIA_STORY: "spread",
  FEATURES: "notes",
  SHOWCASE: "covers",
  GALLERY: "contact-sheet",
  TESTIMONIALS: "voices",
  FAQ: "questions",
  CONTACT: "contact",
  CTA: "invitation",
  FOOTER: "imprint",
};
export const boutiqueEase = "cubic-bezier(.45,0,.3,1)";
export const openClip = "inset(0% 0% 0% 0%)";

/** Every track ends at the CSS composition, so cancelling an animation is also a safe settle. */
export function boutiqueFrames(
  owner: MotionOwner,
  role: MotionRole,
  index: number,
  small: boolean,
  strength: number,
): Keyframe[] {
  const a = (strength === 1 ? 1 : 0.45) * (small ? 0.55 : 1);
  const direction = index % 2 ? -1 : 1;
  const width = direction > 0 ? "inset(0% 100% 0% 0%)" : "inset(0% 0% 0% 100%)";
  if (role === "field")
    return owner === "FOOTER"
      ? [{ clipPath: "inset(100% 0% 0% 0%)" }, { clipPath: openClip }]
      : [
          { clipPath: "polygon(0 0, 0 0, 0 0, 0 0)" },
          { clipPath: "polygon(0 0, 200% 0, 0 200%, 0 0)" },
        ];
  if (role === "surface" || role === "action") return [{ clipPath: width }, { clipPath: openClip }];
  if (role === "rule") return [{ scale: "0 1" }, { scale: "1 1" }];
  if (role === "icon")
    return [
      { rotate: `${-45 * a}deg`, scale: ".65" },
      { rotate: "0deg", scale: "1" },
    ];
  if (role === "portal") return [{ clipPath: "inset(0% 100% 0% 0%)" }, { clipPath: openClip }];
  if (role === "status")
    return [
      { outline: "1px solid currentColor", outlineOffset: "0px" },
      { outline: "1px solid transparent", outlineOffset: "8px" },
    ];
  if (role === "card") {
    if (owner === "TESTIMONIALS")
      return [
        {
          transform: `translate(${direction * 80 * a}px, ${80 * a}px) rotate(${direction * 8 * a}deg)`,
        },
        { transform: "none" },
      ];
    if (owner === "FEATURES")
      return [
        {
          clipPath: width,
          transform: `perspective(1000px) translateX(${direction * 90 * a}px) rotateY(${direction * 18 * a}deg)`,
        },
        { clipPath: openClip, transform: "none" },
      ];
    return [
      {
        clipPath: width,
        transform: `translateY(${96 * a}px) rotate(${direction * 6 * a}deg) scale(.92)`,
      },
      { clipPath: openClip, transform: "none" },
    ];
  }
  if (role === "media" || role === "heroMedia")
    return [{ transform: `scale(${1 + 0.18 * a}) translateY(${4 * a}%)` }, { transform: "none" }];
  if (role === "heading") {
    if (owner === "HEADER") return [{ translate: "0 24px" }, { translate: "0 0" }];
    if (owner === "FOOTER")
      return [{ transform: `translateY(${100 * a}px) scaleX(1.12)` }, { transform: "none" }];
    if (owner === "HERO")
      return [
        { transform: `translate(${direction * -28}vw, 45%)`, clipPath: "inset(0 0 45% 0)" },
        { transform: "none", clipPath: openClip },
      ];
    return [
      {
        transform: `translate(${direction * -80 * a}px, ${32 * a}px)`,
        clipPath: "inset(100% 0 0 0)",
      },
      { transform: "none", clipPath: openClip },
    ];
  }
  return [
    { translate: `0 ${role === "copy" ? 24 * a : 16 * a}px`, opacity: 0.3 },
    { translate: "0 0", opacity: 1 },
  ];
}

export function boutiqueNaturalRange(top: number, viewport: number, limit: number, span: number) {
  const start = Math.max(0, top - 0.85 * viewport);
  const end = Math.min(limit, start + span * viewport);
  return end - start >= 0.2 * viewport ? { start, end } : undefined;
}
