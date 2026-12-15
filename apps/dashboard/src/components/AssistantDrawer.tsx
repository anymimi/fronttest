import { useEffect } from "react";
import { AssistantChat } from "@/components/assistant/AssistantChat";
import { useAssistant } from "@/context/AssistantContext";
import { useI18n } from "@/i18n";
import type { RunListItem } from "@/types";

export interface AssistantDrawerProps {
  runId?: string;
  runs?: RunListItem[];
  knownIssueIds?: string[];
  onSelectIssue?: (issueId: string) => void;
  onExpandPage?: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function AssistantDrawer({
  runId,
  runs,
  knownIssueIds,
  onSelectIssue,
  onExpandPage,
  open,
  onOpenChange,
}: AssistantDrawerProps) {
  const { t } = useI18n();
  const { drawerOpen, setDrawerOpen, configDialogOpen, setActiveRunId } = useAssistant();

  const isOpen = open ?? drawerOpen;
  const setOpen = onOpenChange ?? setDrawerOpen;

  useEffect(() => {
    if (runId !== undefined) {
      setActiveRunId(runId || null);
    }
  }, [runId, setActiveRunId]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !configDialogOpen) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [configDialogOpen, isOpen, setOpen]);

  if (!isOpen) return null;

  return (
    <>
      <div
        aria-hidden="true"
        onClick={() => setOpen(false)}
        className="fixed inset-0 z-30 bg-black/30 backdrop-blur-[1px] transition-opacity xl:hidden"
      />
      <aside
        aria-label={t("assistant.drawer.title")}
        className="fixed inset-y-0 right-0 z-40 flex h-full w-full max-w-[420px] flex-col border-l border-border bg-background shadow-2xl xl:static xl:z-auto xl:w-[420px] xl:shrink-0 xl:shadow-none"
      >
        <AssistantChat
          variant="drawer"
          runId={runId}
          runs={runs}
          knownIssueIds={knownIssueIds}
          onSelectIssue={onSelectIssue}
          onExpandPage={onExpandPage}
          onCloseDrawer={() => setOpen(false)}
        />
      </aside>
    </>
  );
}
