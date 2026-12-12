import { useMemo, useState } from "react";

interface ApiContractTabProps {
  openapi: Record<string, unknown> | null;
}

interface ParsedEndpoint {
  id: string;
  method: string;
  path: string;
  summary: string;
  operationId: string;
  description: string;
  tags: string[];
  parameters: unknown[];
  requestBody: unknown;
  responses: Record<string, unknown>;
}

const HTTP_METHODS = ["get", "post", "put", "patch", "delete", "options", "head"] as const;

function methodBadgeClass(method: string): string {
  switch (method.toUpperCase()) {
    case "GET":
      return "bg-sky-500/15 text-sky-300 border-sky-500/40";
    case "POST":
      return "bg-emerald-500/15 text-emerald-300 border-emerald-500/40";
    case "PUT":
    case "PATCH":
      return "bg-amber-500/15 text-amber-300 border-amber-500/40";
    case "DELETE":
      return "bg-rose-500/15 text-rose-300 border-rose-500/40";
    default:
      return "bg-slate-700/60 text-slate-200 border-slate-600";
  }
}

function statusBadgeClass(code: string): string {
  if (code.startsWith("2")) {
    return "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";
  }
  if (code.startsWith("4")) {
    return "bg-amber-500/15 text-amber-300 border-amber-500/30";
  }
  if (code.startsWith("5")) {
    return "bg-rose-500/15 text-rose-300 border-rose-500/30";
  }
  return "bg-slate-800 text-slate-300 border-slate-700";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveSchemaRefs(
  node: unknown,
  root: Record<string, unknown>,
  visited = new Set<string>(),
): unknown {
  if (Array.isArray(node)) {
    return node.map((item) => resolveSchemaRefs(item, root, visited));
  }
  if (!isRecord(node)) {
    return node;
  }

  const ref = node["$ref"];
  if (typeof ref === "string" && ref.startsWith("#/")) {
    if (visited.has(ref)) {
      return { $ref: ref, _circular: true };
    }
    const segments = ref.slice(2).split("/");
    let current: unknown = root;
    for (const seg of segments) {
      if (isRecord(current) && seg in current) {
        current = current[seg];
      } else {
        return node;
      }
    }
    const nextVisited = new Set(visited);
    nextVisited.add(ref);
    return resolveSchemaRefs(current, root, nextVisited);
  }

  const resolved: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(node)) {
    resolved[key] = resolveSchemaRefs(val, root, visited);
  }
  return resolved;
}

function extractJsonSchema(container: unknown): unknown {
  if (!isRecord(container)) return null;
  const content = container["content"];
  if (!isRecord(content)) return null;
  const appJson = content["application/json"];
  if (isRecord(appJson) && "schema" in appJson) {
    return appJson["schema"];
  }
  const firstMedia = Object.values(content)[0];
  if (isRecord(firstMedia) && "schema" in firstMedia) {
    return firstMedia["schema"];
  }
  return null;
}

export function ApiContractTab({ openapi }: ApiContractTabProps) {
  const [search, setSearch] = useState("");
  const [methodFilter, setMethodFilter] = useState<string>("ALL");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [resolveRefs, setResolveRefs] = useState(true);

  const info = useMemo(() => {
    if (!openapi || !isRecord(openapi["info"])) {
      return { title: "OpenAPI 契約", version: "-", description: "", specVersion: "" };
    }
    const rawInfo = openapi["info"];
    return {
      title: typeof rawInfo["title"] === "string" ? rawInfo["title"] : "OpenAPI 契約",
      version: typeof rawInfo["version"] === "string" ? rawInfo["version"] : "-",
      description: typeof rawInfo["description"] === "string" ? rawInfo["description"] : "",
      specVersion: typeof openapi["openapi"] === "string" ? openapi["openapi"] : "3.1.0",
    };
  }, [openapi]);

  const endpoints = useMemo<ParsedEndpoint[]>(() => {
    if (!openapi || !isRecord(openapi["paths"])) return [];
    const list: ParsedEndpoint[] = [];
    for (const [pathKey, pathItem] of Object.entries(openapi["paths"])) {
      if (!isRecord(pathItem)) continue;
      for (const method of HTTP_METHODS) {
        const op = pathItem[method];
        if (!isRecord(op)) continue;
        const summary =
          typeof op["summary"] === "string"
            ? op["summary"]
            : typeof op["description"] === "string"
              ? op["description"]
              : typeof op["operationId"] === "string"
                ? op["operationId"]
                : "";
        list.push({
          id: `${method.toUpperCase()} ${pathKey}`,
          method: method.toUpperCase(),
          path: pathKey,
          summary,
          operationId: typeof op["operationId"] === "string" ? op["operationId"] : "",
          description: typeof op["description"] === "string" ? op["description"] : "",
          tags: Array.isArray(op["tags"])
            ? op["tags"].filter((t): t is string => typeof t === "string")
            : [],
          parameters: Array.isArray(op["parameters"]) ? op["parameters"] : [],
          requestBody: op["requestBody"] ?? null,
          responses: isRecord(op["responses"]) ? op["responses"] : {},
        });
      }
    }
    return list;
  }, [openapi]);

  const filteredEndpoints = useMemo(() => {
    const q = search.trim().toLowerCase();
    return endpoints.filter((ep) => {
      if (methodFilter !== "ALL" && ep.method !== methodFilter) return false;
      if (!q) return true;
      return (
        ep.path.toLowerCase().includes(q) ||
        ep.summary.toLowerCase().includes(q) ||
        ep.operationId.toLowerCase().includes(q) ||
        ep.method.toLowerCase().includes(q)
      );
    });
  }, [endpoints, methodFilter, search]);

  if (!openapi) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-10 text-center">
        <p className="text-base font-medium text-slate-200">
          尚未偵測到 OpenAPI 3.1 契約檔（packages/api/openapi.json）
        </p>
        <p className="mt-2 text-sm text-slate-400">
          請確認目前專案路徑包含 OpenAPI 規格檔，或先執行建置腳本產生契約檔案。
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header card */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-800 bg-slate-900/80 p-5 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-semibold text-slate-100">{info.title}</h2>
            <span className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-mono text-xs text-sky-300">
              OpenAPI {info.specVersion}
            </span>
            <span className="rounded-md border border-slate-700 bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-300">
              v{info.version}
            </span>
            <span className="rounded-md border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
              共 {endpoints.length} 個端點
            </span>
          </div>
          {info.description && (
            <p className="mt-1.5 text-sm text-slate-400">{info.description}</p>
          )}
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-300">
          <input
            type="checkbox"
            checked={resolveRefs}
            onChange={(e) => setResolveRefs(e.target.checked)}
            className="h-4 w-4 rounded border-slate-600 bg-slate-800 text-sky-500 focus:ring-sky-500"
          />
          展開 $ref Schema 定義
        </label>
      </div>

      {/* Filter bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="HTTP Method 篩選">
          {["ALL", "GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => {
            const active = methodFilter === m;
            return (
              <button
                key={m}
                type="button"
                onClick={() => setMethodFilter(m)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "border-sky-400 bg-sky-500/20 text-sky-200"
                    : "border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                }`}
              >
                {m === "ALL" ? "全部" : m}
              </button>
            );
          })}
        </div>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="搜尋路徑、operationId 或摘要..."
          aria-label="搜尋 API 端點"
          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none sm:w-72"
        />
      </div>

      {/* Endpoints list */}
      <div className="space-y-3">
        {filteredEndpoints.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center text-sm text-slate-400">
            沒有符合條件的 API 端點。
          </div>
        ) : (
          filteredEndpoints.map((ep) => {
            const isExpanded = expandedId === ep.id;
            const statusCodes = Object.keys(ep.responses);
            const rawReqSchema = extractJsonSchema(ep.requestBody);
            const displayReqSchema =
              rawReqSchema && resolveRefs
                ? resolveSchemaRefs(rawReqSchema, openapi)
                : rawReqSchema;

            return (
              <div
                key={ep.id}
                className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/80 transition hover:border-slate-700"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : ep.id)}
                  aria-expanded={isExpanded}
                  className="flex w-full flex-col gap-2 px-4 py-3.5 text-left sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-3">
                    <span
                      className={`inline-flex w-16 shrink-0 justify-center rounded-md border px-2 py-0.5 font-mono text-xs font-bold ${methodBadgeClass(ep.method)}`}
                    >
                      {ep.method}
                    </span>
                    <span className="truncate font-mono text-sm font-semibold text-slate-100">
                      {ep.path}
                    </span>
                    {ep.summary && (
                      <span className="truncate text-sm text-slate-400">{ep.summary}</span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <div className="flex flex-wrap gap-1">
                      {statusCodes.map((code) => (
                        <span
                          key={code}
                          className={`rounded border px-1.5 py-0.5 font-mono text-[11px] font-medium ${statusBadgeClass(code)}`}
                        >
                          {code}
                        </span>
                      ))}
                    </div>
                    <span className="ml-1 text-xs text-slate-400" aria-hidden="true">
                      {isExpanded ? "▲" : "▼"}
                    </span>
                  </div>
                </button>

                {isExpanded && (
                  <div className="space-y-4 border-t border-slate-800 bg-slate-950/70 p-4">
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                      {ep.operationId && (
                        <span>
                          Operation ID：
                          <code className="ml-1 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-slate-200">
                            {ep.operationId}
                          </code>
                        </span>
                      )}
                      {ep.description && ep.description !== ep.summary && (
                        <span>{ep.description}</span>
                      )}
                    </div>

                    {ep.parameters.length > 0 && (
                      <div>
                        <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300">
                          Parameters
                        </h4>
                        <pre className="max-h-60 overflow-auto rounded-lg border border-slate-800 bg-slate-900 p-3 font-mono text-xs text-slate-200">
                          {JSON.stringify(
                            resolveRefs
                              ? resolveSchemaRefs(ep.parameters, openapi)
                              : ep.parameters,
                            null,
                            2,
                          )}
                        </pre>
                      </div>
                    )}

                    {displayReqSchema !== null && displayReqSchema !== undefined && (
                      <div>
                        <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-300">
                          Request Body JSON Schema
                        </h4>
                        <pre className="max-h-80 overflow-auto rounded-lg border border-slate-800 bg-slate-900 p-3 font-mono text-xs text-slate-200">
                          {JSON.stringify(displayReqSchema, null, 2)}
                        </pre>
                      </div>
                    )}

                    <div>
                      <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-sky-300">
                        Responses
                      </h4>
                      <div className="space-y-3">
                        {Object.entries(ep.responses).map(([code, respObj]) => {
                          const respDesc =
                            isRecord(respObj) && typeof respObj["description"] === "string"
                              ? respObj["description"]
                              : "";
                          const rawRespSchema = extractJsonSchema(respObj);
                          const displayRespSchema =
                            rawRespSchema && resolveRefs
                              ? resolveSchemaRefs(rawRespSchema, openapi)
                              : rawRespSchema;

                          return (
                            <div
                              key={code}
                              className="rounded-lg border border-slate-800 bg-slate-900/70 p-3"
                            >
                              <div className="mb-2 flex items-center gap-2">
                                <span
                                  className={`rounded border px-2 py-0.5 font-mono text-xs font-semibold ${statusBadgeClass(code)}`}
                                >
                                  {code}
                                </span>
                                <span className="text-xs text-slate-300">{respDesc}</span>
                              </div>
                              {displayRespSchema !== null && displayRespSchema !== undefined ? (
                                <pre className="max-h-72 overflow-auto rounded border border-slate-800/80 bg-slate-950 p-2.5 font-mono text-xs text-slate-200">
                                  {JSON.stringify(displayRespSchema, null, 2)}
                                </pre>
                              ) : (
                                <p className="text-xs text-slate-500">無 JSON Response Schema</p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
