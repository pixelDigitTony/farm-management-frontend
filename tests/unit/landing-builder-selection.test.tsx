import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as apiClient from "@/api/client";
import type { PreviewPayload } from "@/components/landing-page/editor/PreviewFrame";
import { LandingPageBuilderPage } from "@/pages/LandingPageBuilderPage";
import {
  createLandingComponent,
  createLandingSection,
  defaultLandingPageCommerceSettings,
  type LandingPageBuilderData,
  type LandingPageVariant,
} from "@/types/landing-page";

vi.mock("@/components/landing-page/editor/PreviewFrame", () => ({
  PreviewFrame: ({ payload }: { payload: PreviewPayload }) => (
    <>
      <output aria-label="Previewed variant">{payload.draft.name}</output>
      <output aria-label="Previewed typography">
        {JSON.stringify(payload.draft.sections[0]?.components[0]?.appearance?.typography ?? {})}
      </output>
      <output aria-label="Previewed motion">
        {JSON.stringify({
          theme: payload.draft.theme,
          section: payload.draft.sections[0]?.motion,
          block: payload.draft.sections[0]?.components[0]?.motion,
        })}
      </output>
    </>
  ),
}));

function document(id: string, name: string): LandingPageVariant {
  const hero = createLandingComponent("HERO");
  if (hero.type === "HERO") {
    hero.content.primaryLabel = "";
    hero.content.primaryUrl = "";
  }
  return {
    _id: id,
    name,
    revision: 1,
    schemaVersion: 2,
    template: { id: id === "main-variant" ? "bold-market" : "editorial-studio", revision: 1 },
    goal: "SHOP",
    theme: {
      primaryColor: "#be185d",
      backgroundColor: "#ffffff",
      surfaceColor: "#ffffff",
      textColor: "#222222",
      fontStyle: "CLASSIC",
      buttonStyle: "ROUNDED",
      displayFont: "EDITORIAL_SERIF",
      motionLevel: "OFF",
    },
    commerce: defaultLandingPageCommerceSettings,
    sections: [createLandingSection(name, [hero])],
  };
}

function setup(
  overrides: { isPublished?: boolean; publishedVariantId?: string } = {},
  savedTemplates?: {
    sourceSavedTemplateId?: string;
    items: { _id: string; name: string; revision: number; updatedAt: string }[];
  },
  configure?: (data: LandingPageBuilderData) => void,
) {
  const data: LandingPageBuilderData = {
    page: {
      _id: "page-one",
      slug: "farm-shop",
      name: "Farm shop",
      siteTitle: "Farm shop",
      seoDescription: "Our farm shop",
      isPublished: true,
      publishedVariantId: "live-variant",
      ...overrides,
    },
    variants: [
      document("main-variant", "Main"),
      {
        ...document("live-variant", "Live shop"),
        sourceSavedTemplateId: savedTemplates?.sourceSavedTemplateId,
      },
    ],
    menuItems: [],
    catalogItems: [],
  };
  configure?.(data);
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  client.setQueryData(["landing-page-builder", "page-one"], data);
  client.setQueryData(["landing-pages"], { items: [data.page] });
  client.setQueryData(["landing-page-templates"], { templates: [], schemaVersion: 2 });
  client.setQueryData(["landing-saved-templates"], { items: savedTemplates?.items ?? [] });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/landing-page?page=page-one"]}>
        <LandingPageBuilderPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { client, data };
}

describe("landing builder initial variant selection", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("adopts Boutique lookbook in one undoable draft change and retains saved overrides on undo", () => {
    apiClient.sessionUserStore.set({
      id: "owner",
      name: "Owner",
      email: "owner@example.test",
      phone: "",
      role: 0,
      roleName: "Owner",
      status: "ACTIVE",
      isApproved: true,
      emailVerified: true,
      isHighestRole: true,
      businessName: "Farm shop",
    });
    setup({}, undefined, (data) => {
      const draft = data.variants[1]!;
      draft.template = { id: "everyday-boutique", revision: 4 };
      draft.sections[0]!.motion = {
        preset: "NONE",
        mobile: "STATIC",
        durationMs: 500,
        intensity: "SUBTLE",
      };
      draft.sections[0]!.components[0]!.motion = {
        preset: "PARALLAX",
        mobile: "STATIC",
        durationMs: 500,
        intensity: "SUBTLE",
      };
    });
    const before = screen.getByLabelText("Previewed motion").textContent;
    fireEvent.click(
      within(screen.getByRole("complementary", { name: "Inspector" })).getByRole("button", {
        name: "Theme",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Apply recommended motion" }));
    const after = JSON.parse(screen.getByLabelText("Previewed motion").textContent!);
    expect(after.theme).toMatchObject({
      motionStyle: "BOUTIQUE_LOOKBOOK",
      motionLevel: "EXPRESSIVE",
    });
    expect(after.section).toBeUndefined();
    expect(after.block).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByLabelText("Previewed motion").textContent).toBe(before);
  });

  it("opens the published variant even when Main is first in the list", () => {
    setup();
    expect(screen.getByRole("combobox", { name: "Variant" })).toHaveValue("live-variant");
    expect(screen.getByLabelText("Previewed variant")).toHaveTextContent("Live shop");
    expect(screen.queryByRole("combobox", { name: "Landing page" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "All pages" })).not.toBeInTheDocument();
  });

  it("opens the first draft for an unpublished page", () => {
    setup({ isPublished: false });
    expect(screen.getByRole("combobox", { name: "Variant" })).toHaveValue("main-variant");
  });

  it("falls back to the first draft when the published variant is missing", () => {
    setup({ publishedVariantId: "missing-variant" });
    expect(screen.getByRole("combobox", { name: "Variant" })).toHaveValue("main-variant");
  });

  it("preserves a manually selected variant when builder data refreshes", async () => {
    const { client, data } = setup();
    fireEvent.change(screen.getByRole("combobox", { name: "Variant" }), {
      target: { value: "main-variant" },
    });
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Variant" })).toHaveValue("main-variant"),
    );
    await act(async () => {
      client.setQueryData(["landing-page-builder", "page-one"], {
        ...data,
        page: { ...data.page, revision: 2 },
      });
    });
    expect(screen.getByRole("combobox", { name: "Variant" })).toHaveValue("main-variant");
    expect(screen.getByLabelText("Previewed variant")).toHaveTextContent("Main");
  });

  it("overwrites a different saved template only after confirming the destination", async () => {
    apiClient.sessionUserStore.set({
      id: "owner",
      name: "Owner",
      email: "owner@example.test",
      phone: "",
      role: 0,
      roleName: "Owner",
      status: "ACTIVE",
      isApproved: true,
      emailVerified: true,
      isHighestRole: true,
      businessName: "Farm shop",
    });
    const updatedAt = "2026-11-10T00:00:00.000Z";
    const linked = { _id: "linked-template", name: "Storefront", revision: 2, updatedAt };
    const other = { _id: "other-template", name: "Holiday shop", revision: 5, updatedAt };
    const updated = { ...other, revision: 6 };
    const request = vi.spyOn(apiClient, "api").mockImplementation(async (path) => {
      if (path === `/landing-page/saved-templates/${other._id}`) return updated;
      if (path === "/landing-page/saved-templates") return { items: [linked, updated] };
      throw new Error(`Unexpected request to ${path}`);
    });
    setup({}, { items: [linked, other] });
    fireEvent.click(screen.getByRole("button", { name: "Save template" }));
    const dialog = within(screen.getByRole("dialog", { name: "Save template" }));
    const saveNew = dialog.getByRole("radio", { name: "Save as new template" });
    const overwrite = dialog.getByRole("radio", { name: "Overwrite existing template" });
    expect(saveNew).toBeChecked();
    expect(overwrite).toBeVisible();
    fireEvent.click(overwrite);
    const destination = dialog.getByRole("combobox", { name: "Saved template" });
    expect(dialog.getByRole("button", { name: "Overwrite template" })).toBeDisabled();
    expect(dialog.getByRole("option", { name: /Holiday shop/ })).toHaveValue(other._id);
    fireEvent.change(destination, { target: { value: other._id } });
    expect(dialog.getByRole("status")).toHaveTextContent("Replace “Holiday shop”");
    fireEvent.click(saveNew);
    fireEvent.change(dialog.getByRole("textbox", { name: "Template name" }), {
      target: { value: "  Ｈoliday SHOP  " },
    });
    expect(dialog.getByRole("button", { name: "Save new template" })).toBeDisabled();
    fireEvent.click(dialog.getByRole("button", { name: "Select for overwrite" }));
    expect(overwrite).toBeChecked();
    expect(dialog.getByRole("combobox", { name: "Saved template" })).toHaveValue(other._id);
    expect(dialog.getByRole("status")).toHaveTextContent("Replace “Holiday shop”");
    expect(dialog.queryByRole("textbox", { name: "Template name" })).toBeNull();
    expect(request).not.toHaveBeenCalled();

    fireEvent.click(dialog.getByRole("button", { name: "Overwrite template" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(request).toHaveBeenCalledWith(
      `/landing-page/saved-templates/${other._id}`,
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({
          sourceVariantId: "live-variant",
          expectedVariantRevision: 1,
          expectedTemplateRevision: other.revision,
        }),
      }),
    );
    expect(request.mock.calls.some(([, options]) => options?.method === "POST")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Save template" }));
    const reopened = within(screen.getByRole("dialog", { name: "Save template" }));
    expect(reopened.getByRole("combobox", { name: "Saved template" })).toHaveValue(other._id);
    expect(reopened.getByRole("button", { name: "Update template" })).toBeEnabled();
  });

  it("returns to the live variant when reopening the page from the page list", async () => {
    setup();
    fireEvent.change(screen.getByRole("combobox", { name: "Variant" }), {
      target: { value: "main-variant" },
    });
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Variant" })).toHaveValue("main-variant"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Back to landing pages" }));
    expect(await screen.findByRole("heading", { name: "Landing Management" })).toBeVisible();
    expect(screen.queryByRole("combobox", { name: "Landing page" })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Open editor" }));
    expect(await screen.findByRole("combobox", { name: "Variant" })).toHaveValue("live-variant");
    expect(screen.getByLabelText("Previewed variant")).toHaveTextContent("Live shop");
  });

  it("replaces availability with a submission conflict and checks a different subdomain", async () => {
    apiClient.sessionUserStore.set({
      id: "owner",
      name: "Owner",
      email: "owner@example.test",
      phone: "",
      role: 0,
      roleName: "Owner",
      status: "ACTIVE",
      isApproved: true,
      emailVerified: true,
      isHighestRole: true,
      businessName: "Farm shop",
    });
    vi.spyOn(apiClient, "api").mockImplementation(async (path, options) => {
      if (path.startsWith("/landing-page/subdomains/availability?")) return { status: "AVAILABLE" };
      if (path === "/landing-page/pages" && options?.method === "POST")
        throw new apiClient.ApiError("This subdomain is already taken", 409, "SUBDOMAIN_TAKEN");
      throw new Error(`Unexpected request: ${path}`);
    });
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Create landing page" }));
    const dialog = within(screen.getByRole("dialog", { name: "Create landing page" }));
    const slug = dialog.getByRole("textbox", { name: "Subdomain" });
    const create = dialog.getByRole("button", { name: "Create page" });
    fireEvent.change(dialog.getByRole("textbox", { name: "Page name" }), {
      target: { value: "New page" },
    });
    fireEvent.change(slug, { target: { value: "new-page" } });
    expect(await dialog.findByText("Available", { exact: true })).toBeVisible();
    expect(create).toBeEnabled();
    fireEvent.click(create);
    expect(await dialog.findByText("This subdomain is already taken")).toBeVisible();
    expect(dialog.queryByText("Available", { exact: true })).not.toBeInTheDocument();
    expect(
      dialog.queryByRole("button", { name: "Reload template details" }),
    ).not.toBeInTheDocument();
    expect(create).toBeDisabled();
    fireEvent.change(dialog.getByRole("textbox", { name: "Page name" }), {
      target: { value: "Different name" },
    });
    expect(create).toBeDisabled();
    fireEvent.change(slug, { target: { value: "another-page" } });
    expect(create).toBeDisabled();
    expect(await dialog.findByText("Available", { exact: true })).toBeVisible();
    expect(create).toBeEnabled();
  });

  it("saves pending changes before the back arrow returns to the page list", async () => {
    apiClient.sessionUserStore.set({
      id: "owner",
      name: "Owner",
      email: "owner@example.test",
      phone: "",
      role: 0,
      roleName: "Owner",
      status: "ACTIVE",
      isApproved: true,
      emailVerified: true,
      isHighestRole: true,
      businessName: "Farm shop",
    });
    setup();
    let finishSave: (variant: LandingPageVariant) => void = () => {};
    const request = vi.spyOn(apiClient, "api").mockImplementation(
      () =>
        new Promise((resolve) => {
          finishSave = resolve;
        }),
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Section name" }), {
      target: { value: "Updated section" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Back to landing pages" }));
    await waitFor(() => expect(request).toHaveBeenCalledOnce());
    expect(request).toHaveBeenCalledWith(
      "/landing-page/pages/page-one/variants/live-variant",
      expect.objectContaining({ method: "PATCH" }),
    );
    expect(JSON.parse(request.mock.calls[0]?.[1]?.body as string).sections[0].name).toBe(
      "Updated section",
    );
    expect(screen.queryByRole("heading", { name: "Landing Management" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back to landing pages" })).toBeDisabled();
    await act(async () => {
      finishSave({
        ...document("live-variant", "Live shop"),
        ...JSON.parse(request.mock.calls[0]?.[1]?.body as string),
        revision: 2,
      });
    });
    expect(await screen.findByRole("heading", { name: "Landing Management" })).toBeVisible();
  });

  it("commits independent typography overrides, resets roles, and supports undo and redo", () => {
    apiClient.sessionUserStore.set({
      id: "owner",
      name: "Owner",
      email: "owner@example.test",
      phone: "",
      role: 0,
      roleName: "Owner",
      status: "ACTIVE",
      isApproved: true,
      emailVerified: true,
      isHighestRole: true,
      businessName: "Farm shop",
    });
    const { data } = setup();
    vi.spyOn(apiClient, "api").mockResolvedValue(data.variants[1]);
    fireEvent.click(screen.getByRole("button", { name: /^Hero ·/ }));
    fireEvent.click(screen.getByRole("tab", { name: "Style" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Headings weight" }), {
      target: { value: "600" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Headings style" }), {
      target: { value: "italic" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Body text style" }), {
      target: { value: "normal" },
    });
    const preview = screen.getByLabelText("Previewed typography");
    expect(JSON.parse(preview.textContent!)).toEqual({
      heading: { fontWeight: 600, fontStyle: "italic" },
      body: { fontStyle: "normal" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Reset headings to default" }));
    expect(JSON.parse(preview.textContent!)).toEqual({ body: { fontStyle: "normal" } });
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(JSON.parse(preview.textContent!).heading).toEqual({
      fontWeight: 600,
      fontStyle: "italic",
    });
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(JSON.parse(preview.textContent!)).toEqual({ body: { fontStyle: "normal" } });
    fireEvent.click(screen.getByRole("button", { name: "Reset all to default" }));
    expect(JSON.parse(preview.textContent!)).toEqual({});
  });
});

describe("canvas-first mobile editor", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  it("opens focused panels, keeps selection, and reaches publishing through More", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    setup();
    expect(screen.getByRole("navigation", { name: "Editor tools" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Sections" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Sections");
    fireEvent.click(screen.getByRole("button", { name: /Back to canvas/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("button", { name: "Publishing" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Publishing");
    expect(screen.getByRole("switch", { name: "Public access" })).toBeInTheDocument();
  });
});
