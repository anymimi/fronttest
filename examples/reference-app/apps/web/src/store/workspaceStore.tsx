import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { PrototypeDocument } from "@front-test/core";
import { getCloudApiClient } from "../data/cloudApiClient";
import {
  createTenantProject,
  fetchTenantProjects,
  importCaptureToTenant,
  saveTenantDocument,
  signInUser,
  type ProjectSummary,
  type TenantInfo,
  type UserSession,
} from "../data/mockCloudService";

export type LoadStatus = "idle" | "loading" | "ready" | "error";

interface WorkspaceStoreValue {
  session: UserSession | null;
  activeTenantId: string | null;
  activeTenant: TenantInfo | null;
  tenantEpoch: number;
  projects: ProjectSummary[];
  projectStatus: LoadStatus;
  projectError: string | null;
  activeProjectId: string | null;
  activeDocument: PrototypeDocument | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  switchTenant: (tenantId: string) => Promise<void>;
  reloadProjects: () => Promise<void>;
  createProject: (title: string) => Promise<PrototypeDocument>;
  openProject: (projectId: string) => void;
  closeEditor: () => void;
  updateActiveDocument: (doc: PrototypeDocument) => void;
  importCaptureJson: (rawJson: string) => Promise<PrototypeDocument>;
}

const WorkspaceStoreContext = createContext<WorkspaceStoreValue | null>(null);

function updateBrowserUrl(path: string, tenantId?: string | null): void {
  const url = new URL(window.location.href);
  url.pathname = path;
  if (tenantId) {
    url.searchParams.set("tenant", tenantId);
  } else {
    url.searchParams.delete("tenant");
  }
  window.history.replaceState(null, "", url.toString());
}

export function WorkspaceStoreProvider({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const [session, setSession] = useState<UserSession | null>(null);
  const [activeTenantId, setActiveTenantId] = useState<string | null>(null);
  const [tenantEpoch, setTenantEpoch] = useState<number>(0);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectStatus, setProjectStatus] = useState<LoadStatus>("idle");
  const [projectError, setProjectError] = useState<string | null>(null);
  const [documentCache, setDocumentCache] = useState<
    Record<string, PrototypeDocument>
  >({});
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);

  const requestSeqRef = useRef<number>(0);

  /**
   * Synchronously wipes all tenant-scoped frontend state & caches.
   * Prevents any transient or residual cross-tenant data leakage.
   */
  const clearTenantState = useCallback(() => {
    setProjects([]);
    setDocumentCache({});
    setActiveProjectId(null);
    setProjectError(null);
    setTenantEpoch((prev) => prev + 1);
  }, []);

  const loadTenantData = useCallback(async (tenantId: string) => {
    const seq = ++requestSeqRef.current;
    setProjectStatus("loading");
    setProjectError(null);

    try {
      const apiClient = getCloudApiClient();
      const result = apiClient
        ? await apiClient.listProjects()
        : await fetchTenantProjects(tenantId);
      if (seq !== requestSeqRef.current) {
        return;
      }
      const nextCache: Record<string, PrototypeDocument> = {};
      for (const doc of result.documents) {
        nextCache[doc.id] = doc;
      }
      setProjects(result.projects);
      setDocumentCache(nextCache);
      setProjectStatus("ready");
    } catch (err) {
      if (seq !== requestSeqRef.current) {
        return;
      }
      setProjects([]);
      setDocumentCache({});
      setProjectStatus("error");
      setProjectError(
        err instanceof Error ? err.message : "Failed to load tenant projects.",
      );
    }
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const apiClient = getCloudApiClient();
      const nextSession = apiClient
        ? (await apiClient.login({ email })).session
        : await signInUser(email, password);
      const defaultTenant = nextSession.tenants[0]?.id ?? null;
      clearTenantState();
      setSession(nextSession);
      setActiveTenantId(defaultTenant);
      if (defaultTenant) {
        updateBrowserUrl("/workspace", defaultTenant);
        await loadTenantData(defaultTenant);
      }
    },
    [clearTenantState, loadTenantData],
  );

  const logout = useCallback(() => {
    requestSeqRef.current += 1;
    getCloudApiClient()?.clearSession();
    clearTenantState();
    setSession(null);
    setActiveTenantId(null);
    setProjectStatus("idle");
    updateBrowserUrl("/login", null);
  }, [clearTenantState]);

  const switchTenant = useCallback(
    async (nextTenantId: string) => {
      if (!session || nextTenantId === activeTenantId) return;
      // Invalidate any in-flight fetch and wipe all cached state BEFORE fetching
      requestSeqRef.current += 1;
      clearTenantState();
      setActiveTenantId(nextTenantId);
      updateBrowserUrl("/workspace", nextTenantId);
      const apiClient = getCloudApiClient();
      if (apiClient) {
        const nextRole = session.tenants.find((t) => t.id === nextTenantId)?.role;
        await apiClient.switchTenant(nextTenantId, nextRole);
      }
      await loadTenantData(nextTenantId);
    },
    [activeTenantId, clearTenantState, loadTenantData, session],
  );

  const reloadProjects = useCallback(async () => {
    if (!activeTenantId) return;
    await loadTenantData(activeTenantId);
  }, [activeTenantId, loadTenantData]);

  const createProject = useCallback(
    async (title: string): Promise<PrototypeDocument> => {
      if (!activeTenantId) {
        throw new Error("No active tenant selected.");
      }
      const apiClient = getCloudApiClient();
      const { summary, document } = apiClient
        ? await apiClient.createProject(title)
        : await createTenantProject(activeTenantId, title);
      setProjects((prev) => [summary, ...prev]);
      setDocumentCache((prev) => ({ ...prev, [document.id]: document }));
      setActiveProjectId(document.id);
      updateBrowserUrl(`/editor/${document.id}`, activeTenantId);
      return document;
    },
    [activeTenantId],
  );

  const openProject = useCallback(
    (projectId: string) => {
      if (!activeTenantId) return;
      setActiveProjectId(projectId);
      updateBrowserUrl(`/editor/${projectId}`, activeTenantId);
    },
    [activeTenantId],
  );

  const closeEditor = useCallback(() => {
    setActiveProjectId(null);
    if (activeTenantId) {
      updateBrowserUrl("/workspace", activeTenantId);
    }
  }, [activeTenantId]);

  const updateActiveDocument = useCallback(
    (doc: PrototypeDocument) => {
      if (!activeTenantId) return;
      setDocumentCache((prev) => ({ ...prev, [doc.id]: doc }));
      setProjects((prev) =>
        prev.map((item) =>
          item.id === doc.id
            ? {
                ...item,
                title: doc.title,
                updatedAt: doc.updatedAt,
                nodeCount: doc.nodes.length,
              }
            : item,
        ),
      );
      void saveTenantDocument(activeTenantId, doc);
    },
    [activeTenantId],
  );

  const importCaptureJson = useCallback(
    async (rawJson: string): Promise<PrototypeDocument> => {
      if (!activeTenantId) {
        throw new Error("No active tenant selected.");
      }
      const apiClient = getCloudApiClient();
      if (apiClient) {
        let targetProjectId = activeProjectId;
        let baseSummary: ProjectSummary | null = null;
        if (!targetProjectId) {
          const created = await apiClient.createProject("Captured Prototype");
          targetProjectId = created.document.id;
          baseSummary = created.summary;
        }
        const { document } = await apiClient.importCapture(
          targetProjectId,
          rawJson,
        );
        const summary: ProjectSummary = baseSummary ?? {
          id: document.id,
          tenantId: activeTenantId,
          title: document.title,
          updatedAt: document.updatedAt,
          nodeCount: document.nodes.length,
          sourceUrl: document.sourceUrl,
        };
        setProjects((prev) => [
          summary,
          ...prev.filter((item) => item.id !== summary.id),
        ]);
        setDocumentCache((prev) => ({ ...prev, [document.id]: document }));
        setActiveProjectId(document.id);
        updateBrowserUrl(`/editor/${document.id}`, activeTenantId);
        return document;
      }

      const { summary, document } = await importCaptureToTenant(
        activeTenantId,
        rawJson,
      );
      setProjects((prev) => [
        summary,
        ...prev.filter((item) => item.id !== summary.id),
      ]);
      setDocumentCache((prev) => ({ ...prev, [document.id]: document }));
      setActiveProjectId(document.id);
      updateBrowserUrl(`/editor/${document.id}`, activeTenantId);
      return document;
    },
    [activeProjectId, activeTenantId],
  );

  useEffect(() => {
    if (!session && window.location.pathname !== "/login") {
      updateBrowserUrl("/login", null);
    }
  }, [session]);

  const activeTenant = useMemo(
    () => session?.tenants.find((t) => t.id === activeTenantId) ?? null,
    [activeTenantId, session],
  );

  const activeDocument = activeProjectId
    ? (documentCache[activeProjectId] ?? null)
    : null;

  const value = useMemo<WorkspaceStoreValue>(
    () => ({
      session,
      activeTenantId,
      activeTenant,
      tenantEpoch,
      projects,
      projectStatus,
      projectError,
      activeProjectId,
      activeDocument,
      login,
      logout,
      switchTenant,
      reloadProjects,
      createProject,
      openProject,
      closeEditor,
      updateActiveDocument,
      importCaptureJson,
    }),
    [
      activeDocument,
      activeProjectId,
      activeTenant,
      activeTenantId,
      closeEditor,
      createProject,
      importCaptureJson,
      login,
      logout,
      openProject,
      projectError,
      projectStatus,
      projects,
      reloadProjects,
      session,
      switchTenant,
      tenantEpoch,
      updateActiveDocument,
    ],
  );

  return (
    <WorkspaceStoreContext.Provider value={value}>
      {children}
    </WorkspaceStoreContext.Provider>
  );
}

export function useWorkspaceStore(): WorkspaceStoreValue {
  const ctx = useContext(WorkspaceStoreContext);
  if (!ctx) {
    throw new Error(
      "useWorkspaceStore must be used within WorkspaceStoreProvider",
    );
  }
  return ctx;
}
