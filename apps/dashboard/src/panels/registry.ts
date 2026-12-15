import type { ReactNode } from "react";
import type { RunDetailResponse } from "../types";

/**
 * Modular panel registry.
 *
 * Two extension points exist:
 *  - `appPanels`: top-level navigation panels (Runs, Assistant, Settings).
 *  - `runDetailTabs`: tabs inside a run detail view (Summary, Issues, Pages, Screenshots, Plan, Diff, Notes).
 *
 * Extensions call `appPanels.register({...})` / `runDetailTabs.register({...})`
 * from a module imported in `panels/index.ts`. Labels are i18n keys, never raw strings.
 */

export interface Route {
  panel: string;
  runId?: string;
  tab?: string;
  issueId?: string;
}

export interface AppPanelContext {
  route: Route;
  navigate: (route: Route) => void;
}

export interface AppPanel {
  id: string;
  /** i18n key for the navigation label */
  labelKey: string;
  order: number;
  /** Hidden panels are routable but not shown in primary navigation. */
  hidden?: boolean;
  render: (ctx: AppPanelContext) => ReactNode;
}

export interface RunTabContext {
  detail: RunDetailResponse;
  refresh: () => void;
  navigate: (route: Route) => void;
  focusIssueId?: string;
}

export interface RunDetailTab {
  id: string;
  labelKey: string;
  order: number;
  isAvailable?: (detail: RunDetailResponse) => boolean;
  badge?: (detail: RunDetailResponse) => string | undefined;
  render: (ctx: RunTabContext) => ReactNode;
}

export interface Registry<T extends { id: string; order: number }> {
  register: (item: T) => () => void;
  unregister: (id: string) => void;
  list: () => T[];
  get: (id: string) => T | undefined;
}

export function createRegistry<T extends { id: string; order: number }>(): Registry<T> {
  const items = new Map<string, T>();
  return {
    register(item) {
      items.set(item.id, item);
      return () => {
        if (items.get(item.id) === item) items.delete(item.id);
      };
    },
    unregister(id) {
      items.delete(id);
    },
    list() {
      return [...items.values()].sort((a, b) => a.order - b.order);
    },
    get(id) {
      return items.get(id);
    },
  };
}

export const appPanels = createRegistry<AppPanel>();
export const runDetailTabs = createRegistry<RunDetailTab>();

export function parseHash(hash: string): Route {
  const cleaned = hash.replace(/^#\/?/, "");
  const [pathPart = "", queryPart = ""] = cleaned.split("?");
  const params = new URLSearchParams(queryPart);
  const issueId = params.get("issue") || undefined;

  const parts = pathPart
    .split("/")
    .filter(Boolean)
    .map((p) => {
      try {
        return decodeURIComponent(p);
      } catch {
        return p;
      }
    });

  if (parts.length === 0) return { panel: "runs" };
  const [panel, runId, tab] = parts;
  if (panel === "runs") {
    return { panel: "runs", runId, tab, issueId };
  }
  if (panel === "assistant") {
    return { panel: "assistant", runId: runId ?? (params.get("run") || undefined) };
  }
  return { panel: panel ?? "runs" };
}

export function routeToHash(route: Route): string {
  const segments = [route.panel];
  if (route.runId) segments.push(route.runId);
  if (route.panel === "runs" && route.runId && route.tab) segments.push(route.tab);
  const base = `#/${segments.map(encodeURIComponent).join("/")}`;
  if (route.panel === "runs" && route.runId && route.issueId) {
    return `${base}?issue=${encodeURIComponent(route.issueId)}`;
  }
  return base;
}
