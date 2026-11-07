import { useId } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { landingFontFamilies } from "@/lib/landing-page/schema";
import { landingFontRegistry, landingFontStack } from "@/lib/landing-page/typography";
import type {
  LandingFontFamily,
  LandingPageComponent,
  LandingTextRole,
  LandingTextStyle,
  LandingTypography,
} from "@/types/landing-page";

const roleNames = {
  heading: "Headings",
  body: "Body text",
  label: "Labels & buttons",
} satisfies Record<LandingTextRole, string>;
const roles: LandingTextRole[] = ["heading", "body", "label"];
const textOnlyRoles: LandingTextRole[] = ["heading", "body"];
const weights = [
  [400, "Regular"],
  [500, "Medium"],
  [600, "Semibold"],
  [700, "Bold"],
] as const;
const defaultFont = "default";

function RoleFields({
  role,
  style,
  onChange,
  disabled,
}: {
  role: LandingTextRole;
  style?: LandingTextStyle;
  onChange: (style?: LandingTextStyle) => void;
  disabled: boolean;
}) {
  const fontId = useId();
  const roleName = roleNames[role];
  return (
    <fieldset className="space-y-2 rounded-lg border border-stone-200 p-2">
      <legend className="px-1 text-xs font-semibold">{roleName}</legend>
      <div className="lb-field">
        <label htmlFor={fontId}>Font</label>
        <Select
          disabled={disabled}
          value={style?.fontFamily ?? defaultFont}
          onValueChange={(value) =>
            onChange({
              ...style,
              fontFamily: value === defaultFont ? undefined : (value as LandingFontFamily),
            })
          }
        >
          <SelectTrigger id={fontId} aria-label={`${roleName} font`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-[min(20rem,var(--radix-select-content-available-height))]">
            <SelectItem value={defaultFont}>Use page default</SelectItem>
            {landingFontFamilies.map((family) => (
              <SelectItem
                key={family}
                value={family}
                style={{ fontFamily: landingFontStack(family) }}
              >
                {landingFontRegistry[family].name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="lb-field">
          <span>Weight</span>
          <select
            aria-label={`${roleName} weight`}
            value={style?.fontWeight ?? ""}
            onChange={(event) =>
              onChange({
                ...style,
                fontWeight: weights.find(([value]) => String(value) === event.target.value)?.[0],
              })
            }
          >
            <option value="">Default</option>
            {weights.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="lb-field">
          <span>Style</span>
          <select
            aria-label={`${roleName} style`}
            value={style?.fontStyle ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              onChange({
                ...style,
                fontStyle: value === "normal" || value === "italic" ? value : undefined,
              });
            }}
          >
            <option value="">Default</option>
            <option value="normal">Normal</option>
            <option value="italic">Italic</option>
          </select>
        </label>
      </div>
      <button
        className="text-xs font-medium underline disabled:opacity-50"
        type="button"
        disabled={!style}
        onClick={() => onChange()}
      >
        Reset {roleName.toLowerCase()} to default
      </button>
    </fieldset>
  );
}

export function TypographyInspector({
  block,
  onChange,
  disabled,
}: {
  block: LandingPageComponent;
  onChange: (block: LandingPageComponent) => void;
  disabled: boolean;
}) {
  const typography = block.appearance?.typography;
  const supportedRoles = block.type === "TEXT" || block.type === "FAQ" ? textOnlyRoles : roles;

  function update(next?: LandingTypography) {
    const appearance = { ...block.appearance };
    if (next && Object.keys(next).length) appearance.typography = next;
    else delete appearance.typography;
    onChange({ ...block, appearance: Object.keys(appearance).length ? appearance : undefined });
  }

  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Typography</h3>
        <button
          className="text-xs font-medium underline disabled:opacity-50"
          type="button"
          disabled={!typography}
          onClick={() => update()}
        >
          Reset all to default
        </button>
      </div>
      {supportedRoles.map((role) => (
        <RoleFields
          key={role}
          role={role}
          style={typography?.[role]}
          disabled={disabled}
          onChange={(style) => {
            const next = { ...typography };
            const { fontFamily, fontWeight, fontStyle } = style ?? {};
            if (fontFamily || fontWeight || fontStyle) {
              next[role] = {
                ...(fontFamily && { fontFamily }),
                ...(fontWeight && { fontWeight }),
                ...(fontStyle && { fontStyle }),
              };
            } else delete next[role];
            update(next);
          }}
        />
      ))}
    </section>
  );
}
