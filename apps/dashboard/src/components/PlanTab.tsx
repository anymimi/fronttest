import { useState } from "react";
import { useI18n } from "../i18n";
import type { RunDetailResponse } from "../types";

export function CodeBlock({ title, code, testId }: { title: string; code: string; testId?: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-800" data-testid={testId}>
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/80 px-4 py-2">
        <h3 className="font-mono text-xs font-semibold text-slate-300">{title}</h3>
        <button
          type="button"
          onClick={() => void copy()}
          className="rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-sky-500/60"
        >
          {copied ? t("common.copied") : t("common.copy")}
        </button>
      </div>
      <pre className="max-h-[32rem] overflow-auto bg-slate-950 p-4 font-mono text-[12px] leading-relaxed text-slate-200">
        {code}
      </pre>
    </section>
  );
}

export function PlanTab({ detail }: { detail: RunDetailResponse }) {
  const { t } = useI18n();
  const plan = detail.plan;
  if (!plan) {
    return <p className="py-8 text-center text-sm text-slate-400">{t("plan.empty")}</p>;
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label={t("plan.framework")} value={plan.framework ?? "—"} />
        <Stat label={t("plan.routes")} value={String(plan.routes.length)} />
        <Stat label={t("plan.apis")} value={String(plan.apiEndpoints.length)} />
      </div>
      {plan.routes.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4">
          <h3 className="text-xs font-bold text-slate-300">{t("plan.routes")}</h3>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {plan.routes.map((r) => (
              <li key={r} className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-200">
                {r}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-slate-500">{t("plan.copyHint")}</p>
      {plan.markdown && <CodeBlock title="plan.md" code={plan.markdown} testId="plan-markdown" />}
      {plan.spec && <CodeBlock title="generated.spec.ts" code={plan.spec} testId="plan-spec" />}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-1 truncate font-mono text-lg font-bold text-slate-100">{value}</p>
    </div>
  );
}
