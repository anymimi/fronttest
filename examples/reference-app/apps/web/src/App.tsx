import React, { useState } from "react";
import { EditorPage } from "./components/EditorPage";
import { LoginPage } from "./components/LoginPage";
import { TenantSwitcher } from "./components/TenantSwitcher";
import {
  WorkspacePanel,
  type WorkspacePanelState,
} from "./components/WorkspacePanel";
import { SAMPLE_CAPTURE_PAYLOAD } from "./data/mockCloudService";
import {
  WorkspaceStoreProvider,
  useWorkspaceStore,
} from "./store/workspaceStore";

function CloudAppShell(): React.ReactElement {
  const store = useWorkspaceStore();
  const [showWorkspaceImport, setShowWorkspaceImport] = useState(false);
  const [captureJson, setCaptureJson] = useState(() =>
    JSON.stringify(SAMPLE_CAPTURE_PAYLOAD, null, 2),
  );
  const [importError, setImportError] = useState<string | null>(null);

  if (!store.session || !store.activeTenantId || !store.activeTenant) {
    return <LoginPage onLogin={store.login} />;
  }

  const panelStatus: WorkspacePanelState =
    store.projectStatus === "loading" || store.projectStatus === "idle"
      ? "loading"
      : store.projectStatus === "error"
        ? "error"
        : store.projects.length === 0
          ? "empty"
          : "default";

  const handleWorkspaceImport = async (
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    setImportError(null);
    try {
      await store.importCaptureJson(captureJson);
      setShowWorkspaceImport(false);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : "Failed to import capture.",
      );
    }
  };

  return (
    <div
      data-testid="app-shell"
      data-active-tenant={store.activeTenantId}
      data-tenant-epoch={String(store.tenantEpoch)}
      className="min-h-screen bg-slate-50 text-slate-900"
    >
      <TenantSwitcher
        tenants={store.session.tenants}
        activeTenantId={store.activeTenantId}
        onSwitchTenant={(tenantId) => {
          setShowWorkspaceImport(false);
          void store.switchTenant(tenantId);
        }}
        onLogout={store.logout}
        userEmail={store.session.email}
      />

      {store.activeDocument ? (
        <EditorPage
          tenantId={store.activeTenantId}
          document={store.activeDocument}
          onBack={store.closeEditor}
          onChangeDocument={store.updateActiveDocument}
          onImportCapture={store.importCaptureJson}
        />
      ) : (
        <main>
          {showWorkspaceImport ? (
            <section
              aria-label="Import capture into workspace"
              className="mx-auto mt-6 max-w-6xl px-4 sm:px-6"
            >
              <form
                onSubmit={handleWorkspaceImport}
                className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="workspace-capture-input"
                    className="text-sm font-semibold text-slate-900"
                  >
                    Import Extension Capture JSON
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowWorkspaceImport(false)}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    Close
                  </button>
                </div>
                <textarea
                  id="workspace-capture-input"
                  data-testid="workspace-import-textarea"
                  rows={5}
                  value={captureJson}
                  onChange={(e) => setCaptureJson(e.target.value)}
                  className="block w-full rounded-lg border border-slate-300 bg-slate-50 p-2.5 font-mono text-xs text-slate-900"
                />
                {importError ? (
                  <p role="alert" className="text-xs text-red-800">
                    {importError}
                  </p>
                ) : null}
                <button
                  type="submit"
                  data-testid="workspace-import-submit"
                  className="rounded-lg bg-blue-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-blue-800"
                >
                  Validate &amp; Import
                </button>
              </form>
            </section>
          ) : null}

          <WorkspacePanel
            key={`${store.activeTenantId}:${store.tenantEpoch}`}
            tenantName={store.activeTenant.name}
            status={panelStatus}
            projects={store.projects}
            errorMessage={store.projectError}
            onRetry={() => void store.reloadProjects()}
            onCreateProject={async (title) => {
              await store.createProject(title);
            }}
            onOpenProject={store.openProject}
            onOpenCaptureImport={() => setShowWorkspaceImport((prev) => !prev)}
          />
        </main>
      )}
    </div>
  );
}

export function App(): React.ReactElement {
  return (
    <WorkspaceStoreProvider>
      <CloudAppShell />
    </WorkspaceStoreProvider>
  );
}
