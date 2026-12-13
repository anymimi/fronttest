import {
  PROTOTYPE_SCHEMA_VERSION,
  parseExtensionCapture,
  type PrototypeDocument,
} from "@front-test/core";

export interface TenantInfo {
  id: string;
  name: string;
  role: "owner" | "editor" | "viewer";
}

export interface ProjectSummary {
  id: string;
  tenantId: string;
  title: string;
  updatedAt: string;
  nodeCount: number;
  sourceUrl?: string;
}

export interface UserSession {
  email: string;
  displayName: string;
  tenants: TenantInfo[];
}

export const DEMO_TENANTS: TenantInfo[] = [
  { id: "tenant-alpha", name: "Alpha Studio", role: "owner" },
  { id: "tenant-beta", name: "Beta Labs", role: "editor" },
];

export const SAMPLE_CAPTURE_PAYLOAD = {
  schemaVersion: PROTOTYPE_SCHEMA_VERSION,
  sourceUrl: "https://example.com/pricing",
  title: "Captured Pricing Page",
  capturedAt: "2026-12-08T09:00:00.000Z",
  viewport: { width: 960, height: 600 },
  html: "<section class='hero'><h2>Cloud Plans</h2><p>Start free today.</p></section>",
  css: ".hero { padding: 16px; font-family: sans-serif; color: #0f172a; }",
};

function createSeedDocuments(): Record<string, PrototypeDocument[]> {
  return {
    "tenant-alpha": [
      {
        schemaVersion: PROTOTYPE_SCHEMA_VERSION,
        id: "alpha-checkout",
        title: "Alpha Checkout Flow",
        viewport: { width: 960, height: 540 },
        updatedAt: "2026-12-08T08:00:00.000Z",
        nodes: [
          {
            id: "alpha-heading",
            type: "text",
            label: "Checkout heading",
            rect: { x: 40, y: 36, width: 320, height: 48 },
            text: "Alpha Checkout Summary",
            zIndex: 1,
            locked: false,
          },
          {
            id: "alpha-card",
            type: "box",
            label: "Order summary box",
            rect: { x: 40, y: 112, width: 320, height: 140 },
            text: "Alpha Order Card",
            zIndex: 0,
            locked: false,
          },
        ],
      },
      {
        schemaVersion: PROTOTYPE_SCHEMA_VERSION,
        id: "alpha-design-system",
        title: "Alpha Design System",
        viewport: { width: 960, height: 540 },
        updatedAt: "2026-12-08T07:30:00.000Z",
        nodes: [
          {
            id: "alpha-ds-title",
            type: "text",
            label: "Design System heading",
            rect: { x: 48, y: 40, width: 300, height: 44 },
            text: "Alpha Tokens & UI",
            zIndex: 1,
            locked: false,
          },
        ],
      },
    ],
    "tenant-beta": [
      {
        schemaVersion: PROTOTYPE_SCHEMA_VERSION,
        id: "beta-onboarding",
        title: "Beta Onboarding Portal",
        viewport: { width: 960, height: 540 },
        updatedAt: "2026-12-08T08:15:00.000Z",
        nodes: [
          {
            id: "beta-heading",
            type: "text",
            label: "Onboarding heading",
            rect: { x: 48, y: 40, width: 340, height: 48 },
            text: "Welcome to Beta Labs",
            zIndex: 1,
            locked: false,
          },
          {
            id: "beta-preview",
            type: "captured-html",
            label: "Captured widget",
            rect: { x: 48, y: 120, width: 340, height: 160 },
            html: "<div style='padding:12px;font-family:sans-serif'><h3>Beta Widget</h3><p>Sandboxed preview</p></div>",
            zIndex: 0,
            locked: false,
          },
        ],
      },
    ],
  };
}

let serverDb: Record<string, PrototypeDocument[]> = createSeedDocuments();

export function resetMockCloudService(): void {
  serverDb = createSeedDocuments();
}

function toSummary(tenantId: string, doc: PrototypeDocument): ProjectSummary {
  return {
    id: doc.id,
    tenantId,
    title: doc.title,
    updatedAt: doc.updatedAt,
    nodeCount: doc.nodes.length,
    sourceUrl: doc.sourceUrl,
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

export async function signInUser(
  email: string,
  password: string,
): Promise<UserSession> {
  await delay(25);
  const trimmedEmail = email.trim();
  if (!trimmedEmail || !trimmedEmail.includes("@")) {
    throw new Error("Please enter a valid email address.");
  }
  if (password.trim().length < 4) {
    throw new Error("Password must be at least 4 characters.");
  }
  return {
    email: trimmedEmail,
    displayName: trimmedEmail.split("@")[0] ?? "User",
    tenants: DEMO_TENANTS,
  };
}

export async function fetchTenantProjects(
  tenantId: string,
  delayMs = 50,
): Promise<{ projects: ProjectSummary[]; documents: PrototypeDocument[] }> {
  await delay(delayMs);
  const docs = (serverDb[tenantId] ?? []).map((doc) => ({
    ...doc,
    nodes: doc.nodes.map((n) => ({ ...n, rect: { ...n.rect } })),
  }));
  return {
    projects: docs.map((doc) => toSummary(tenantId, doc)),
    documents: docs,
  };
}

export async function createTenantProject(
  tenantId: string,
  title: string,
): Promise<{ summary: ProjectSummary; document: PrototypeDocument }> {
  await delay(20);
  const trimmed = title.trim();
  if (!trimmed) {
    throw new Error("Project title is required.");
  }
  const slug = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  const id = `${tenantId}-${slug || "proto"}-${Date.now().toString(36)}`;
  const now = new Date().toISOString();
  const doc: PrototypeDocument = {
    schemaVersion: PROTOTYPE_SCHEMA_VERSION,
    id,
    title: trimmed,
    viewport: { width: 960, height: 540 },
    updatedAt: now,
    nodes: [
      {
        id: `${id}-heading`,
        type: "text",
        label: "Title text",
        rect: { x: 40, y: 40, width: 320, height: 48 },
        text: trimmed,
        zIndex: 1,
        locked: false,
      },
      {
        id: `${id}-box`,
        type: "box",
        label: "Hero container",
        rect: { x: 40, y: 112, width: 320, height: 140 },
        text: "Prototype Container",
        zIndex: 0,
        locked: false,
      },
    ],
  };

  serverDb[tenantId] = [doc, ...(serverDb[tenantId] ?? [])];
  return {
    summary: toSummary(tenantId, doc),
    document: doc,
  };
}

export async function saveTenantDocument(
  tenantId: string,
  doc: PrototypeDocument,
): Promise<ProjectSummary> {
  const list = serverDb[tenantId] ?? [];
  const exists = list.some((item) => item.id === doc.id);
  serverDb[tenantId] = exists
    ? list.map((item) => (item.id === doc.id ? doc : item))
    : [doc, ...list];
  return toSummary(tenantId, doc);
}

export async function importCaptureToTenant(
  tenantId: string,
  rawJson: string,
): Promise<{ summary: ProjectSummary; document: PrototypeDocument }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("Invalid JSON format in capture payload.");
  }
  const doc = parseExtensionCapture(parsed);
  const scopedDoc: PrototypeDocument = {
    ...doc,
    id: `${tenantId}-${doc.id}`,
  };
  const summary = await saveTenantDocument(tenantId, scopedDoc);
  return { summary, document: scopedDoc };
}
