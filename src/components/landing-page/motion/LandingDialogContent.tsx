import { type ComponentProps, useCallback, useMemo, useState } from "react";
import { DialogContent } from "@/components/ui/dialog";
import { useLandingMotion, useMotionScope } from "./LandingMotion";

export function LandingDialogContent({ ref, ...props }: ComponentProps<typeof DialogContent>) {
  const { boutique } = useLandingMotion();
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const root = useMemo(() => ({ current: element }), [element]);
  const attach = useCallback(
    (node: HTMLDivElement | null) => {
      setElement(node);
      if (typeof ref === "function") return ref(node);
      if (ref) ref.current = node;
    },
    [ref],
  );
  useMotionScope(root);
  return (
    <DialogContent
      {...props}
      ref={attach}
      data-lp-motion-scope=""
      data-lp-dialog-motion=""
      data-boutique-dialog={boutique || undefined}
    />
  );
}
