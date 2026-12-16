import type { CSSProperties } from "react";
import type {
  LandingFontFamily,
  LandingPageComponent,
  LandingTextRole,
  LandingTextStyle,
} from "@/types/landing-page";
import "./typography-fonts.css";

export const landingFontRegistry = {
  INTER: { name: "Inter", fallback: "sans-serif" },
  MANROPE: { name: "Manrope", fallback: "sans-serif" },
  POPPINS: { name: "Poppins", fallback: "sans-serif" },
  MONTSERRAT: { name: "Montserrat", fallback: "sans-serif" },
  LORA: { name: "Lora", fallback: "serif" },
  PLAYFAIR_DISPLAY: { name: "Playfair Display", fallback: "serif" },
  FRAUNCES: { name: "Fraunces", fallback: "serif" },
  OSWALD: { name: "Oswald", fallback: "sans-serif" },
  ROBOTO_MONO: { name: "Roboto Mono", fallback: "monospace" },
} satisfies Record<LandingFontFamily, { name: string; fallback: string }>;

export function landingFontStack(family: LandingFontFamily) {
  const font = landingFontRegistry[family];
  return `"Landing ${font.name}", ${font.fallback}`;
}

function resolveTextStyle(style?: LandingTextStyle): CSSProperties | undefined {
  if (!style) return undefined;
  return {
    fontFamily: style.fontFamily ? landingFontStack(style.fontFamily) : undefined,
    fontWeight: style.fontWeight,
    fontStyle: style.fontStyle,
  };
}

export function landingTextStyles(block: LandingPageComponent) {
  const typography = block.appearance?.typography;
  return {
    heading: resolveTextStyle(typography?.heading),
    body: resolveTextStyle(typography?.body),
    label: resolveTextStyle(typography?.label),
  } satisfies Record<LandingTextRole, CSSProperties | undefined>;
}
