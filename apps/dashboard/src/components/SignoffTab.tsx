import { FormEvent, useEffect, useMemo, useState } from "react";
import type {
  AcceptanceDoc,
  ChecklistItem,
  SignoffPayload,
  SignoffResponse,
} from "../types";

interface SignoffTabProps {
  projectDir: string;
  docs: AcceptanceDoc[];
  defaultChecklist: ChecklistItem[];
}

export function SignoffTab({ projectDir, docs, defaultChecklist }: SignoffTabProps) {
  const batchDocs = useMemo(() => docs.filter((d) => d.kind === "batch"), [docs]);
  const allDocs = useMemo(
    () => (batchDocs.length > 0 ? [...batchDocs, ...docs.filter((d) => d.kind !== "batch")] : docs),
    [batchDocs, docs],
  );

  const [selectedDocId, setSelectedDocId] = useState<string>(allDocs[0]?.id ?? "");
  const [checklist, setChecklist] = useState<ChecklistItem[]>(() =>
    defaultChecklist.map((item) => ({ ...item })),
  );
  const [reviewer, setReviewer] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SignoffResponse | null>(null);
  const [copied, setCopied] = useState(false);

  // Sync when switching project
  useEffect(() => {
    setSelectedDocId(allDocs[0]?.id ?? "");
    setChecklist(defaultChecklist.map((item) => ({ ...item })));
    setResult(null);
    setError(null);
  }, [projectDir, defaultChecklist, allDocs]);

  const activeDoc = useMemo(
    () => allDocs.find((d) => d.id === selectedDocId) ?? allDocs[0] ?? null,
    [allDocs, selectedDocId],
  );

  const checkedCount = useMemo(
    () => checklist.filter((item) => item.checked).length,
    [checklist],
  );
  const totalCount = checklist.length;
  const progressPct = totalCount > 0 ? Math.round((checkedCount / totalCount) * 100) : 0;

  const toggleItem = (id: string) => {
    setChecklist((prev) =>
      prev.map((item) => (item.id === id ? { ...item, checked: !item.checked } : item)),
    );
  };

  const setAllChecked = (checked: boolean) => {
    setChecklist((prev) => prev.map((item) => ({ ...item, checked })));
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setCopied(false);

    const trimmedReviewer = reviewer.trim();
    if (!trimmedReviewer) {
      setError("請填寫審查人名稱後再儲存簽核報告。");
      return;
    }

    const batchId = activeDoc?.id || "batch-default";
    const payload: SignoffPayload = {
      batchId,
      reviewer: trimmedReviewer,
      checklist,
      notes: notes.trim(),
      projectDir,
    };

    setSubmitting(true);
    try {
      const res = await fetch("/api/signoff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
        throw new Error(errBody.message ?? errBody.error ?? `儲存失敗（HTTP ${res.status}）`);
      }

      const data = (await res.json()) as SignoffResponse;
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyMarkdown = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError("無法存取剪貼簿，請直接從下方預覽框複製 Markdown。");
    }
  };

  return (
    <div className="space-y-4">
      <div
        role="note"
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-xs text-sky-100"
      >
        <div className="space-y-0.5">
          <p className="font-semibold text-sky-200">
            選用步驟（可跳過）：人工審核非必填
          </p>
          <p className="text-sky-100/80">
            人工審核為選用步驟，無需人工即可完整執行自動化測試。僅在團隊需要留存正式發版簽核紀錄時使用此頁。
          </p>
        </div>
        <span className="rounded-full border border-sky-400/40 bg-sky-500/20 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-sky-200">
          Optional
        </span>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
      {/* Left: docs/batches/*.md Viewer */}
      <section
        aria-label="批次驗收文件"
        className="flex flex-col rounded-xl border border-slate-800 bg-slate-900/80 lg:col-span-6"
      >
        <div className="border-b border-slate-800 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-100">批次驗收條件文件</h2>
            <span className="font-mono text-xs text-slate-400">
              {allDocs.length} 份文件
            </span>
          </div>

          {allDocs.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="切換批次文件">
              {allDocs.map((doc) => {
                const active = activeDoc?.id === doc.id;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedDocId(doc.id)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      active
                        ? "border-sky-400 bg-sky-500/20 text-sky-200"
                        : "border-slate-700 bg-slate-950/70 text-slate-300 hover:border-slate-600 hover:text-slate-100"
                    }`}
                  >
                    {doc.title}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-auto p-4">
          {!activeDoc ? (
            <div className="py-12 text-center text-sm text-slate-400">
              尚未偵測到 `docs/batches/*.md` 或 `docs/ACCEPTANCE_TEMPLATE.md`。
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <span className="font-mono">{activeDoc.relativePath}</span>
                <span>更新於 {new Date(activeDoc.modifiedAt).toLocaleString("zh-Hant-TW")}</span>
              </div>
              <pre className="max-h-[640px] overflow-auto whitespace-pre-wrap rounded-lg border border-slate-800 bg-slate-950 p-4 font-sans text-xs leading-relaxed text-slate-200">
                {activeDoc.content}
              </pre>
            </div>
          )}
        </div>
      </section>

      {/* Right: Interactive 8-Item Sign-off Checklist & Export */}
      <section
        aria-label="互動式簽核清單"
        className="rounded-xl border border-slate-800 bg-slate-900/80 p-5 lg:col-span-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">選用檢核清單（可跳過）</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              批次目標：
              <span className="ml-1 font-mono text-sky-300">
                {activeDoc?.id ?? "batch-default"}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAllChecked(true)}
              className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-slate-600 hover:text-slate-100"
            >
              全部勾選
            </button>
            <button
              type="button"
              onClick={() => setAllChecked(false)}
              className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-400 hover:border-slate-600 hover:text-slate-200"
            >
              重設
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="mt-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-300">
              簽核進度：{checkedCount} / {totalCount} 項
            </span>
            <span
              className={`font-mono font-semibold ${
                checkedCount === totalCount && totalCount > 0
                  ? "text-emerald-300"
                  : "text-sky-300"
              }`}
            >
              {progressPct}%
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full rounded-full transition-all ${
                checkedCount === totalCount && totalCount > 0
                  ? "bg-emerald-500"
                  : "bg-sky-500"
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          {/* Checklist items */}
          <div className="space-y-2">
            {checklist.map((item, idx) => (
              <label
                key={item.id}
                className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition ${
                  item.checked
                    ? "border-emerald-500/40 bg-emerald-500/10"
                    : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
                }`}
              >
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={() => toggleItem(item.id)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-800 text-emerald-500 focus:ring-emerald-500"
                />
                <span className="text-xs leading-relaxed text-slate-200">
                  <span className="mr-1.5 font-mono text-slate-400">#{idx + 1}</span>
                  {item.label}
                </span>
              </label>
            ))}
          </div>

          {/* Reviewer */}
          <div>
            <label htmlFor="signoff-reviewer" className="mb-1.5 block text-xs font-medium text-slate-300">
              審查人名稱 <span className="text-rose-400">*</span>
            </label>
            <input
              id="signoff-reviewer"
              type="text"
              value={reviewer}
              onChange={(e) => setReviewer(e.target.value)}
              placeholder="例如：Rich / QA Lead"
              required
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          {/* Notes */}
          <div>
            <label htmlFor="signoff-notes" className="mb-1.5 block text-xs font-medium text-slate-300">
              審查備註（選填）
            </label>
            <textarea
              id="signoff-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="記錄本次批次驗收觀察、已知限制或後續追蹤事項..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? "儲存中..." : "儲存並匯出簽核報告"}
          </button>
        </form>

        {/* Export Result */}
        {result && (
          <div className="mt-5 space-y-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-emerald-300">簽核報告已儲存！</p>
                <p className="mt-0.5 break-all font-mono text-[11px] text-slate-200">
                  {result.filePath}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyMarkdown()}
                className="shrink-0 rounded-lg border border-emerald-400/50 bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/30"
              >
                {copied ? "✓ 已複製 Markdown" : "複製 Markdown"}
              </button>
            </div>
            <pre className="max-h-52 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-slate-200">
              {result.markdown}
            </pre>
          </div>
        )}
      </section>
    </div>
    </div>
  );
}
