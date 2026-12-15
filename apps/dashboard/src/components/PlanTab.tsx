import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useI18n } from "@/i18n";
import type { RunDetailResponse } from "@/types";

export function CodeBlock({
  title,
  code,
  testId,
}: {
  title: string;
  code: string;
  testId?: string;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Card className="overflow-hidden" data-testid={testId}>
      <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/50 px-4 py-2">
        <h3 className="font-mono text-xs font-semibold text-foreground">{title}</h3>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void copy()}
          className="h-7 gap-1.5 px-2.5 text-[11px]"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>{t("common.copied")}</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>{t("common.copy")}</span>
            </>
          )}
        </Button>
      </div>
      <pre className="max-h-[32rem] overflow-auto bg-muted/25 p-4 font-mono text-[12px] leading-relaxed text-foreground">
        {code}
      </pre>
    </Card>
  );
}

export function PlanTab({ detail }: { detail: RunDetailResponse }) {
  const { t } = useI18n();
  const plan = detail.plan;
  if (!plan) {
    return (
      <Card className="py-10 text-center text-sm text-muted-foreground">{t("plan.empty")}</Card>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label={t("plan.framework")} value={plan.framework ?? "—"} />
        <Stat label={t("plan.routes")} value={String(plan.routes.length)} />
        <Stat label={t("plan.apis")} value={String(plan.apiEndpoints.length)} />
      </div>

      {plan.routes.length > 0 && (
        <Card>
          <CardHeader className="pb-2.5">
            <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("plan.routes")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-wrap gap-1.5">
              {plan.routes.map((r) => (
                <li key={r}>
                  <Badge variant="secondary" className="font-mono text-[11px] font-normal">
                    {r}
                  </Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <p className="text-xs text-muted-foreground">{t("plan.copyHint")}</p>
      {plan.markdown && <CodeBlock title="plan.md" code={plan.markdown} testId="plan-markdown" />}
      {plan.spec && <CodeBlock title="generated.spec.ts" code={plan.spec} testId="plan-spec" />}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card className="p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 truncate font-mono text-lg font-bold text-foreground">{value}</p>
    </Card>
  );
}
