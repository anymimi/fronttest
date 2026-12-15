import { AssistantChat } from "@/components/assistant/AssistantChat";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AssistantProvider, useOptionalAssistant } from "@/context/AssistantContext";
import type { RunListItem } from "@/types";

export interface AssistantPanelProps {
  runId?: string;
  runs?: RunListItem[];
  knownIssueIds?: string[];
  onSelectIssue?: (issueId: string) => void;
}

export function AssistantPanel({
  runId,
  runs,
  knownIssueIds,
  onSelectIssue,
}: AssistantPanelProps) {
  const existingAssistant = useOptionalAssistant();

  const chat = (
    <div className="flex h-[calc(100vh-4rem)] min-h-[540px] flex-col overflow-hidden">
      <AssistantChat
        variant="page"
        runId={runId}
        runs={runs}
        knownIssueIds={knownIssueIds}
        onSelectIssue={onSelectIssue}
      />
    </div>
  );

  if (existingAssistant) {
    return chat;
  }

  return (
    <TooltipProvider delayDuration={250}>
      <AssistantProvider>{chat}</AssistantProvider>
    </TooltipProvider>
  );
}
