import { Check, Loader2, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/i18n";
import type { RunDetailResponse } from "@/types";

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
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-sm font-semibold">{t("notes.title")}</CardTitle>
          <Badge variant="secondary" className="rounded-full text-[11px] font-normal">
            {t("notes.optional")}
          </Badge>
        </div>
        <CardDescription className="text-xs leading-relaxed">{t("notes.description")}</CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        <Textarea
          data-testid="notes-input"
          value={notes}
          onChange={(e) => {
            setNotes(e.target.value);
            setState("idle");
          }}
          rows={8}
          maxLength={20000}
          placeholder={t("notes.placeholder")}
          className="min-h-[180px] resize-y text-sm"
        />

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            size="sm"
            onClick={() => void save()}
            disabled={state === "saving"}
            className="gap-1.5"
          >
            {state === "saving" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span>{state === "saving" ? t("common.saving") : t("common.save")}</span>
          </Button>

          {state === "saved" && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <Check className="h-3.5 w-3.5" />
              {t("common.saved")}
            </span>
          )}
          {error && (
            <span role="alert" className="text-xs font-medium text-destructive">
              {error}
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
