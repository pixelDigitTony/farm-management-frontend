import { createLandingComponent, type LandingPageComponentType } from "@/types/landing-page";
import { blockLayouts } from "./schema";
export const blockRegistry: Record<
  LandingPageComponentType,
  {
    label: string;
    group: "Content" | "Commerce" | "Media" | "Navigation";
    icon: string;
    layouts: string[];
    create: () => ReturnType<typeof createLandingComponent>;
  }
> = Object.fromEntries(
  [
    ["HEADER", "Header", "Navigation", "solar:hamburger-menu-linear", ["CENTERED", "SPLIT"]],
    [
      "HERO",
      "Hero",
      "Content",
      "solar:star-fall-linear",
      ["LEGACY", "POSTER", "COLLAGE", "ARCHITECTURAL", "PHOTO_STRIP", "LANDSCAPE_BANNER"],
    ],
    ["TEXT", "Text", "Content", "solar:text-square-linear", ["CENTERED", "SPLIT"]],
    ["CATALOG", "Product catalog", "Commerce", "solar:shop-2-linear", ["GRID", "RAIL"]],
    ["MENU", "Menu", "Commerce", "solar:notebook-bookmark-linear", ["GRID", "RAIL"]],
    [
      "MEDIA_STORY",
      "Media story",
      "Media",
      "solar:gallery-wide-linear",
      ["STORY", "LOOKBOOK", "PORTAL"],
    ],
    ["FEATURES", "Features", "Content", "solar:shield-check-linear", ["GRID", "RAIL"]],
    ["SHOWCASE", "Showcase", "Content", "solar:widget-linear", ["GRID", "OFFERING_PATHS"]],
    ["GALLERY", "Gallery", "Media", "solar:gallery-linear", ["GRID", "RAIL", "COLLAGE"]],
    ["TESTIMONIALS", "Testimonials", "Content", "solar:chat-round-linear", ["GRID", "RAIL"]],
    ["FAQ", "Questions", "Content", "solar:question-circle-linear", ["GRID"]],
    ["CONTACT", "Contact", "Content", "solar:phone-calling-linear", ["SPLIT", "CENTERED"]],
    ["CTA", "Call to action", "Content", "solar:cursor-square-linear", ["CENTERED", "SPLIT"]],
    ["FOOTER", "Footer", "Navigation", "solar:copyright-linear", ["CENTERED", "SPLIT"]],
  ].map(([type, label, group, icon, _layouts]) => [
    type,
    {
      label,
      group,
      icon,
      layouts: [...blockLayouts[type as LandingPageComponentType]],
      create: () => createLandingComponent(type as LandingPageComponentType),
    },
  ]),
) as typeof blockRegistry;
