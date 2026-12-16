import type { DragEndEvent } from "@dnd-kit/core";
import { arrayMove } from "@dnd-kit/sortable";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import * as v from "valibot";
import { ApiError, api, sessionUserStore } from "@/api/client";
import { hasStorefrontContent } from "@/components/landing-page/blocks/StorefrontBlocks";
import {
  BackgroundInspector,
  BlockInspector,
  ColorField,
  InspectorField,
  InspectorSelect,
  MotionInspector,
} from "@/components/landing-page/editor/Inspector";
import { LandingWorkspaceControls } from "@/components/landing-page/editor/LandingWorkspaceControls";
import { MobileEditorPanel } from "@/components/landing-page/editor/MobileEditorPanel";
import { PreviewFrame } from "@/components/landing-page/editor/PreviewFrame";
import { PublicAccessControl } from "@/components/landing-page/editor/PublicAccessControl";
import { SectionTree } from "@/components/landing-page/editor/SectionTree";
import { SubdomainField } from "@/components/landing-page/editor/SubdomainField";
import { LandingIcon as Icon } from "@/components/landing-page/LandingIcon";
import { LandingStatisticsDialog } from "@/components/landing-page/LandingStatisticsDialog";
import { QueryError } from "@/components/QueryError";
import { StoredImage } from "@/components/StoredImage";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { PageSkeleton } from "@/components/ui/skeleton";
import { useDraftAutosave } from "@/hooks/useDraftAutosave";
import { motionIsStatic } from "@/lib/landing-page/motion-profiles";
import { blockRegistry } from "@/lib/landing-page/registry";
import { landingPageVariantUpdateSchema } from "@/lib/landing-page/schema";
import { reconcileSectionLinks } from "@/lib/landing-page/section-links";
import { landingValidationMessage } from "@/lib/landing-page/validation-message";
import { canAccess } from "@/lib/permissions";
import { getPublicSiteUrl } from "@/lib/public-site";
import {
  createLandingComponent,
  createLandingSection,
  type LandingGoal,
  type LandingPageBuilderData,
  type LandingPageComponent,
  type LandingPageComponentType,
  type LandingPageRecord,
  type LandingPageSection,
  type LandingPageVariant,
  type LandingPageVariantPayload,
  type LandingTemplate,
  normalizeLandingPageVariant,
} from "@/types/landing-page";
import "@/components/landing-page/editor/builder.css";
import { type BuilderCheckoutPolicy, paymentLabels } from "@/types/order-checkout";

type Payload = Omit<LandingPageBuilderData, "variants"> & {
  checkoutPolicy?: BuilderCheckoutPolicy;
  variants: LandingPageVariantPayload[];
  capabilities?: { schemaVersions: number[]; templates: boolean };
};
type DialogState = {
  kind: "new" | "duplicate" | "rename" | "reset" | "delete" | "template" | "settings";
  template?: LandingTemplate;
};
function documentBody(d: LandingPageVariant) {
  return {
    categoryBindingVersion: d.categoryBindingVersion,
    name: d.name,
    schemaVersion: d.schemaVersion,
    template: d.template,
    goal: d.goal,
    theme: d.theme,
    commerce: d.commerce,
    sections: d.sections,
  };
}
function MotionCoverage({ draft, small }: { draft: LandingPageVariant; small: boolean }) {
  const inline =
    draft.commerce.orderingEnabled &&
    draft.goal === "SHOP" &&
    draft.sections.some(
      (section) =>
        section.enabled &&
        section.components.some(
          (component) =>
            component.enabled && component.appearance?.orderPresentation === "INLINE_SUMMARY",
        ),
    );
  const visible = draft.sections
    .filter((section) => section.enabled)
    .flatMap((section) =>
      section.components
        .filter(
          (component) =>
            component.enabled &&
            (draft.schemaVersion !== 2 || hasStorefrontContent(component)) &&
            (!inline || component.id !== draft.commerce.contactBlockId),
        )
        .map(
          (component) =>
            draft.theme.motionLevel === "OFF" ||
            motionIsStatic(section.motion, small) ||
            motionIsStatic(component.motion, small),
        ),
    );
  const disabled = visible.filter(Boolean).length;
  return (
    <p className="lb-help">
      {visible.length - disabled} of {visible.length} visible components configured to animate at
      this width. {disabled} static.
    </p>
  );
}

export function LandingPageBuilderPage() {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [statisticsPage, setStatisticsPage] = useState<LandingPageRecord>();
  const pageId = searchParams.get("page") ?? "";
  const builderKey = ["landing-page-builder", pageId || "legacy"];
  const revisions = useRef(new Map<string, number>());
  const publishKey = useRef(crypto.randomUUID());
  const [settingsSlug, setSettingsSlug] = useState("");
  const [settingsAddressReady, setSettingsAddressReady] = useState(false);
  const [draft, setDraft] = useState<LandingPageVariant>();
  const latest = useRef(draft);
  latest.current = draft;
  const [sectionId, setSectionId] = useState<string>();
  const [blockId, setBlockId] = useState<string>();
  const [sectionTab, setSectionTab] = useState("Content");
  const [leftTab, setLeftTab] = useState<"Sections" | "Add" | "Templates">("Sections");
  const [inspector, setInspector] = useState<"Selection" | "Theme" | "Commerce">("Selection");
  const [mobile, setMobile] = useState(
    () => window.matchMedia?.("(max-width:767px)").matches ?? false,
  );
  const [mobilePanel, setMobilePanel] = useState("");
  const [mobileWidth, setMobileWidth] = useState(() => Math.max(280, window.innerWidth - 24));
  const [previewFit, setPreviewFit] = useState(true);
  const [width, setWidth] = useState(1440);
  useEffect(() => {
    const media = window.matchMedia?.("(max-width:767px)");
    if (!media) return;
    const resize = () => {
      setMobile(media.matches);
      setMobileWidth(Math.max(280, window.innerWidth - 24));
    };
    const breakpoint = () => {
      resize();
      setLeftOpen(false);
      setRightOpen(false);
      setMobilePanel("");
    };
    media.addEventListener("change", breakpoint);
    window.addEventListener("resize", resize);
    return () => {
      media.removeEventListener("change", breakpoint);
      window.removeEventListener("resize", resize);
    };
  }, []);
  const [preview, setPreview] = useState(false);
  const [motionOff, setMotionOff] = useState(false);
  const [motionReplay, setMotionReplay] = useState(0);
  const [leftOpen, setLeftOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(false);
  const mobileOverlayOpen = mobile && (leftOpen || rightOpen || Boolean(mobilePanel));
  useEffect(() => {
    if (!mobileOverlayOpen) return;
    const marker = crypto.randomUUID();
    window.history.pushState({ ...window.history.state, landingMobilePanel: marker }, "");
    const back = () => {
      const dialogs = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')];
      const menu = dialogs.at(-1)?.querySelector<HTMLDetailsElement>("details[open]");
      if (menu || dialogs.length > 1) {
        if (menu) menu.open = false;
        else
          dialogs.at(-1)?.querySelector<HTMLButtonElement>('[aria-label="Close dialog"]')?.click();
        window.history.pushState({ ...window.history.state, landingMobilePanel: marker }, "");
        return;
      }
      setLeftOpen(false);
      setRightOpen(false);
      setMobilePanel("");
    };
    window.addEventListener("popstate", back);
    return () => {
      window.removeEventListener("popstate", back);
      if (window.history.state?.landingMobilePanel === marker) window.history.back();
    };
  }, [mobileOverlayOpen]);
  useEffect(() => {
    const closePanel = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector('[role="dialog"]')) return;
      if (matchMedia("(max-width:1279px)").matches && (leftOpen || rightOpen)) {
        setLeftOpen(false);
        setRightOpen(false);
        document
          .querySelector<HTMLButtonElement>(
            `[aria-controls="${rightOpen ? "landing-inspector" : "landing-sections"}"]`,
          )
          ?.focus();
      }
    };
    window.addEventListener("keydown", closePanel);
    return () => window.removeEventListener("keydown", closePanel);
  }, [leftOpen, rightOpen]);
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<DialogState>();
  const [name, setName] = useState("");
  const [goal, setGoal] = useState<LandingGoal>("SHOP");
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const [mutationError, setMutationError] = useState("");
  const undo = useRef<LandingPageVariant[]>([]);
  const redo = useRef<LandingPageVariant[]>([]);
  const canEdit = canAccess(sessionUserStore.get(), "landing-page", "edit");
  const canCreate = canAccess(sessionUserStore.get(), "landing-page", "create");
  const canDelete = canAccess(sessionUserStore.get(), "landing-page", "delete");
  const pageList = useQuery({
    queryKey: ["landing-pages"],
    queryFn: () => api<{ items: LandingPageRecord[] }>("/landing-page/pages"),
    refetchInterval: 30_000,
  });
  const builder = useQuery({
    queryKey: builderKey,
    enabled: Boolean(pageId),
    refetchInterval: 30_000,
    queryFn: async () => {
      const data = await api<Payload>(pageId ? `/landing-page/pages/${pageId}` : "/landing-page");
      return { ...data, variants: data.variants.map(normalizeLandingPageVariant) };
    },
  });
  useEffect(() => {
    const records = [
      ...(pageList.data?.items ?? []),
      ...(builder.data?.page ? [builder.data.page] : []),
    ];
    const delays = records
      .filter((record) => record.nextTransitionAt)
      .map(
        (record) =>
          Date.parse(record.nextTransitionAt!) -
          Date.parse(record.serverTime ?? new Date().toISOString()),
      );
    if (!delays.length) return;
    const timer = setTimeout(
      () => {
        void queryClient.invalidateQueries({ queryKey: ["landing-pages"] });
        void queryClient.invalidateQueries({ queryKey: ["landing-page-builder"] });
      },
      Math.min(2147483647, Math.max(50, Math.min(...delays) + 100)),
    );
    return () => clearTimeout(timer);
  }, [pageList.data, builder.data?.page, queryClient]);
  const pagePath = `/landing-page/pages/${builder.data?.page?._id ?? pageId}`;
  const templates = useQuery({
    queryKey: ["landing-page-templates"],
    queryFn: () =>
      api<{ templates: LandingTemplate[]; schemaVersion: number }>("/landing-page/templates"),
  });
  const autosave = useDraftAutosave(async (doc: LandingPageVariant) => {
    const parsed = v.safeParse(landingPageVariantUpdateSchema, documentBody(doc));
    if (!parsed.success) throw new Error(landingValidationMessage(parsed.issues[0]));
    const saved = normalizeLandingPageVariant(
      await api<LandingPageVariantPayload>(
        `/landing-page/pages/${doc.landingPageId ?? builder.data?.page?._id}/variants/${doc._id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            ...parsed.output,
            expectedRevision: revisions.current.get(doc._id) ?? doc.revision ?? 1,
          }),
        },
      ).catch((error: unknown) => {
        if (error instanceof ApiError) {
          const details = error.details as
            | { issues?: Parameters<typeof landingValidationMessage>[0][] }
            | undefined;
          if (details?.issues?.[0]) throw new Error(landingValidationMessage(details.issues[0]));
        }
        throw error;
      }),
    );
    revisions.current.set(saved._id, saved.revision ?? 1);
    if (latest.current?._id === saved._id) {
      latest.current = { ...latest.current, revision: saved.revision };
      setDraft((current) =>
        current?._id === saved._id ? { ...current, revision: saved.revision } : current,
      );
    }
    queryClient.setQueryData<LandingPageBuilderData>(builderKey, (current) =>
      current
        ? { ...current, variants: current.variants.map((x) => (x._id === saved._id ? saved : x)) }
        : current,
    );
  });
  const selectDraft = useCallback((doc: LandingPageVariant) => {
    revisions.current.set(doc._id, doc.revision ?? 1);
    latest.current = structuredClone(doc);
    setDraft(structuredClone(doc));
    setSectionId(doc.sections[0]?.id);
    setBlockId(undefined);
    undo.current = [];
    redo.current = [];
  }, []);
  useEffect(() => {
    if (draft || !builder.data?.variants.length) return;
    const { page, variants } = builder.data;
    const publishedVariant = page?.isPublished
      ? variants.find((variant) => variant._id === page.publishedVariantId)
      : undefined;
    const initialVariant = publishedVariant ?? variants[0];
    if (initialVariant) selectDraft(initialVariant);
  }, [builder.data, draft, selectDraft]);
  function commit(next: LandingPageVariant) {
    if (locked.current || !canEdit) return;
    if (
      next.sections.some((s) =>
        s.components.some((c) => "categoryBinding" in c.content && c.content.categoryBinding),
      )
    )
      next = { ...next, categoryBindingVersion: 1 };
    if (next.schemaVersion === 2) {
      const visible = next.sections
        .filter((s) => s.enabled)
        .flatMap((s) => s.components.filter((c) => c.enabled));
      if (
        visible.filter((c) => c.type === "HEADER").length > 1 ||
        visible.filter((c) => c.type === "FOOTER").length > 1 ||
        (visible.some((c) => c.type === "HEADER") && visible[0]?.type !== "HEADER") ||
        (visible.some((c) => c.type === "FOOTER") && visible.at(-1)?.type !== "FOOTER")
      )
        return toast.error(
          "Keep one header first and one footer last. Move the other sections between them.",
        );
      if (visible.filter((c) => c.appearance?.orderPresentation === "INLINE_SUMMARY").length > 1)
        return toast.error(
          "Use one inline order summary. Change the other catalog to the default ordering layout.",
        );
      if (
        next.commerce.contactBlockId &&
        !visible.some((c) => c.type === "CONTACT" && c.id === next.commerce.contactBlockId)
      )
        next = { ...next, commerce: { ...next.commerce, contactBlockId: undefined } };
    }
    const current = latest.current;
    if (current) next = reconcileSectionLinks(current, next);
    if (current && JSON.stringify(current) === JSON.stringify(next)) return;
    if (current) undo.current = [...undo.current, structuredClone(current)].slice(-100);
    redo.current = [];
    latest.current = next;
    setDraft(next);
    autosave.schedule(next);
  }
  function history(direction: "undo" | "redo") {
    if (locked.current || !latest.current || !canEdit) return;
    const source = direction === "undo" ? undo : redo;
    const destination = direction === "undo" ? redo : undo;
    const next = source.current.pop();
    if (!next) return;
    destination.current.push(structuredClone(latest.current));
    latest.current = next;
    setDraft(next);
    autosave.schedule(next);
  }
  const historyHandler = useRef(history);
  historyHandler.current = history;
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.isComposing || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z")
        return;
      const target = event.target as HTMLElement;
      if (target.closest("input,textarea,select,[contenteditable=true]")) return;
      event.preventDefault();
      historyHandler.current(event.shiftKey ? "redo" : "undo");
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  async function mutate(task: () => Promise<void>, discard = false) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setMutationError("");
    try {
      if (discard) await autosave.discard();
      else if (!(await autosave.flush()))
        throw new Error("Fix the draft save error before continuing");
      await task();
    } catch (error) {
      const message = error instanceof Error ? error.message : "This action failed";
      setMutationError(message);
      toast.error(message);
      if (error instanceof ApiError && error.code === "TESTIMONIAL_INCOMPLETE") {
        const target = error.details as { sectionId: string; blockId: string };
        select(target.sectionId, target.blockId);
        setMobilePanel("");
      }
      if (discard && latest.current) autosave.schedule(latest.current);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["landing-page-builder"] });
    await queryClient.invalidateQueries({ queryKey: ["landing-pages"] });
  }
  function switchPage(id: string) {
    latest.current = undefined;
    setDraft(undefined);
    setDialog(undefined);
    undo.current = [];
    redo.current = [];
    setSearchParams(id ? { page: id } : {});
  }
  function linkedTemplate(id: string, revision: number) {
    if (!latest.current) return;
    latest.current = {
      ...latest.current,
      sourceSavedTemplateId: id,
      sourceSavedTemplateRevision: revision,
    };
    setDraft({ ...latest.current });
  }
  function updateBlock(next: LandingPageComponent) {
    if (!draft) return;
    commit({
      ...draft,
      sections: draft.sections.map((s) => ({
        ...s,
        components: s.components.map((c) => (c.id === next.id ? next : c)),
      })),
    });
  }
  function updateSection(next: LandingPageSection) {
    if (draft)
      commit({ ...draft, sections: draft.sections.map((s) => (s.id === next.id ? next : s)) });
  }
  function select(section: string, block?: string) {
    setSectionTab("Content");
    setSectionId(section);
    setBlockId(block);
    setInspector("Selection");
    setRightOpen(true);
    setLeftOpen(false);
    setMobilePanel("");
  }
  function focusTree() {
    requestAnimationFrame(() =>
      document.querySelector<HTMLButtonElement>(".lb-tree-selected .lb-tree-label")?.focus(),
    );
  }
  const count = draft?.sections.reduce((n, s) => n + s.components.length, 0) ?? 0;
  function sectionAction(
    id: string,
    action: "toggle" | "duplicate" | "delete" | "move",
    direction = 0,
  ) {
    if (!draft) return;
    const index = draft.sections.findIndex((s) => s.id === id);
    const s = draft.sections[index];
    if (!s) return;
    let sections = draft.sections;
    setSectionId(id);
    setBlockId(undefined);
    if (action === "toggle")
      sections = sections.map((x) => (x.id === id ? { ...x, enabled: !x.enabled } : x));
    if (action === "move")
      sections = arrayMove(
        sections,
        index,
        Math.max(0, Math.min(sections.length - 1, index + direction)),
      );
    if (action === "duplicate") {
      if (sections.length >= 20 || count + s.components.length > 30)
        return toast.error("This copy would exceed the document limits");
      if (s.components.some((c) => c.type === "HEADER" || c.type === "FOOTER"))
        return toast.error("Keep one header and one footer");
      const copy = {
        ...structuredClone(s),
        id: crypto.randomUUID(),
        anchor: undefined,
        name: `${s.name} copy`.slice(0, 80),
        components: s.components.map((c) => ({
          ...structuredClone(c),
          id: crypto.randomUUID(),
          appearance: c.appearance
            ? {
                ...c.appearance,
                orderPresentation:
                  c.appearance.orderPresentation === "INLINE_SUMMARY"
                    ? ("DEFAULT" as const)
                    : c.appearance.orderPresentation,
              }
            : undefined,
        })),
      };
      sections = [...sections.slice(0, index + 1), copy, ...sections.slice(index + 1)];
      setSectionId(copy.id);
      setBlockId(undefined);
    }
    if (action === "delete") {
      if (count - s.components.length < 1)
        return toast.error("Keep at least one block in the page");
      if (sections.length === 1) return toast.error("Keep at least one section");
      sections = sections.filter((x) => x.id !== id);
      setSectionId(sections[Math.min(index, sections.length - 1)]?.id);
      setBlockId(undefined);
    }
    commit({ ...draft, sections });
    focusTree();
  }
  function blockAction(
    sid: string,
    id: string,
    action: "toggle" | "duplicate" | "delete" | "move",
    direction = 0,
  ) {
    if (!draft) return;
    const section = draft.sections.find((s) => s.id === sid);
    const index = section?.components.findIndex((c) => c.id === id) ?? -1;
    const block = section?.components[index];
    if (!section || !block) return;
    let components = section.components;
    setSectionId(sid);
    setBlockId(id);
    if (action === "toggle")
      components = components.map((c) => (c.id === id ? { ...c, enabled: !c.enabled } : c));
    if (action === "move")
      components = arrayMove(
        components,
        index,
        Math.max(0, Math.min(components.length - 1, index + direction)),
      );
    if (action === "duplicate") {
      if (count >= 30) return toast.error("Use no more than 30 blocks");
      if (block.type === "HEADER" || block.type === "FOOTER")
        return toast.error("Keep one header and one footer");
      const copy = {
        ...structuredClone(block),
        id: crypto.randomUUID(),
        appearance: block.appearance
          ? {
              ...block.appearance,
              orderPresentation:
                block.appearance.orderPresentation === "INLINE_SUMMARY"
                  ? ("DEFAULT" as const)
                  : block.appearance.orderPresentation,
            }
          : undefined,
      };
      components = [...components.slice(0, index + 1), copy, ...components.slice(index + 1)];
      setBlockId(copy.id);
    }
    if (action === "delete") {
      if (count <= 1) return toast.error("Keep at least one block in the page");
      components = components.filter((c) => c.id !== id);
      setBlockId(components[Math.min(index, components.length - 1)]?.id);
    }
    updateSection({ ...section, components });
    focusTree();
  }
  function drag(event: DragEndEvent) {
    if (!draft || !event.over) return;
    const active = String(event.active.id),
      over = String(event.over.id);
    if (active === over) return;
    if (active.startsWith("section:") && over.startsWith("section:")) {
      const from = draft.sections.findIndex((s) => s.id === active.slice(8)),
        to = draft.sections.findIndex((s) => s.id === over.slice(8));
      if (from >= 0 && to >= 0) commit({ ...draft, sections: arrayMove(draft.sections, from, to) });
      return;
    }
    const from = draft.sections.find((s) => s.components.some((c) => c.id === active));
    const to = draft.sections.find(
      (s) => s.components.some((c) => c.id === over) || `section:${s.id}` === over,
    );
    const block = from?.components.find((c) => c.id === active);
    if (!from || !to || !block) return;
    if (from.id === to.id) {
      const a = from.components.findIndex((c) => c.id === active),
        b = from.components.findIndex((c) => c.id === over);
      if (b >= 0) updateSection({ ...from, components: arrayMove(from.components, a, b) });
    } else
      commit({
        ...draft,
        sections: draft.sections.map((s) =>
          s.id === from.id
            ? { ...s, components: s.components.filter((c) => c.id !== active) }
            : s.id === to.id
              ? { ...s, components: [...s.components, block] }
              : s,
        ),
      });
  }
  function add(type: LandingPageComponentType) {
    if (!draft || count >= 30) return;
    const block = createLandingComponent(type);
    const v2 = draft.schemaVersion === 2;
    if (
      v2 &&
      draft.sections.some((s) => s.components.some((c) => c.type === type)) &&
      (type === "HEADER" || type === "FOOTER")
    )
      return toast.error(`Keep one ${type.toLowerCase()}`);
    let target = draft.sections.find((s) => s.id === sectionId) ?? draft.sections[0];
    if (!target) return;
    if (type === "HEADER") target = draft.sections[0]!;
    if (type === "FOOTER") target = draft.sections.at(-1)!;
    const section = {
      ...target,
      components:
        type === "HEADER"
          ? [block, ...target.components]
          : [
              ...target.components.filter((c) => c.type !== "FOOTER"),
              block,
              ...target.components.filter((c) => c.type === "FOOTER"),
            ],
    };
    updateSection(section);
    setBlockId(block.id);
    setSectionId(section.id);
    setInspector("Selection");
    setRightOpen(true);
    setLeftOpen(false);
    setMobilePanel("");
  }
  function openDialog(kind: DialogState["kind"], template?: LandingTemplate) {
    if (kind === "settings") {
      setSettingsSlug(builder.data?.page?.slug ?? "");
      setSettingsAddressReady(false);
    }
    template ??=
      kind === "new"
        ? (templates.data?.templates.find((t) => t.id === draft?.template?.id) ??
          templates.data?.templates[0])
        : undefined;
    setMutationError("");
    setName(
      kind === "rename"
        ? (draft?.name ?? "")
        : kind === "duplicate"
          ? `${draft?.name ?? "Page"} copy`.slice(0, 80)
          : (template?.name ?? "New variant"),
    );
    setGoal(template?.goal ?? draft?.goal ?? "SHOP");
    setDialog({ kind, template });
  }
  async function submitDialog(event: React.FormEvent) {
    event.preventDefault();
    if (!dialog) return;
    const action = dialog;
    await mutate(
      async () => {
        if (action.kind === "settings") {
          const data = new FormData(event.target as HTMLFormElement);
          await api(`${pagePath}/settings`, {
            method: "PATCH",
            body: JSON.stringify({
              ...Object.fromEntries(data),
              expectedPageRevision: builder.data?.page?.revision ?? 1,
            }),
          });
        } else if (action.kind === "rename") {
          if (!draft) return;
          const next = { ...(latest.current ?? draft), name: name.trim() };
          const saved = normalizeLandingPageVariant(
            await api<LandingPageVariantPayload>(`${pagePath}/variants/${draft._id}`, {
              method: "PATCH",
              body: JSON.stringify({
                ...documentBody(next),
                expectedRevision: revisions.current.get(draft._id) ?? draft.revision ?? 1,
              }),
            }),
          );
          selectDraft(saved);
        } else if (action.kind === "reset") {
          if (!draft) return;
          const saved = normalizeLandingPageVariant(
            await api<LandingPageVariantPayload>(`${pagePath}/variants/${draft._id}/reset`, {
              method: "PATCH",
              body: JSON.stringify({
                expectedRevision: revisions.current.get(draft._id) ?? draft.revision ?? 1,
              }),
            }),
          );
          selectDraft(saved);
          toast.success("Variant reset");
        } else if (action.kind === "delete") {
          if (!draft) return;
          await api(`${pagePath}/variants/${draft._id}`, { method: "DELETE" });
          const next = builder.data?.variants.find((d) => d._id !== draft._id);
          if (next) selectDraft(next);
        } else {
          const created = normalizeLandingPageVariant(
            await api<LandingPageVariantPayload>(`${pagePath}/variants`, {
              method: "POST",
              body: JSON.stringify({
                name: name.trim(),
                ...(action.kind === "duplicate"
                  ? { duplicateFromId: draft?._id }
                  : action.template
                    ? {
                        templateId: action.template.id,
                        templateRevision: action.template.revision,
                        goal,
                      }
                    : {}),
              }),
            }),
          );
          selectDraft(created);
          toast.success("New draft variant created");
        }
        setDialog(undefined);
        await refresh();
      },
      action.kind === "reset" || action.kind === "delete",
    );
  }
  if (!pageId)
    return (
      <div className="space-y-6 p-4 sm:p-8">
        <div>
          <Link to="/" className="text-sm">
            ← Back to workspace
          </Link>
          <h1 className="mt-4 font-display text-3xl font-semibold">Landing Management</h1>
          <p className="mt-2 text-sm text-stone-500">
            Manage independent storefronts and publish each page at its own address.
          </p>
        </div>
        <LandingWorkspaceControls
          busy={busy}
          canCreate={canCreate}
          canEdit={canEdit}
          canDelete={canDelete}
          run={mutate}
          onSwitchPage={switchPage}
          latestDraft={() => latest.current}
          onSelectDraft={selectDraft}
          onTemplateLinked={linkedTemplate}
          refresh={refresh}
        />
        {pageList.isLoading ? (
          <PageSkeleton cards={3} />
        ) : pageList.error ? (
          <QueryError message={pageList.error.message} retry={() => pageList.refetch()} />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {pageList.data?.items.map((item) => (
              <article
                key={item._id}
                className="space-y-3 rounded-2xl border border-pink-100 bg-white p-5"
              >
                <h2 className="font-display text-xl font-semibold">
                  {item.name ?? item.siteTitle}
                </h2>
                <p className="text-sm font-medium">
                  {item.isPublished ? "Published" : "Unpublished"} · {item.accessStatus ?? ""}
                </p>
                <p className="break-all text-sm text-stone-500">{getPublicSiteUrl(item.slug)}</p>
                {item.publishedAt && (
                  <p className="text-xs text-stone-500">
                    Last published {new Date(item.publishedAt).toLocaleString()}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => switchPage(item._id)}>Open editor</Button>
                  <Button variant="outline" onClick={() => setStatisticsPage(item)}>
                    View Statistics
                  </Button>
                  {item.isPublished && (
                    <Button asChild variant="outline">
                      <a
                        aria-disabled={item.isAccessible === false}
                        onClick={(event) => {
                          if (item.isAccessible === false) event.preventDefault();
                        }}
                        href={getPublicSiteUrl(item.slug)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        View live
                      </a>
                    </Button>
                  )}
                  <PublicAccessControl page={item} canEdit={canEdit} refresh={refresh} />
                </div>
              </article>
            ))}
          </div>
        )}
        {statisticsPage && (
          <LandingStatisticsDialog
            key={statisticsPage._id}
            page={statisticsPage}
            onClose={() => setStatisticsPage(undefined)}
          />
        )}
        {!pageList.isLoading && pageList.data?.items.length === 0 && (
          <p className="rounded-2xl border border-dashed border-pink-200 p-8 text-center">
            Create your first landing page to choose a template and start building.
          </p>
        )}
      </div>
    );
  if (builder.isLoading) return <PageSkeleton cards={5} />;
  if (builder.isError)
    return <QueryError message={builder.error.message} retry={() => builder.refetch()} />;
  if (!builder.data?.page)
    return (
      <div className="lb-start">
        <Link to="/">← Back to workspace</Link>
        <Icon icon="solar:palette-round-linear" />
        <h1>Your next storefront starts here.</h1>
        <p>Create a workspace, choose a template and make it your own.</p>
        <LandingWorkspaceControls
          busy={busy}
          canCreate={canCreate}
          canEdit={canEdit}
          canDelete={canDelete}
          run={mutate}
          onSwitchPage={switchPage}
          latestDraft={() => latest.current}
          onSelectDraft={selectDraft}
          onTemplateLinked={linkedTemplate}
          refresh={refresh}
        />
      </div>
    );
  if (!draft) return <PageSkeleton />;
  const page = builder.data.page;
  const section = draft.sections.find((s) => s.id === sectionId);
  const block = section?.components.find((c) => c.id === blockId);
  const v2 = draft.schemaVersion === 2;
  const publishedChanges =
    page.isPublished &&
    (page.publishedVariantId !== draft._id ||
      autosave.status !== "saved" ||
      (page.publishedSourceVariantRevision !== undefined &&
        page.publishedSourceVariantRevision !== (draft.revision ?? 1)) ||
      Date.parse(builder.data.variants.find((d) => d._id === draft._id)?.updatedAt ?? "") >
        Date.parse(page.publishedAt ?? ""));
  const filteredTemplates = (templates.data?.templates ?? []).filter((t) =>
    `${t.name} ${t.description} ${t.category}`.toLowerCase().includes(search.toLowerCase()),
  );
  const publishAction = (
    <Button
      className="lb-publish"
      permission={{ path: "/landing-page/variants/id/publish", method: "POST" }}
      disabled={busy}
      onClick={() =>
        void mutate(async () => {
          const current = latest.current ?? draft;
          await api(`${pagePath}/publish`, {
            method: "POST",
            headers: { "Idempotency-Key": publishKey.current },
            body: JSON.stringify({
              variantId: current._id,
              expectedVariantRevision: revisions.current.get(current._id) ?? current.revision ?? 1,
              expectedPageRevision: page.revision ?? 1,
            }),
          });
          publishKey.current = crypto.randomUUID();
          await refresh();
          toast.success("Published version saved. Manage Public access to activate its link.");
        })
      }
    >
      {busy ? "Working…" : "Publish"}
    </Button>
  );
  return (
    <div className={`lb-workspace ${preview ? "lb-preview-mode" : ""}`}>
      <MobileEditorPanel
        saveStatus={autosave.status}
        saveError={autosave.error}
        onRetry={() => void autosave.flush()}
        mobile={mobile}
        open={mobilePanel === "Templates" || mobilePanel === "Page management"}
        title={mobilePanel || "Page management"}
        close={() => setMobilePanel("")}
      >
        {mobile && mobilePanel === "Templates" && (
          <button
            type="button"
            className="lb-add-button"
            onClick={() => {
              setLeftTab("Templates");
              setLeftOpen(true);
              setRightOpen(false);
              setMobilePanel("");
            }}
          >
            Browse design templates
          </button>
        )}
        <LandingWorkspaceControls
          actions={mobile ? (mobilePanel === "Templates" ? "templates" : "pages") : undefined}
          page={page}
          draft={draft}
          busy={busy}
          canCreate={canCreate}
          canEdit={canEdit}
          canDelete={canDelete}
          run={mutate}
          onSwitchPage={switchPage}
          latestDraft={() => latest.current}
          onSelectDraft={selectDraft}
          onTemplateLinked={linkedTemplate}
          refresh={refresh}
        />
      </MobileEditorPanel>
      {mobile && (
        <>
          <header className="lb-phone-header">
            <button
              type="button"
              aria-label="Back to landing pages"
              disabled={busy}
              onClick={() => void mutate(async () => switchPage(""))}
            >
              ←
            </button>
            <strong>{page.name ?? page.siteTitle}</strong>
            <button
              type="button"
              onClick={() => {
                setPreview(!preview);
                setLeftOpen(false);
                setRightOpen(false);
              }}
            >
              {preview ? "Back to editing" : "Preview"}
            </button>
            <button
              type="button"
              onClick={() => setMobilePanel(preview ? "Preview options" : "More")}
            >
              {preview ? "Preview options" : "More"}
            </button>
          </header>
          <p className="lb-phone-save" role="status">
            {autosave.status === "saved"
              ? "Saved"
              : autosave.status === "saving"
                ? "Saving…"
                : autosave.status === "error"
                  ? "Not saved"
                  : "Changes pending"}
            {autosave.status === "error" && (
              <button type="button" onClick={() => void autosave.flush()}>
                Retry
              </button>
            )}
          </p>
          <MobileEditorPanel
            saveStatus={autosave.status}
            saveError={autosave.error}
            onRetry={() => void autosave.flush()}
            mobile
            open={mobilePanel === "More"}
            title="More"
            close={() => setMobilePanel("")}
          >
            <div className="lb-phone-menu">
              {[
                "Publishing",
                "Page settings",
                "Variants",
                "Templates",
                "Theme",
                "Commerce",
                "History",
                "Page management",
              ].map((label) => (
                <button
                  type="button"
                  key={label}
                  onClick={() => {
                    if (label === "Page settings") {
                      setMobilePanel("");
                      openDialog("settings");
                    } else if (label === "Templates" || label === "Page management")
                      setMobilePanel(label);
                    else if (label === "Theme" || label === "Commerce") {
                      setInspector(label);
                      setRightOpen(true);
                      setLeftOpen(false);
                      setMobilePanel("");
                    } else setMobilePanel(label);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </MobileEditorPanel>
          <MobileEditorPanel
            saveStatus={autosave.status}
            saveError={autosave.error}
            onRetry={() => void autosave.flush()}
            mobile
            open={mobilePanel === "Publishing"}
            title="Publishing"
            close={() => setMobilePanel("")}
          >
            <p>
              {page.isPublished ? "Published" : "Unpublished"} · {page.accessStatus}
            </p>
            {publishAction}
            <div className="lb-phone-publishing">
              <a
                href={getPublicSiteUrl(page.slug)}
                target="_blank"
                rel="noreferrer"
                aria-disabled={!page.isAccessible}
                onClick={(event) => {
                  if (!page.isAccessible) event.preventDefault();
                }}
              >
                View live ↗
              </a>
              <PublicAccessControl page={page} canEdit={canEdit} refresh={refresh} />
            </div>
            {page.isPublished && (
              <button
                type="button"
                disabled={busy || !canEdit}
                onClick={() =>
                  void mutate(async () => {
                    await api(pagePath + "/unpublish", {
                      method: "POST",
                      body: JSON.stringify({ expectedPageRevision: page.revision ?? 1 }),
                    });
                    await refresh();
                  })
                }
              >
                Unpublish
              </button>
            )}
          </MobileEditorPanel>
          <MobileEditorPanel
            saveStatus={autosave.status}
            saveError={autosave.error}
            onRetry={() => void autosave.flush()}
            mobile
            open={mobilePanel === "History"}
            title="History"
            close={() => setMobilePanel("")}
          >
            <button
              type="button"
              disabled={busy || !canEdit || !undo.current.length}
              onClick={() => history("undo")}
            >
              Undo
            </button>
            <button
              type="button"
              disabled={busy || !canEdit || !redo.current.length}
              onClick={() => history("redo")}
            >
              Redo
            </button>
          </MobileEditorPanel>
          <MobileEditorPanel
            saveStatus={autosave.status}
            saveError={autosave.error}
            onRetry={() => void autosave.flush()}
            mobile
            open={mobilePanel === "Preview options"}
            title="Preview options"
            close={() => setMobilePanel("")}
          >
            <label>
              Preview width
              <select
                value={previewFit ? "fit" : width}
                onChange={(event) => {
                  setPreviewFit(event.target.value === "fit");
                  if (event.target.value !== "fit") setWidth(Number(event.target.value));
                }}
              >
                <option value="fit">Mobile fit</option>
                <option value={768}>Tablet</option>
                <option value={1440}>Desktop</option>
                <option value={width}>Custom ({width}px)</option>
              </select>
            </label>
            <label>
              Custom width
              <input
                type="number"
                min={320}
                max={1920}
                value={width}
                onChange={(event) => {
                  setPreviewFit(false);
                  setWidth(Math.max(320, Math.min(1920, Number(event.target.value))));
                }}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={motionOff}
                onChange={(event) => setMotionOff(event.target.checked)}
              />
              Motion off
            </label>
            <button
              type="button"
              disabled={motionOff}
              onClick={() => setMotionReplay((value) => value + 1)}
            >
              Replay motion
            </button>
          </MobileEditorPanel>
        </>
      )}
      <header className="lb-command">
        <button
          type="button"
          className="lb-back"
          aria-label="Back to landing pages"
          title="Back to Landing Management"
          disabled={busy}
          onClick={() => void mutate(async () => switchPage(""))}
        >
          ←
        </button>
        <div className="lb-command-identity">
          <select
            aria-label="Variant"
            value={draft._id}
            disabled={busy}
            onChange={(e) => {
              const id = e.currentTarget.value;
              void mutate(async () => {
                const next = queryClient
                  .getQueryData<LandingPageBuilderData>(builderKey)
                  ?.variants.find((d) => d._id === id);
                if (next) selectDraft(next);
              });
            }}
          >
            {builder.data.variants.map((d) => (
              <option key={d._id} value={d._id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
        <p className={`lb-save-status lb-save-${autosave.status}`} role="status" aria-live="polite">
          {autosave.status === "saved"
            ? "Draft saved"
            : autosave.status === "error"
              ? "Not saved"
              : autosave.status === "saving"
                ? "Saving…"
                : "Changes pending"}
          {autosave.status === "error" && (
            <button type="button" onClick={() => void autosave.flush()}>
              Retry
            </button>
          )}
        </p>
        <div className="lb-command-actions">
          <fieldset className="lb-history" aria-label="Edit history">
            <button
              type="button"
              aria-label="Undo"
              disabled={busy || !canEdit || !undo.current.length}
              onClick={() => history("undo")}
            >
              ↶
            </button>
            <button
              type="button"
              aria-label="Redo"
              disabled={busy || !canEdit || !redo.current.length}
              onClick={() => history("redo")}
            >
              ↷
            </button>
          </fieldset>
          <fieldset className="lb-devices" aria-label="Preview device">
            {[
              [1440, "Desktop", "solar:monitor-linear"],
              [768, "Tablet", "solar:tablet-linear"],
              [390, "Mobile", "solar:smartphone-linear"],
            ].map(([w, label, icon]) => (
              <button
                type="button"
                key={w}
                aria-label={String(label)}
                aria-pressed={width === w}
                onClick={() => setWidth(Number(w))}
              >
                <Icon icon={String(icon)} />
              </button>
            ))}
          </fieldset>
          <button
            type="button"
            className="lb-preview-toggle"
            aria-pressed={preview}
            onClick={() => {
              setPreview(!preview);
              setLeftOpen(false);
              setRightOpen(false);
            }}
          >
            {preview ? "Back to editing" : "Preview"}
          </button>
          {publishAction}
        </div>
      </header>
      <div className="lb-subcommand">
        <div className="lb-publication-status">
          <strong className="lb-status-badge" data-published={page.isPublished}>
            {page.isPublished ? "Published" : "Unpublished"}
          </strong>
          {publishedChanges && <span>Draft differs from live</span>}
          {page.isPublished && (
            <a
              href={getPublicSiteUrl(page.slug)}
              target="_blank"
              rel="noreferrer"
              aria-disabled={page.isAccessible === false}
              onClick={(event) => {
                if (page.isAccessible === false) event.preventDefault();
              }}
            >
              View live ↗
            </a>
          )}
        </div>
        <MobileEditorPanel
          saveStatus={autosave.status}
          saveError={autosave.error}
          onRetry={() => void autosave.flush()}
          mobile={mobile}
          open={mobilePanel === "Variants"}
          title="Variants"
          close={() => setMobilePanel("")}
        >
          {mobile && (
            <InspectorField label="Variant">
              <select
                value={draft._id}
                onChange={(event) => {
                  const next = builder.data.variants.find(
                    (item) => item._id === event.target.value,
                  );
                  if (next) void mutate(async () => selectDraft(next));
                }}
              >
                {builder.data.variants.map((item) => (
                  <option key={item._id} value={item._id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </InspectorField>
          )}
          <fieldset className="lb-variant-actions" aria-label="Variant actions">
            <button type="button" disabled={!canCreate || busy} onClick={() => openDialog("new")}>
              New
            </button>
            <button
              type="button"
              disabled={!canCreate || busy}
              onClick={() => openDialog("duplicate")}
            >
              Duplicate
            </button>
            <button type="button" disabled={!canEdit || busy} onClick={() => openDialog("rename")}>
              Rename
            </button>
            <button type="button" disabled={!canEdit || busy} onClick={() => openDialog("reset")}>
              Reset
            </button>
            <button
              type="button"
              className="lb-danger-outline"
              disabled={
                !canDelete ||
                busy ||
                builder.data.variants.length <= 1 ||
                page.publishedVariantId === draft._id
              }
              onClick={() => openDialog("delete")}
            >
              Delete
            </button>
            <button
              type="button"
              disabled={!canEdit || busy}
              onClick={() => openDialog("settings")}
            >
              Site settings
            </button>
            {page.isPublished && (
              <button
                type="button"
                disabled={!canEdit || busy}
                onClick={() =>
                  void mutate(async () => {
                    await api(`${pagePath}/unpublish`, {
                      method: "POST",
                      body: JSON.stringify({ expectedPageRevision: page.revision ?? 1 }),
                    });
                    await refresh();
                  })
                }
              >
                Unpublish
              </button>
            )}
          </fieldset>
        </MobileEditorPanel>
        {!mobile && <PublicAccessControl page={page} canEdit={canEdit} refresh={refresh} />}
      </div>
      {(autosave.error || mutationError) && (
        <div role="alert" className="lb-error">
          {autosave.error || mutationError}
        </div>
      )}
      <div className="lb-mobile-toolbar">
        <button
          type="button"
          aria-controls="landing-sections"
          aria-expanded={leftOpen}
          onClick={() => {
            setLeftOpen(!leftOpen);
            setRightOpen(false);
          }}
        >
          Sections & templates
        </button>
        <button
          type="button"
          aria-controls="landing-inspector"
          aria-expanded={rightOpen}
          onClick={() => {
            setRightOpen(!rightOpen);
            setLeftOpen(false);
          }}
        >
          Inspector
        </button>
      </div>
      {preview && (
        <div className="lb-preview-banner">
          <span>Interactive preview · Orders are disabled</span>
          <label>
            <input
              type="checkbox"
              checked={motionOff}
              onChange={(e) => setMotionOff(e.target.checked)}
            />
            Motion off
          </label>
          <button
            type="button"
            disabled={motionOff}
            onClick={() => setMotionReplay((value) => value + 1)}
          >
            Replay motion
          </button>
          <label>
            Width{" "}
            <input
              type="number"
              min={320}
              max={1920}
              value={width}
              onChange={(e) => setWidth(Math.min(1920, Math.max(320, Number(e.target.value))))}
            />
          </label>
        </div>
      )}
      <div className="lb-body">
        {!preview && (
          <MobileEditorPanel
            saveStatus={autosave.status}
            saveError={autosave.error}
            onRetry={() => void autosave.flush()}
            mobile={mobile}
            open={leftOpen}
            title={leftTab}
            close={() => setLeftOpen(false)}
          >
            <aside
              id="landing-sections"
              className={`lb-left ${leftOpen ? "lb-panel-open" : ""}`}
              aria-label="Sections and templates"
            >
              <div className="lb-tabs" role="tablist">
                {(["Sections", "Add", "Templates"] as const).map((t) => (
                  <button
                    type="button"
                    key={t}
                    role="tab"
                    aria-selected={leftTab === t}
                    onClick={() => {
                      setLeftTab(t);
                      setSearch("");
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
              {leftTab === "Add" && (
                <InspectorField label="Destination section">
                  <select
                    value={sectionId ?? draft.sections[0]?.id}
                    onChange={(event) => setSectionId(event.target.value)}
                  >
                    {draft.sections.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                        {item.enabled ? "" : " (hidden)"}
                      </option>
                    ))}
                  </select>
                </InspectorField>
              )}
              {leftTab !== "Sections" && (
                <input
                  className="lb-panel-search"
                  aria-label={`Search ${leftTab.toLowerCase()}`}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={`Search ${leftTab.toLowerCase()}`}
                />
              )}
              <fieldset disabled={busy || !canEdit} className="lb-tree-fieldset">
                {leftTab === "Sections" && (
                  <>
                    <SectionTree
                      sections={draft.sections}
                      selectedSection={sectionId}
                      selectedBlock={blockId}
                      onSelect={select}
                      onSection={sectionAction}
                      onBlock={blockAction}
                      onDrag={drag}
                    />
                    <button
                      type="button"
                      className="lb-add-button"
                      disabled={draft.sections.length >= 20}
                      onClick={() => {
                        const s = createLandingSection();
                        const footerIndex = draft.sections.findIndex((s) =>
                          s.components.some((c) => c.type === "FOOTER"),
                        );
                        const sections = [...draft.sections];
                        sections.splice(footerIndex < 0 ? sections.length : footerIndex, 0, s);
                        commit({ ...draft, sections });
                        select(s.id);
                      }}
                    >
                      + Add section
                    </button>
                    <p className="lb-help">
                      {draft.sections.length}/20 sections · {count}/30 blocks
                    </p>
                  </>
                )}
                {leftTab === "Add" &&
                  (["Content", "Commerce", "Media", "Navigation"] as const).map((group) => (
                    <div key={group} className="lb-add-group">
                      <h3>{group}</h3>
                      {Object.entries(blockRegistry)
                        .filter(
                          ([type, entry]) =>
                            entry.group === group &&
                            (v2 ||
                              [
                                "HERO",
                                "TEXT",
                                "MENU",
                                "CATALOG",
                                "GALLERY",
                                "CONTACT",
                                "CTA",
                              ].includes(type)) &&
                            entry.label.toLowerCase().includes(search.toLowerCase()),
                        )
                        .map(([type, entry]) => (
                          <button
                            type="button"
                            key={type}
                            disabled={count >= 30}
                            onClick={() => add(type as LandingPageComponentType)}
                          >
                            <Icon icon={entry.icon} />
                            {entry.label}
                            <span>+</span>
                          </button>
                        ))}
                    </div>
                  ))}
              </fieldset>
              {leftTab === "Templates" && (
                <div className="lb-template-list">
                  {templates.isError && (
                    <QueryError
                      message={templates.error.message}
                      retry={() => templates.refetch()}
                    />
                  )}{" "}
                  {!v2 && (
                    <p className="lb-help">
                      Upgrade your design as a new variant. Your original remains available.
                    </p>
                  )}
                  {filteredTemplates.map((t) => (
                    <article key={t.id}>
                      <StoredImage
                        placeholder="skeleton"
                        src={t.preview}
                        alt={`${t.name} design direction`}
                        loading="lazy"
                      />
                      <div>
                        <h3>{t.name}</h3>
                        <p>{t.description}</p>
                        <span>
                          {t.category} · {t.goal}
                        </span>
                        <Button
                          disabled={busy || !canCreate}
                          onClick={() => openDialog("template", t)}
                        >
                          View template
                        </Button>
                      </div>
                    </article>
                  ))}
                  {!templates.isLoading && !filteredTemplates.length && !templates.isError && (
                    <p className="lb-help">No templates match your search.</p>
                  )}
                </div>
              )}
            </aside>
          </MobileEditorPanel>
        )}
        <main className="lb-canvas-area">
          <div className="lb-canvas-label">
            <span>
              {width} px · {preview ? "Preview" : "Edit canvas"}
            </span>
            <span>
              {v2
                ? (templates.data?.templates.find((t) => t.id === draft.template?.id)?.name ??
                  "Custom design")
                : "Legacy design"}
            </span>
          </div>
          <div className="lb-canvas-scroll">
            <PreviewFrame
              width={mobile && (!preview || previewFit) ? mobileWidth : width}
              payload={{
                draft,
                catalogItems: builder.data.catalogItems,
                menuItems: builder.data.menuItems,
                checkoutPolicy: builder.data.checkoutPolicy,
                mode: preview ? "PREVIEW" : "EDIT",
                selectedId: blockId,
                motionOff,
                motionReplay,
              }}
              onSelect={(id, sid) => select(sid, id)}
            />
          </div>
        </main>
        {!preview && (
          <MobileEditorPanel
            saveStatus={autosave.status}
            saveError={autosave.error}
            onRetry={() => void autosave.flush()}
            mobile={mobile}
            open={rightOpen}
            title={inspector === "Selection" ? "Edit" : inspector}
            close={() => setRightOpen(false)}
          >
            <aside
              id="landing-inspector"
              className={`lb-inspector ${rightOpen ? "lb-panel-open" : ""}`}
              aria-label="Inspector"
            >
              <div className="lb-inspector-nav">
                {(["Selection", "Theme", "Commerce"] as const).map((t) => (
                  <button
                    type="button"
                    key={t}
                    aria-pressed={inspector === t}
                    onClick={() => setInspector(t)}
                  >
                    {t}
                  </button>
                ))}
                <button
                  type="button"
                  className="lb-close-panel"
                  aria-label="Close inspector"
                  onClick={() => setRightOpen(false)}
                >
                  ×
                </button>
              </div>
              <fieldset disabled={busy || !canEdit} className="lb-inspector-fields">
                {inspector === "Selection" &&
                  (block ? (
                    <BlockInspector
                      key={block.id}
                      block={block}
                      mobile={mobile}
                      disabled={busy || !canEdit}
                      draft={draft}
                      catalog={builder.data.catalogItems}
                      onChange={updateBlock}
                    />
                  ) : section ? (
                    <>
                      <h2>Section</h2>
                      {mobile && (
                        <div className="lb-tabs" role="tablist">
                          {["Content", "Appearance", "Advanced"].map((tab) => (
                            <button
                              key={tab}
                              type="button"
                              role="tab"
                              aria-selected={sectionTab === tab}
                              onClick={() => setSectionTab(tab)}
                            >
                              {tab}
                            </button>
                          ))}
                        </div>
                      )}
                      <div hidden={mobile && sectionTab !== "Content"}>
                        <label className="lb-checkbox">
                          <input
                            type="checkbox"
                            checked={section.enabled}
                            onChange={(event) =>
                              updateSection({ ...section, enabled: event.target.checked })
                            }
                          />
                          Show section
                        </label>
                        <InspectorField label="Section name">
                          <input
                            maxLength={80}
                            value={section.name}
                            onChange={(e) => updateSection({ ...section, name: e.target.value })}
                          />
                        </InspectorField>
                      </div>
                      {(!mobile || sectionTab === "Advanced") && (
                        <MotionInspector
                          owner="SECTION"
                          value={section.motion}
                          onChange={(motion) => updateSection({ ...section, motion })}
                        />
                      )}
                      {v2 && (!mobile || sectionTab === "Advanced") && (
                        <InspectorField label="Anchor">
                          <input
                            value={section.anchor ?? section.id}
                            onChange={(e) => updateSection({ ...section, anchor: e.target.value })}
                          />
                        </InspectorField>
                      )}
                      <div hidden={mobile && sectionTab !== "Appearance"}>
                        <InspectorSelect
                          label="Content width"
                          value={section.contentWidth}
                          values={["FULL", "WIDE", "CONTAINED"]}
                          onChange={(v) =>
                            updateSection({
                              ...section,
                              contentWidth: v as LandingPageSection["contentWidth"],
                            })
                          }
                        />
                        <InspectorSelect
                          label="Spacing"
                          value={section.padding}
                          values={["NONE", "SMALL", "MEDIUM", "LARGE"]}
                          onChange={(v) =>
                            updateSection({
                              ...section,
                              padding: v as LandingPageSection["padding"],
                            })
                          }
                        />
                        <InspectorSelect
                          label="Gap"
                          value={section.gap}
                          values={["NONE", "SMALL", "MEDIUM", "LARGE"]}
                          onChange={(v) =>
                            updateSection({ ...section, gap: v as LandingPageSection["gap"] })
                          }
                        />
                        <ColorField
                          label="Section color"
                          value={section.backgroundColor}
                          onChange={(backgroundColor) =>
                            updateSection({ ...section, backgroundColor })
                          }
                        />
                        <InspectorField label="Maximum section height (0 for automatic)">
                          <input
                            type="number"
                            min={0}
                            max={3000}
                            step={1}
                            value={section.maxHeight ?? 0}
                            onChange={(e) =>
                              updateSection({ ...section, maxHeight: Number(e.target.value) })
                            }
                          />
                        </InspectorField>
                        {v2 && (
                          <>
                            {(["padding", "gap"] as const).map((key) => (
                              <InspectorSelect
                                key={key}
                                label={`Mobile section ${key}`}
                                value={section.mobile?.[key] ?? section[key]}
                                values={["NONE", "SMALL", "MEDIUM", "LARGE"]}
                                onChange={(v) =>
                                  updateSection({
                                    ...section,
                                    mobile: {
                                      padding: section.mobile?.padding ?? section.padding,
                                      gap: section.mobile?.gap ?? section.gap,
                                      [key]: v as "NONE" | "SMALL" | "MEDIUM" | "LARGE",
                                    },
                                  })
                                }
                              />
                            ))}
                          </>
                        )}
                        <ColorField
                          label="Section text"
                          value={section.textColor}
                          onChange={(textColor) => updateSection({ ...section, textColor })}
                        />
                        {v2 && (
                          <BackgroundInspector
                            value={section.background}
                            color={draft.theme.backgroundColor}
                            templateId={draft.template?.id}
                            onChange={(background) => updateSection({ ...section, background })}
                          />
                        )}
                      </div>
                    </>
                  ) : (
                    <p className="lb-help">Select a section or a block in the canvas.</p>
                  ))}
                {inspector === "Theme" && (
                  <>
                    <h2>Design system</h2>
                    <InspectorSelect
                      label="Motion style"
                      value={draft.theme.motionStyle ?? "STANDARD"}
                      values={["STANDARD", "BOUTIQUE_LOOKBOOK", "FARM_MARKET"]}
                      onChange={(value) =>
                        commit({
                          ...draft,
                          theme: {
                            ...draft.theme,
                            motionStyle: value as "STANDARD" | "BOUTIQUE_LOOKBOOK" | "FARM_MARKET",
                          },
                        })
                      }
                    />
                    <InspectorSelect
                      label="Motion intensity"
                      value={draft.theme.motionLevel ?? "SUBTLE"}
                      values={["OFF", "SUBTLE", "EXPRESSIVE"]}
                      onChange={(value) =>
                        commit({
                          ...draft,
                          theme: {
                            ...draft.theme,
                            motionLevel: value as "OFF" | "SUBTLE" | "EXPRESSIVE",
                          },
                        })
                      }
                    />
                    <MotionCoverage draft={draft} small={width < 768} />
                    <p className="lb-help">
                      Recommended motion replaces motion overrides in this draft.
                    </p>
                    <button
                      type="button"
                      className="lb-text-button"
                      onClick={() =>
                        commit({
                          ...draft,
                          theme: {
                            ...draft.theme,
                            ...(draft.template?.id === "everyday-boutique" ||
                            draft.theme.motionStyle === "BOUTIQUE_LOOKBOOK"
                              ? { motionStyle: "BOUTIQUE_LOOKBOOK", motionLevel: "EXPRESSIVE" }
                              : draft.template?.id === "farm-and-market" ||
                                  draft.theme.motionStyle === "FARM_MARKET"
                                ? { motionStyle: "FARM_MARKET", motionLevel: "EXPRESSIVE" }
                                : { motionLevel: "SUBTLE" }),
                          },
                          sections: draft.sections.map((section) => ({
                            ...section,
                            motion: undefined,
                            components: section.components.map((component) => ({
                              ...component,
                              motion: undefined,
                            })),
                          })),
                        })
                      }
                    >
                      Apply recommended motion
                    </button>
                    {v2 && (
                      <InspectorSelect
                        label="Body font"
                        value={draft.theme.bodyFont ?? "APP_SANS"}
                        values={["APP_SANS", "SYSTEM"]}
                        onChange={(v) =>
                          commit({
                            ...draft,
                            theme: { ...draft.theme, bodyFont: v as "APP_SANS" | "SYSTEM" },
                          })
                        }
                      />
                    )}
                    {(
                      [
                        "primaryColor",
                        "backgroundColor",
                        "surfaceColor",
                        "textColor",
                        ...(v2 ? ["accentColor", "mutedTextColor", "borderColor"] : []),
                      ] as Array<keyof LandingPageVariant["theme"]>
                    ).map((key) => (
                      <ColorField
                        key={key}
                        label={String(key).replace("Color", " color")}
                        value={String(draft.theme[key] ?? "")}
                        onChange={(value) =>
                          commit({ ...draft, theme: { ...draft.theme, [key]: value } })
                        }
                      />
                    ))}
                    <InspectorSelect
                      label="Button style"
                      value={draft.theme.buttonStyle}
                      values={["ROUNDED", "PILL", "SQUARE"]}
                      onChange={(value) =>
                        commit({
                          ...draft,
                          theme: {
                            ...draft.theme,
                            buttonStyle: value as LandingPageVariant["theme"]["buttonStyle"],
                          },
                        })
                      }
                    />
                    {v2 ? (
                      <>
                        <InspectorSelect
                          label="Display font"
                          value={draft.theme.displayFont}
                          values={[
                            "LEGACY",
                            "DISPLAY_CONDENSED",
                            "EDITORIAL_SERIF",
                            "MODERN_GROTESK",
                          ]}
                          onChange={(value) =>
                            commit({
                              ...draft,
                              theme: {
                                ...draft.theme,
                                displayFont: value as LandingPageVariant["theme"]["displayFont"],
                              },
                            })
                          }
                        />
                        <InspectorSelect
                          label="Content maximum width"
                          value={draft.theme.contentMaxWidth}
                          values={[1120, 1280, 1440]}
                          onChange={(value) =>
                            commit({
                              ...draft,
                              theme: {
                                ...draft.theme,
                                contentMaxWidth: Number(value) as 1120 | 1280 | 1440,
                              },
                            })
                          }
                        />
                        <BackgroundInspector
                          value={draft.theme.background}
                          inherit={false}
                          color={draft.theme.backgroundColor}
                          templateId={draft.template?.id}
                          onChange={(background) =>
                            commit({ ...draft, theme: { ...draft.theme, background } })
                          }
                        />
                      </>
                    ) : (
                      <InspectorSelect
                        label="Font style"
                        value={draft.theme.fontStyle}
                        values={["MODERN", "CLASSIC"]}
                        onChange={(value) =>
                          commit({
                            ...draft,
                            theme: { ...draft.theme, fontStyle: value as "MODERN" | "CLASSIC" },
                          })
                        }
                      />
                    )}
                  </>
                )}
                {inspector === "Commerce" && (
                  <>
                    <h2>Conversion & checkout</h2>
                    {v2 && (
                      <InspectorSelect
                        label="Conversion goal"
                        value={draft.goal}
                        values={["SHOP", "CATALOG", "INQUIRY"]}
                        onChange={(value) =>
                          commit({
                            ...draft,
                            goal: value as LandingGoal,
                            commerce: { ...draft.commerce, orderingEnabled: value === "SHOP" },
                          })
                        }
                      />
                    )}
                    <p className="lb-help">
                      Shop enables ordering. Catalog and inquiry show product details and real
                      contact links.
                    </p>
                    <label className="lb-checkbox">
                      <input
                        type="checkbox"
                        disabled={v2 && draft.goal !== "SHOP"}
                        checked={draft.commerce.orderingEnabled}
                        onChange={(e) =>
                          commit({
                            ...draft,
                            commerce: { ...draft.commerce, orderingEnabled: e.target.checked },
                          })
                        }
                      />
                      Enable ordering
                    </label>
                    <InspectorField label="Cart button label">
                      <input
                        maxLength={30}
                        value={draft.commerce.cartButtonLabel}
                        onChange={(e) =>
                          commit({
                            ...draft,
                            commerce: { ...draft.commerce, cartButtonLabel: e.target.value },
                          })
                        }
                      />
                    </InspectorField>
                    <InspectorSelect
                      label="Cart button position"
                      value={draft.commerce.cartButtonPosition}
                      values={["BOTTOM_LEFT", "BOTTOM_RIGHT"]}
                      onChange={(v) =>
                        commit({
                          ...draft,
                          commerce: {
                            ...draft.commerce,
                            cartButtonPosition: v as "BOTTOM_LEFT" | "BOTTOM_RIGHT",
                          },
                        })
                      }
                    />
                    {(["PICKUP", "DELIVERY"] as const).map((method) => (
                      <label key={method} className="lb-checkbox">
                        <input
                          type="checkbox"
                          checked={draft.commerce.fulfillmentMethods.includes(method)}
                          onChange={(e) => {
                            const payment =
                              method === "PICKUP" ? "PAY_ON_PICKUP" : "CASH_ON_DELIVERY";
                            commit({
                              ...draft,
                              commerce: {
                                ...draft.commerce,
                                fulfillmentMethods: e.target.checked
                                  ? [...draft.commerce.fulfillmentMethods, method]
                                  : draft.commerce.fulfillmentMethods.filter((m) => m !== method),
                                paymentMethods: e.target.checked
                                  ? [...draft.commerce.paymentMethods, payment]
                                  : draft.commerce.paymentMethods.filter((m) => m !== payment),
                              },
                            });
                          }}
                        />
                        {method === "PICKUP" ? "Pickup" : "Delivery"}
                      </label>
                    ))}
                    <div className="space-y-1 text-sm">
                      <p>Customer details: First and last name required</p>
                      <p>
                        Email{" "}
                        {builder.data.checkoutPolicy?.requireCustomerEmail
                          ? "required"
                          : "optional"}
                      </p>
                      {builder.data.checkoutPolicy?.requirePaymentProof ? (
                        <p>
                          Payment proof required ·{" "}
                          {builder.data.checkoutPolicy.methods
                            .map((method) => paymentLabels[method])
                            .join(", ")}
                        </p>
                      ) : (
                        <p>Pay on pickup or cash on delivery, depending on fulfillment.</p>
                      )}
                      {canAccess(sessionUserStore.get(), "orders", "edit") && (
                        <Link className="underline" to="/orders?checkoutSettings=1">
                          Manage checkout settings
                        </Link>
                      )}
                    </div>
                    {(["minimumOrder", "deliveryFee"] as const).map((key) => (
                      <InspectorField
                        key={key}
                        label={key === "minimumOrder" ? "Minimum order" : "Delivery fee"}
                      >
                        <input
                          type="number"
                          min={0}
                          max={1000000}
                          step={0.01}
                          value={draft.commerce[key]}
                          onChange={(e) =>
                            commit({
                              ...draft,
                              commerce: { ...draft.commerce, [key]: Number(e.target.value) },
                            })
                          }
                        />
                      </InspectorField>
                    ))}
                    <InspectorField label="Checkout instructions">
                      <textarea
                        maxLength={500}
                        value={draft.commerce.checkoutInstructions}
                        onChange={(e) =>
                          commit({
                            ...draft,
                            commerce: { ...draft.commerce, checkoutInstructions: e.target.value },
                          })
                        }
                      />
                    </InspectorField>
                    {v2 && (
                      <InspectorField label="Inline merchant contact">
                        <select
                          value={draft.commerce.contactBlockId ?? ""}
                          onChange={(e) =>
                            commit({
                              ...draft,
                              commerce: {
                                ...draft.commerce,
                                contactBlockId: e.target.value || undefined,
                              },
                            })
                          }
                        >
                          <option value="">Separate contact section</option>
                          {draft.sections
                            .filter((s) => s.enabled)
                            .flatMap((s) =>
                              s.components.filter((c) => c.enabled && c.type === "CONTACT"),
                            )
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.type === "CONTACT" ? c.content.heading : c.id}
                              </option>
                            ))}
                        </select>
                      </InspectorField>
                    )}
                  </>
                )}
              </fieldset>
            </aside>
          </MobileEditorPanel>
        )}
      </div>
      {mobile && !preview && (
        <nav className="lb-phone-tools" aria-label="Editor tools">
          <button
            type="button"
            onClick={() => {
              setLeftTab("Sections");
              setLeftOpen(true);
              setRightOpen(false);
              setMobilePanel("");
            }}
          >
            Sections
          </button>
          <button
            type="button"
            onClick={() => {
              setLeftTab("Add");
              setLeftOpen(true);
              setRightOpen(false);
              setMobilePanel("");
            }}
          >
            Add
          </button>
          <button
            type="button"
            onClick={() => {
              setRightOpen(Boolean(block || section));
              setLeftOpen(!block && !section);
              setLeftTab("Sections");
              setInspector("Selection");
              setMobilePanel("");
            }}
          >
            Edit
          </button>
        </nav>
      )}
      <Dialog
        open={Boolean(dialog)}
        onOpenChange={(open) => !busy && !open && setDialog(undefined)}
      >
        <DialogContent className={dialog?.kind === "template" ? "max-w-3xl" : ""}>
          <DialogTitle>
            {dialog?.kind === "template"
              ? dialog.template?.name
              : dialog?.kind === "reset"
                ? `Reset ${draft.name}?`
                : dialog?.kind === "delete"
                  ? `Delete ${draft.name}?`
                  : dialog?.kind === "settings"
                    ? "Site settings"
                    : `${dialog?.kind === "rename" ? "Rename" : dialog?.kind === "duplicate" ? "Duplicate" : "New"} variant`}
          </DialogTitle>
          <DialogDescription>
            {dialog?.kind === "reset"
              ? `Restore ${templates.data?.templates.find((t) => t.id === draft.template?.id)?.name ?? "the default template"}${draft.template ? " revision " + draft.template.revision : ""}. Recent changes will be lost, including changes already saved automatically. Your published page stays the same until you publish again.`
              : dialog?.kind === "delete"
                ? "This removes this draft variant."
                : dialog?.kind === "template"
                  ? "Apply as a new editable draft. Your existing variant and published page remain available."
                  : "Changes to a draft become public only when you publish."}
          </DialogDescription>
          <form onSubmit={submitDialog} className="lb-dialog-form">
            {dialog?.kind === "new" && dialog.template && (
              <>
                <InspectorField label="Starting template">
                  <select
                    value={dialog.template.id}
                    onChange={(e) => {
                      const template = templates.data?.templates.find(
                        (t) => t.id === e.target.value,
                      );
                      if (template) {
                        setDialog({ ...dialog, template });
                        setGoal(template.goal);
                      }
                    }}
                  >
                    {templates.data?.templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </InspectorField>
                <InspectorSelect
                  label="Goal"
                  value={goal}
                  values={["SHOP", "CATALOG", "INQUIRY"]}
                  onChange={(v) => setGoal(v as LandingGoal)}
                />
              </>
            )}
            {dialog?.kind === "template" && dialog.template && (
              <>
                <div className="lb-template-detail-images">
                  <StoredImage
                    placeholder="skeleton"
                    src={dialog.template.preview}
                    alt="Desktop design direction"
                  />
                  <StoredImage
                    placeholder="skeleton"
                    src={dialog.template.mobilePreview}
                    alt="Mobile background composition"
                  />
                  {dialog.template.orderingPreview && (
                    <StoredImage
                      placeholder="skeleton"
                      src={dialog.template.orderingPreview}
                      alt="Companion ordering direction"
                    />
                  )}
                </div>
                <p>{dialog.template.description}</p>
                <p>Includes: {dialog.template.sections.join(" · ")}</p>
                <InspectorSelect
                  label="Goal"
                  value={goal}
                  values={["SHOP", "CATALOG", "INQUIRY"]}
                  onChange={(v) => setGoal(v as LandingGoal)}
                />
              </>
            )}
            {dialog?.kind === "settings" ? (
              <>
                <InspectorField label="Page name">
                  <input
                    name="name"
                    defaultValue={page.name ?? page.siteTitle}
                    maxLength={120}
                    required
                  />
                </InspectorField>
                <InspectorField label="Site title">
                  <input name="siteTitle" defaultValue={page.siteTitle} maxLength={120} required />
                </InspectorField>
                <SubdomainField
                  value={settingsSlug}
                  onChange={setSettingsSlug}
                  pageId={page._id}
                  onReady={setSettingsAddressReady}
                />
                {settingsSlug !== page.slug && (
                  <label className="lb-checkbox">
                    <input type="checkbox" required />I understand that old links will stop working
                    after this address change.
                  </label>
                )}
                <InspectorField label="Search description">
                  <textarea
                    name="seoDescription"
                    defaultValue={page.seoDescription}
                    maxLength={240}
                  />
                </InspectorField>
              </>
            ) : (
              !["reset", "delete"].includes(dialog?.kind ?? "") && (
                <InspectorField label="Variant name">
                  <input
                    value={name}
                    maxLength={80}
                    required
                    onChange={(e) => setName(e.target.value)}
                  />
                </InspectorField>
              )
            )}
            {mutationError && <p role="alert">{mutationError}</p>}
            <div className="lb-dialog-actions">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setDialog(undefined)}
              >
                Cancel
              </Button>
              <Button
                disabled={busy || (dialog?.kind === "settings" && !settingsAddressReady)}
                variant={
                  dialog?.kind === "reset" || dialog?.kind === "delete" ? "destructive" : "default"
                }
              >
                {busy
                  ? "Working…"
                  : dialog?.kind === "reset"
                    ? "Reset variant"
                    : dialog?.kind === "delete"
                      ? "Delete variant"
                      : dialog?.kind === "template"
                        ? "Apply as new variant"
                        : "Confirm"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
