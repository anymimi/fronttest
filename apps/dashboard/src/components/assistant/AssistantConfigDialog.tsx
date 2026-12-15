import { CheckCircle2, KeyRound, ShieldAlert, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { useAssistant } from "@/context/AssistantContext";
import { useI18n } from "@/i18n";
import { ASSISTANT_PROVIDERS } from "@/types";

interface ProviderDefaults {
  model: string;
  baseUrl: string;
  keyRequired: boolean;
}

const PROVIDER_DEFAULTS: Record<string, ProviderDefaults> = {
  openai: { model: "gpt-4o-mini", baseUrl: "https://api.openai.com/v1", keyRequired: true },
  anthropic: {
    model: "claude-3-5-haiku-latest",
    baseUrl: "https://api.anthropic.com",
    keyRequired: true,
  },
  gemini: {
    model: "gemini-2.0-flash",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    keyRequired: true,
  },
  openrouter: {
    model: "openai/gpt-4o-mini",
    baseUrl: "https://openrouter.ai/api/v1",
    keyRequired: true,
  },
  deepseek: { model: "deepseek-chat", baseUrl: "https://api.deepseek.com/v1", keyRequired: true },
  ollama: { model: "llama3.1", baseUrl: "http://127.0.0.1:11434/v1", keyRequired: false },
  lmstudio: { model: "local-model", baseUrl: "http://127.0.0.1:1234/v1", keyRequired: false },
  "openai-compatible": { model: "", baseUrl: "", keyRequired: false },
};

export interface AssistantConfigDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AssistantConfigDialog({ open, onOpenChange }: AssistantConfigDialogProps) {
  const { t } = useI18n();
  const { status, saveConfig } = useAssistant();

  const [provider, setProvider] = useState("openai");
  const [model, setModel] = useState("gpt-4o-mini");
  const [baseUrl, setBaseUrl] = useState("https://api.openai.com/v1");
  const [apiKey, setApiKey] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const nextProvider = status?.provider || "openai";
    setProvider(nextProvider);
    setModel(status?.model || PROVIDER_DEFAULTS[nextProvider]?.model || "");
    setBaseUrl(status?.baseUrl || PROVIDER_DEFAULTS[nextProvider]?.baseUrl || "");
    setEnabled(status ? status.enabled || !status.provider : true);
    setApiKey("");
    setFeedback(null);
    setError(null);
  }, [open, status]);

  const handleProviderChange = (next: string) => {
    setProvider(next);
    const defaults = PROVIDER_DEFAULTS[next];
    if (defaults) {
      setModel(defaults.model);
      setBaseUrl(defaults.baseUrl);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const next = await saveConfig({
        enabled,
        provider,
        model: model.trim(),
        baseUrl: baseUrl.trim(),
        ...(apiKey.trim() !== "" ? { apiKey: apiKey.trim() } : {}),
      });
      setApiKey("");
      if (enabled && !next.enabled && next.reason) {
        setError(next.reason);
      } else {
        setFeedback(t("common.saved"));
        if (next.enabled) {
          onOpenChange(false);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async () => {
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      await saveConfig({ clearKey: true });
      setApiKey("");
      setFeedback(t("assistant.config.keyCleared"));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl" closeLabel={t("common.close")}>
        <DialogHeader>
          <div className="flex items-center gap-2 pr-6">
            <DialogTitle>{t("assistant.config.title")}</DialogTitle>
            {status?.keySet && status.keyHint && (
              <Badge variant="secondary" className="font-mono text-[11px]">
                {t("assistant.config.keySet", { hint: status.keyHint })}
              </Badge>
            )}
          </div>
          <DialogDescription>{t("assistant.config.description")}</DialogDescription>
        </DialogHeader>

        <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/90 p-3 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
          <p className="leading-5">{t("assistant.config.memoryNotice")}</p>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4"
          data-testid="assistant-config-form"
        >
          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3.5 py-2.5">
            <label
              htmlFor="assistant-enable-switch"
              className="cursor-pointer text-sm font-medium text-foreground"
            >
              {t("assistant.config.enable")}
            </label>
            <Switch
              id="assistant-enable-switch"
              checked={enabled}
              onCheckedChange={setEnabled}
            />
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="assistant-provider-select"
                className="text-xs font-medium text-foreground"
              >
                {t("assistant.config.provider")}
              </label>
              <Select value={provider} onValueChange={handleProviderChange}>
                <SelectTrigger id="assistant-provider-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ASSISTANT_PROVIDERS.map((p) => (
                    <SelectItem key={p} value={p}>
                      {t(`assistant.provider.${p}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="assistant-model-input"
                className="text-xs font-medium text-foreground"
              >
                {t("assistant.config.model")}
              </label>
              <Input
                id="assistant-model-input"
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder={PROVIDER_DEFAULTS[provider]?.model || "gpt-4o-mini"}
                className="font-mono text-xs"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="assistant-baseurl-input"
                className="text-xs font-medium text-foreground"
              >
                {t("assistant.config.baseUrl")}
              </label>
              <Input
                id="assistant-baseurl-input"
                type="text"
                inputMode="url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder={PROVIDER_DEFAULTS[provider]?.baseUrl || "https://api.openai.com/v1"}
                className="font-mono text-xs"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="assistant-apikey-input"
                  className="flex items-center gap-1.5 text-xs font-medium text-foreground"
                >
                  <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
                  {t("assistant.config.apiKey")}
                </label>
                {status?.keySet && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    onClick={() => void handleClearKey()}
                    className="h-7 gap-1 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="h-3 w-3" />
                    {t("assistant.config.clearKey")}
                  </Button>
                )}
              </div>
              <Input
                id="assistant-apikey-input"
                type="password"
                autoComplete="off"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  status?.keySet && status.keyHint
                    ? t("assistant.config.apiKeyKeep", { hint: status.keyHint })
                    : t("assistant.config.apiKeyPlaceholder")
                }
                className="font-mono text-xs"
              />
              <p className="text-[11px] leading-4 text-muted-foreground">
                {t("assistant.config.apiKeyHint")}
              </p>
            </div>
          </div>

          {feedback && (
            <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>{feedback}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {error}
            </div>
          )}

          <Separator />

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              {t("assistant.config.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? t("common.saving") : t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
