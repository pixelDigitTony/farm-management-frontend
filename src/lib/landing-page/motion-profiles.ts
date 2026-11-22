import type { LandingPageComponentType, MotionSettings } from "@/types/landing-page";

export const motionRoles = {
  field: { duration: 1800, travel: 0, order: 0 },
  surface: { duration: 1600, travel: 0, order: 0 },
  rule: { duration: 1800, travel: 0, order: 0 },
  icon: { duration: 1400, travel: 0, order: 1 },
  actionLabel: { duration: 1200, travel: 16, order: 3 },
  section: { duration: 1600, travel: 0, order: 0 },
  eyebrow: { duration: 1200, travel: 16, order: 0 },
  heading: { duration: 1400, travel: 30, order: 1 },
  copy: { duration: 1600, travel: 22, order: 2 },
  action: { duration: 1200, travel: 16, order: 3 },
  card: { duration: 1500, travel: 24, order: 0 },
  media: { duration: 1800, travel: 0, order: 1 },
  heroMedia: { duration: 2000, travel: 0, order: 0 },
  portal: { duration: 1800, travel: 0, order: 0 },
  status: { duration: 1000, travel: 0, order: 0 },
} as const;
export type MotionRole = keyof typeof motionRoles;
export type MotionOwner = LandingPageComponentType | "SECTION";

const mediaOwners = new Set<MotionOwner>([
  "HERO",
  "MENU",
  "CATALOG",
  "MEDIA_STORY",
  "GALLERY",
  "SHOWCASE",
  "TESTIMONIALS",
]);

export function motionPresets(owner: MotionOwner): MotionSettings["preset"][] {
  return [
    "NONE",
    "REVEAL",
    ...(mediaOwners.has(owner) ? (["IMAGE_REVEAL"] as const) : []),
    ...(owner === "HERO" ? (["PARALLAX"] as const) : []),
    ...(owner === "MEDIA_STORY" ? (["STICKY_STORY"] as const) : []),
  ];
}

export function motionPreset(owner: MotionOwner, settings?: MotionSettings) {
  return settings && motionPresets(owner).includes(settings.preset) ? settings.preset : "REVEAL";
}

export function motionIsStatic(settings: MotionSettings | undefined, mobile: boolean) {
  return settings?.preset === "NONE" || (mobile && settings?.mobile === "STATIC");
}

export function entranceDuration(duration: number) {
  return Math.min(2000, Math.max(1000, duration));
}

export function scrollRange(top: number, height: number, viewport: number, limit: number) {
  const start = Math.max(0, top - 0.9 * viewport);
  const end = Math.min(limit, top - 0.9 * viewport + Math.max(0.6 * viewport, 0.85 * height));
  if (end - start < 0.25 * viewport) return undefined;
  return { start, end };
}
