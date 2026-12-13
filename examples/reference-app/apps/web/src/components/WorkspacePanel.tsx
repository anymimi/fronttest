import React, { useState } from "react";
import type { ProjectSummary } from "../data/mockCloudService";

export type WorkspacePanelState = "default" | "loading" | "error" | "empty";

export interface WorkspacePanelProps {
  tenantName: string;
  status: WorkspacePanelState;
  projects: ProjectSummary[];
  errorMessage?: string | null;
  onRetry?: () => void;
  onCreateProject?: (title: string) => void | Promise<void>;
  onOpenProject?: (projectId: string) => void;
  onOpenCaptureImport?: () => void;
}

export function WorkspacePanel({
  tenantName,
  status,
  projects,
  errorMessage,
  onRetry,
  onCreateProject,
  onOpenProject,
  onOpenCaptureImport,
}: WorkspacePanelProps): React.ReactElement {
  const [newTitle, setNewTitle] = useState("");
  const [creating, setCreating] = useState(false);

  const handleCreate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = newTitle.trim();
    if (!trimmed || !onCreateProject) return;
    setCreating(true);
    try {
      await onCreateProject(trimmed);
      setNewTitle("");
    } finally {
      setCreating(false);
    }
  };

  return (
    <section
      data-testid="workspace-panel"
      data-status={status}
      aria-labelledby="workspace-heading"
      className="mx-auto max-w-6xl px-4 py-6 sm:px-6"
    >
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">
            Workspace
          </p>
          <h1
            id="workspace-heading"
            className="mt-1 text-2xl font-bold text-slate-900"
          >
            {tenantName} Projects
          </h1>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <form
            onSubmit={handleCreate}
            className="flex flex-wrap items-end gap-2"
            aria-label="Create prototype document"
          >
            <div>
              <label
                htmlFor="new-project-title"
                className="block text-xs font-medium text-slate-700"
              >
                New prototype title
              </label>
              <input
                id="new-project-title"
                data-testid="create-project-title-input"
                type="text"
                placeholder="e.g. Mobile Checkout v2"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                disabled={status === "loading" || creating}
                className="mt-1 w-56 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:opacity-50"
              />
            </div>
            <button
              type="submit"
              data-testid="create-project-submit"
              disabled={status === "loading" || creating || !newTitle.trim()}
              className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {creating ? "Creating..." : "New Prototype"}
            </button>
          </form>

          {onOpenCaptureImport ? (
            <button
              type="button"
              data-testid="workspace-import-capture-button"
              onClick={onOpenCaptureImport}
              disabled={status === "loading"}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              Import Capture
            </button>
          ) : null}
        </div>
      </div>

      {status === "loading" ? (
        <div
          role="status"
          aria-busy="true"
          data-testid="workspace-loading"
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          <span className="sr-only">Loading workspace projects...</span>
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-36 animate-pulse rounded-xl border border-slate-200 bg-white p-5"
            >
              <div className="h-4 w-2/3 rounded bg-slate-200" />
              <div className="mt-3 h-3 w-1/2 rounded bg-slate-200" />
              <div className="mt-6 h-8 w-24 rounded bg-slate-200" />
            </div>
          ))}
        </div>
      ) : status === "error" ? (
        <div
          role="alert"
          data-testid="workspace-error"
          className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-900"
        >
          <h2 className="text-base font-semibold">Unable to load projects</h2>
          <p className="mt-1 text-sm text-red-800">
            {errorMessage ??
              "An unexpected error occurred while fetching workspace data."}
          </p>
          {onRetry ? (
            <button
              type="button"
              data-testid="workspace-retry-button"
              onClick={onRetry}
              className="mt-4 rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800"
            >
              Retry
            </button>
          ) : null}
        </div>
      ) : status === "empty" || projects.length === 0 ? (
        <div
          data-testid="workspace-empty"
          className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center"
        >
          <h2 className="text-base font-semibold text-slate-900">
            No prototypes yet
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Create your first prototype document or import a captured HTML page
            to get started.
          </p>
        </div>
      ) : (
        <ul
          data-testid="workspace-project-list"
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          {projects.map((project) => (
            <li
              key={project.id}
              data-testid={`project-card-${project.id}`}
              data-tenant-id={project.tenantId}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-blue-300"
            >
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {project.title}
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  {project.nodeCount}{" "}
                  {project.nodeCount === 1 ? "node" : "nodes"} · Updated{" "}
                  {new Date(project.updatedAt).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                  })}
                </p>
                {project.sourceUrl ? (
                  <p className="mt-1 truncate text-xs text-slate-600">
                    Source: {project.sourceUrl}
                  </p>
                ) : null}
              </div>

              <div className="mt-5 flex items-center justify-end">
                <button
                  type="button"
                  data-testid={`open-project-${project.id}`}
                  onClick={() => onOpenProject?.(project.id)}
                  className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Open Editor
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
