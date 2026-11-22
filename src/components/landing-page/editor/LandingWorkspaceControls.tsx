import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { ApiError, api } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { getPublicSiteUrl } from "@/lib/public-site";
import type {
  LandingPageRecord,
  LandingPageVariant,
  LandingPageVariantPayload,
} from "@/types/landing-page";
import { normalizeLandingPageVariant } from "@/types/landing-page";
import { SubdomainField } from "./SubdomainField";

type SavedTemplate = { _id: string; name: string; revision: number; updatedAt: string };
export function LandingWorkspaceControls({
  page,
  draft,
  busy,
  canCreate,
  canEdit,
  canDelete,
  run,
  onSwitchPage,
  latestDraft,
  onSelectDraft,
  onTemplateLinked,
  refresh,
  actions,
}: {
  page?: LandingPageRecord;
  draft?: LandingPageVariant;
  busy: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  run: (task: () => Promise<void>, discard?: boolean) => Promise<void>;
  onSwitchPage: (id: string) => void;
  latestDraft: () => LandingPageVariant | undefined;
  onSelectDraft: (draft: LandingPageVariant) => void;
  onTemplateLinked: (id: string, revision: number) => void;
  refresh: () => Promise<void>;
  actions?: "templates" | "pages";
}) {
  const client = useQueryClient();
  const pages = useQuery({
    queryKey: ["landing-pages"],
    queryFn: () => api<{ items: LandingPageRecord[] }>("/landing-page/pages"),
  });
  const saved = useQuery({
    queryKey: ["landing-saved-templates"],
    queryFn: () => api<{ items: SavedTemplate[] }>("/landing-page/saved-templates"),
  });
  const [dialog, setDialog] = useState<"create" | "clone" | "save" | "library" | "archive">();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [available, setAvailable] = useState(false);
  const [subdomainTaken, setSubdomainTaken] = useState(false);
  const [destination, setDestination] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const [startingTemplate, setStartingTemplate] = useState("farm-and-market");
  const [error, setError] = useState<Error>();
  const overwriteChoice = useRef<HTMLInputElement>(null);
  const operationKey = useRef(crypto.randomUUID());
  const submission = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const templates = saved.data?.items ?? [];
  const linkedTemplateId = draft?.sourceSavedTemplateId;
  const target = templates.find((template) => template._id === destination);
  const updatesLinkedTemplate = Boolean(target && target._id === linkedTemplateId);
  const templateAction = updatesLinkedTemplate ? "Update" : "Overwrite";
  const normalizedName = name.trim().normalize("NFKC").toLowerCase();
  const matchingTemplate =
    dialog === "save" && !overwrite && normalizedName
      ? templates.find(
          (template) => template.name.normalize("NFKC").toLowerCase() === normalizedName,
        )
      : undefined;
  const saveUnavailable =
    saved.isLoading || saved.isError || (overwrite ? !target : Boolean(matchingTemplate));
  const needsSubdomain = dialog === "create" || dialog === "clone";
  const subdomainUnavailable = needsSubdomain && (!available || subdomainTaken);
  const open = (kind: NonNullable<typeof dialog>) => {
    operationKey.current = crypto.randomUUID();
    setError(undefined);
    setName(kind === "clone" ? `${page?.name ?? page?.siteTitle ?? "Page"} copy` : "");
    setSlug("");
    setAvailable(false);
    setSubdomainTaken(false);
    setOverwrite(kind === "save" && Boolean(linkedTemplateId));
    setDestination(kind === "save" ? (linkedTemplateId ?? "") : "");
    setDialog(kind);
  };
  function chooseDestination(id: string) {
    setDestination(id);
    if (dialog === "library")
      setName(templates.find((template) => template._id === id)?.name ?? "");
    setError(undefined);
    operationKey.current = crypto.randomUUID();
  }
  function changeSaveMode(overwrite: boolean, id = "") {
    setOverwrite(overwrite);
    chooseDestination(id);
  }
  async function execute(task: () => Promise<void>) {
    if (submission.current) return;
    submission.current = true;
    setSubmitting(true);
    setError(undefined);
    await run(async () => {
      try {
        await task();
        setDialog(undefined);
      } catch (cause) {
        if (needsSubdomain && cause instanceof ApiError && cause.code === "SUBDOMAIN_TAKEN") {
          setSubdomainTaken(true);
        } else {
          setError(cause instanceof Error ? cause : new Error("This action failed"));
          if (cause instanceof ApiError && cause.code === "TEMPLATE_NAME_TAKEN") {
            void saved.refetch();
          }
        }
        throw cause;
      }
    });
    submission.current = false;
    setSubmitting(false);
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (subdomainUnavailable || (dialog === "save" && saveUnavailable)) return;
    await execute(async () => {
      const current = latestDraft();
      if (dialog === "create" || dialog === "clone") {
        const source =
          dialog === "clone" && current
            ? { sourceVariantId: current._id, expectedVariantRevision: current.revision ?? 1 }
            : startingTemplate.startsWith("saved:")
              ? { savedTemplateId: startingTemplate.slice(6) }
              : { templateId: startingTemplate };
        const result = await api<{ page: LandingPageRecord; variant: LandingPageVariant }>(
          "/landing-page/pages",
          {
            method: "POST",
            headers: { "Idempotency-Key": operationKey.current },
            body: JSON.stringify({ name, slug, ...source }),
          },
        );
        if (dialog === "clone")
          await api(`/landing-page/pages/${result.page._id}/publish`, {
            method: "POST",
            headers: { "Idempotency-Key": `${operationKey.current}_publish` },
            body: JSON.stringify({
              variantId: result.variant._id,
              expectedVariantRevision: result.variant.revision ?? 1,
              expectedPageRevision: result.page.revision ?? 1,
            }),
          });
        await client.invalidateQueries({ queryKey: ["landing-pages"] });
        onSwitchPage(result.page._id);
      } else if (dialog === "save") {
        if (!current) throw new Error("Open a draft first");
        const template = await api<SavedTemplate>(
          target ? `/landing-page/saved-templates/${target._id}` : "/landing-page/saved-templates",
          {
            method: target ? "PUT" : "POST",
            headers: { "Idempotency-Key": operationKey.current },
            body: JSON.stringify({
              sourceVariantId: current._id,
              expectedVariantRevision: current.revision ?? 1,
              ...(target ? { expectedTemplateRevision: target.revision } : { name }),
            }),
          },
        );
        onTemplateLinked(template._id, template.revision);
        await client.invalidateQueries({ queryKey: ["landing-saved-templates"] });
      } else if (dialog === "library") {
        if (!page) throw new Error("Open a landing page first");
        if (!target) throw new Error("Choose a saved template");
        const created = await api<LandingPageVariantPayload>(
          `/landing-page/pages/${page._id}/variants`,
          { method: "POST", body: JSON.stringify({ name, savedTemplateId: target._id }) },
        );
        onSelectDraft(normalizeLandingPageVariant(created));
        await refresh();
      } else if (dialog === "archive" && page) {
        await api(`/landing-page/pages/${page._id}`, {
          method: "DELETE",
          body: JSON.stringify({ expectedPageRevision: page.revision ?? 1 }),
        });
        const result = await pages.refetch();
        onSwitchPage(result.data?.items[0]?._id ?? "");
        await refresh();
      }
    });
  }
  const locked = busy || submitting;
  return (
    <div className="lb-workspace-controls">
      <fieldset className="lb-page-actions" aria-label="Page actions">
        {actions !== "templates" && (
          <Button
            variant="outline"
            size="sm"
            disabled={locked || !canCreate}
            onClick={() => open("create")}
          >
            Create landing page
          </Button>
        )}
        {draft && (
          <>
            {actions !== "templates" && (
              <Button
                variant="outline"
                size="sm"
                disabled={locked || !canCreate}
                onClick={() => open("clone")}
              >
                Publish as another page
              </Button>
            )}
            {actions !== "pages" && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={locked || !canEdit}
                  onClick={() => open("save")}
                >
                  Save template
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={locked || !canCreate}
                  onClick={() => open("library")}
                >
                  My templates
                </Button>
              </>
            )}
            {page && actions !== "templates" && (
              <Button
                variant="outline"
                className="lb-danger-outline"
                size="sm"
                disabled={locked || !canDelete}
                onClick={() => open("archive")}
              >
                Delete page
              </Button>
            )}
          </>
        )}
      </fieldset>
      {page && (
        <span className="lb-page-address">
          {getPublicSiteUrl(page.slug)}
          {page.publishedAt ? ` · Published ${new Date(page.publishedAt).toLocaleString()}` : ""}
        </span>
      )}
      {pages.error && (
        <p role="alert">
          {pages.error.message}
          <Button variant="outline" size="sm" onClick={() => void pages.refetch()}>
            Retry pages
          </Button>
        </p>
      )}
      <Dialog
        open={Boolean(dialog)}
        onOpenChange={(value) => {
          if (!value && !locked) setDialog(undefined);
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogTitle>
            {dialog === "save"
              ? "Save template"
              : dialog === "library"
                ? "My templates"
                : dialog === "archive"
                  ? `Delete ${page?.name ?? page?.siteTitle}?`
                  : dialog === "clone"
                    ? "Publish as another page"
                    : "Create landing page"}
          </DialogTitle>
          <DialogDescription>
            {dialog === "save"
              ? "Save the current draft to your business’s template library."
              : dialog === "archive"
                ? "This page will be unpublished and archived. Its address stays reserved, and existing order records remain available."
                : dialog === "clone"
                  ? "Copy and publish this saved draft as a separate page with its own address. Activate its link from Publishing when ready."
                  : dialog === "library"
                    ? "Use a private saved design as a new draft variant."
                    : "Choose a unique address and starting design for this page."}
          </DialogDescription>
          <form onSubmit={submit} className="mt-4 space-y-4">
            <fieldset disabled={locked} className="space-y-4">
              {dialog === "save" && (
                <fieldset>
                  <legend className="mb-1 text-sm font-medium">Save destination</legend>
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="template-save-mode"
                      checked={!overwrite}
                      onChange={() => changeSaveMode(false)}
                    />
                    Save as new template
                  </label>
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                    <input
                      ref={overwriteChoice}
                      type="radio"
                      name="template-save-mode"
                      checked={overwrite}
                      onChange={() => changeSaveMode(true)}
                    />
                    Overwrite existing template
                  </label>
                </fieldset>
              )}
              {((dialog === "save" && overwrite) || dialog === "library") && (
                <label className="lb-field">
                  <span>Saved template</span>
                  <select
                    value={destination}
                    onChange={(e) => chooseDestination(e.target.value)}
                    disabled={dialog === "save" && !templates.length}
                  >
                    <option value="">
                      {dialog === "save" && !templates.length
                        ? saved.isLoading
                          ? "Loading saved templates…"
                          : saved.isError
                            ? "Saved templates unavailable"
                            : "No saved templates to overwrite"
                        : "Choose a template"}
                    </option>
                    {destination && !target && (
                      <option value={destination} disabled>
                        {saved.isLoading ? "Loading saved template…" : "Saved template unavailable"}
                      </option>
                    )}
                    {templates.map((item) => (
                      <option key={item._id} value={item._id}>
                        {item.name} · revision {item.revision}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {dialog === "save" && target && (
                <div className="space-y-1 text-sm" role="status">
                  <p>
                    Replace “{target.name}” with the current draft. Future uses will get the updated
                    design.
                  </p>
                  <p>Last updated {new Date(target.updatedAt).toLocaleString()}</p>
                </div>
              )}
              {(dialog === "create" ||
                dialog === "clone" ||
                dialog === "library" ||
                (dialog === "save" && !overwrite)) && (
                <label className="lb-field">
                  <span>
                    {dialog === "library"
                      ? "Variant name"
                      : dialog === "save"
                        ? "Template name"
                        : "Page name"}
                  </span>
                  <input
                    required
                    value={name}
                    maxLength={dialog === "create" || dialog === "clone" ? 120 : 80}
                    onChange={(e) => {
                      setName(e.target.value);
                      setError(undefined);
                      operationKey.current = crypto.randomUUID();
                    }}
                  />
                </label>
              )}
              {matchingTemplate && (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span role="status">“{matchingTemplate.name}” already exists.</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      changeSaveMode(true, matchingTemplate._id);
                      overwriteChoice.current?.focus();
                    }}
                  >
                    Select for overwrite
                  </Button>
                </div>
              )}
              {needsSubdomain && (
                <SubdomainField
                  value={slug}
                  onChange={(value) => {
                    setSlug(value);
                    setSubdomainTaken(false);
                    setError(undefined);
                    operationKey.current = crypto.randomUUID();
                  }}
                  onReady={setAvailable}
                  taken={subdomainTaken}
                />
              )}
              {dialog === "create" && (
                <label className="lb-field">
                  <span>Starting design</span>
                  <select
                    value={startingTemplate}
                    onChange={(e) => {
                      setStartingTemplate(e.target.value);
                      setError(undefined);
                      operationKey.current = crypto.randomUUID();
                    }}
                  >
                    {[
                      "farm-and-market",
                      "bold-market",
                      "everyday-boutique",
                      "editorial-studio",
                      "architectural-escape",
                    ].map((id) => (
                      <option key={id} value={id}>
                        {id.replaceAll("-", " ")}
                      </option>
                    ))}
                    {templates.map((item) => (
                      <option key={item._id} value={`saved:${item._id}`}>
                        {item.name} (my template)
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {saved.error && (dialog === "save" || dialog === "library") && (
                <p role="alert">
                  {saved.error.message}
                  <Button type="button" variant="outline" onClick={() => void saved.refetch()}>
                    Reload templates
                  </Button>
                </p>
              )}
              {error && (
                <p role="alert" className="text-sm text-red-700">
                  {error.message}
                  {(dialog === "save" ||
                    dialog === "library" ||
                    (dialog === "create" &&
                      startingTemplate.startsWith("saved:") &&
                      error instanceof ApiError &&
                      error.status === 404)) && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        operationKey.current = crypto.randomUUID();
                        void saved.refetch();
                      }}
                    >
                      Reload template details
                    </Button>
                  )}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setDialog(undefined)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant={
                    dialog === "archive" ||
                    (dialog === "save" && overwrite && !updatesLinkedTemplate)
                      ? "destructive"
                      : "default"
                  }
                  disabled={
                    locked ||
                    subdomainUnavailable ||
                    (dialog === "library" && !target) ||
                    (dialog === "save" && saveUnavailable)
                  }
                >
                  {locked
                    ? "Working…"
                    : dialog === "save"
                      ? overwrite
                        ? `${templateAction} template`
                        : "Save new template"
                      : dialog === "library"
                        ? "Use template"
                        : dialog === "archive"
                          ? "Delete page"
                          : dialog === "clone"
                            ? "Create and publish draft"
                            : "Create page"}
                </Button>
              </div>
            </fieldset>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
