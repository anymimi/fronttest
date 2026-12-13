import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, within } from "storybook/test";
import { WorkspacePanel } from "./WorkspacePanel";

const sampleProjects = [
  {
    id: "alpha-checkout",
    tenantId: "tenant-alpha",
    title: "Alpha Checkout Flow",
    updatedAt: "2026-12-08T08:00:00.000Z",
    nodeCount: 2,
  },
  {
    id: "alpha-design-system",
    tenantId: "tenant-alpha",
    title: "Alpha Design System",
    updatedAt: "2026-12-08T07:30:00.000Z",
    nodeCount: 4,
    sourceUrl: "https://example.com/design",
  },
];

const meta: Meta<typeof WorkspacePanel> = {
  title: "Cloud/WorkspacePanel",
  component: WorkspacePanel,
  args: {
    tenantName: "Alpha Studio",
    onRetry: fn(),
    onCreateProject: fn(),
    onOpenProject: fn(),
    onOpenCaptureImport: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof WorkspacePanel>;

export const Default: Story = {
  args: {
    status: "default",
    projects: sampleProjects,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("workspace-project-list")).toBeVisible();
    await expect(
      canvas.getByTestId("project-card-alpha-checkout"),
    ).toBeVisible();
    await expect(
      canvas.getByTestId("project-card-alpha-design-system"),
    ).toBeVisible();
  },
};

export const Loading: Story = {
  args: {
    status: "loading",
    projects: [],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const loadingEl = canvas.getByTestId("workspace-loading");
    await expect(loadingEl).toBeVisible();
    await expect(loadingEl).toHaveAttribute("aria-busy", "true");
  },
};

export const Error: Story = {
  args: {
    status: "error",
    projects: [],
    errorMessage: "Tenant session expired. Please retry.",
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const alert = canvas.getByTestId("workspace-error");
    await expect(alert).toBeVisible();
    await expect(alert).toHaveAttribute("role", "alert");
    await expect(canvas.getByTestId("workspace-retry-button")).toBeVisible();
  },
};

export const Empty: Story = {
  args: {
    status: "empty",
    projects: [],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("workspace-empty")).toBeVisible();
  },
};
