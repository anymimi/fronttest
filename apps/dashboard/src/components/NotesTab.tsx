import { useEffect, useState } from "react";
import { api } from "../api";
import { useI18n } from "../i18n";
import type { RunDetailResponse } from "../types";

export function NotesTab({ detail, refresh }: { detail: RunDetailResponse; refresh: () => void }) {
  const { t } = useI18n();
  const [notes, setNotes] = useState(detail.notes);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setNotes(detail.notes), [detail.notes]);

  const save = async () => {
    setState("saving");
    setError(null);
    try {
      await api.saveNotes(detail.run.id, notes);
      setState("saved");
      refresh();
    } catch (err) {
      setState("error");
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900/40 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-bold text-slate-200">{t("notes.title")}</h3>
        <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-400">
          {t("notes.optional")}
        </span>
      </div>
      <p className="text-xs text-slate-500">{t("notes.description")}</p>
      <textarea
        data-testid="notes-input"
        value={notes}
        onChange={(e) => {
          setNotes(e.target.value);
          setState("idle");
        }}
        rows={8}
        maxLength={20000}
        placeholder={t("notes.placeholder")}
        className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
      />
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => void save()}
          disabled={state === "saving"}
          className="rounded-lg bg-sky-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60"
        >
          {state === "saving" ? t("common.saving") : t("common.save")}
        </button>
        {state === "saved" && <span className="text-xs text-emerald-300">{t("common.saved")}</span>}
        {error && (
          <span role="alert" className="text-xs text-rose-300">
            {error}
          </span>
        )}
      </div>
    </section>
  );
}
