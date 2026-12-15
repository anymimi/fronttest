import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api } from "@/api";
import { useI18n } from "@/i18n";
import type {
  AssistantBudget,
  AssistantConfigPatch,
  AssistantStatus,
  AssistantToolCall,
  AssistantUsage,
  ChatMessage,
} from "@/types";

export const GLOBAL_SCOPE_KEY = "__global__";

export interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  toolCalls?: AssistantToolCall[];
  usage?: AssistantUsage;
}

export interface ConversationScope {
  scopeKey: string;
  sessionId: string;
  entries: ChatEntry[];
  sending: boolean;
  error: string | null;
  summary: Record<string, unknown> | null;
  usage: AssistantUsage | null;
  budget: AssistantBudget | null;
}

export interface AssistantContextValue {
  status: AssistantStatus | null;
  loadingStatus: boolean;
  statusError: string | null;
  refreshStatus: () => Promise<void>;
  saveConfig: (patch: AssistantConfigPatch) => Promise<AssistantStatus>;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  toggleDrawer: () => void;
  configDialogOpen: boolean;
  setConfigDialogOpen: (open: boolean) => void;
  activeRunId: string | null;
  setActiveRunId: (runId: string | null) => void;
  getScope: (runId?: string | null) => ConversationScope;
  sendMessage: (content: string, options?: { runId?: string | null }) => Promise<void>;
  clearConversation: (runId?: string | null) => void;
}

function createSessionId(): string {
  return `session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function toScopeKey(runId?: string | null): string {
  return runId && runId.trim() !== "" ? runId : GLOBAL_SCOPE_KEY;
}

function createEmptyScope(scopeKey: string): ConversationScope {
  return {
    scopeKey,
    sessionId: createSessionId(),
    entries: [],
    sending: false,
    error: null,
    summary: null,
    usage: null,
    budget: null,
  };
}

const AssistantContext = createContext<AssistantContextValue | null>(null);

export function AssistantProvider({ children }: { children: ReactNode }) {
  const { lang } = useI18n();
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [configDialogOpen, setConfigDialogOpen] = useState(false);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);

  const [conversations, setConversations] = useState<Record<string, ConversationScope>>({});
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;

  const statusRef = useRef(status);
  statusRef.current = status;

  const activeRunIdRef = useRef(activeRunId);
  activeRunIdRef.current = activeRunId;

  const refreshStatus = useCallback(async () => {
    setStatusError(null);
    try {
      const next = await api.getAssistantStatus();
      setStatus(next);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const saveConfig = useCallback(async (patch: AssistantConfigPatch): Promise<AssistantStatus> => {
    const next = await api.saveAssistantConfig(patch);
    setStatus(next);
    setStatusError(null);
    return next;
  }, []);

  const toggleDrawer = useCallback(() => {
    setDrawerOpen((prev) => !prev);
  }, []);

  const getScope = useCallback(
    (runId?: string | null): ConversationScope => {
      const key = toScopeKey(runId);
      return conversations[key] ?? createEmptyScope(key);
    },
    [conversations],
  );

  const updateScope = useCallback(
    (scopeKey: string, updater: (prev: ConversationScope) => ConversationScope) => {
      setConversations((prev) => {
        const current = prev[scopeKey] ?? createEmptyScope(scopeKey);
        const updated = updater(current);
        return { ...prev, [scopeKey]: updated };
      });
    },
    [],
  );

  const sendMessage = useCallback(
    async (rawContent: string, options?: { runId?: string | null }) => {
      const content = rawContent.trim();
      const targetRunId =
        options && "runId" in options ? (options.runId ?? null) : activeRunIdRef.current;
      const scopeKey = toScopeKey(targetRunId);
      const currentScope = conversationsRef.current[scopeKey] ?? createEmptyScope(scopeKey);

      if (!content || currentScope.sending || !statusRef.current?.enabled) {
        return;
      }

      const sessionId = currentScope.sessionId;
      const userEntry: ChatEntry = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: "user",
        content,
        createdAt: Date.now(),
      };
      const nextEntries = [...currentScope.entries, userEntry];

      updateScope(scopeKey, (prev) => ({
        ...prev,
        sessionId,
        entries: [...prev.entries, userEntry],
        sending: true,
        error: null,
      }));

      try {
        const messages: ChatMessage[] = nextEntries.map((m) => ({
          role: m.role,
          content: m.content,
        }));
        const res = await api.chatAssistant({
          messages,
          ...(targetRunId ? { runId: targetRunId } : {}),
          lang,
          sessionId,
        });
        const assistantEntry: ChatEntry = {
          id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: "assistant",
          content: res.reply,
          createdAt: Date.now(),
          toolCalls: res.toolCalls,
          usage: res.usage,
        };
        updateScope(scopeKey, (prev) => {
          // Ignore stale response if the user cleared this conversation while waiting.
          if (prev.sessionId !== sessionId) return prev;
          return {
            ...prev,
            entries: [...prev.entries, assistantEntry],
            sending: false,
            error: null,
            summary: res.summary ?? prev.summary,
            usage: res.usage,
            budget: res.budget,
          };
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        updateScope(scopeKey, (prev) => {
          if (prev.sessionId !== sessionId) return prev;
          return {
            ...prev,
            sending: false,
            error: message,
          };
        });
      }
    },
    [lang, updateScope],
  );

  const clearConversation = useCallback((runId?: string | null) => {
    const scopeKey = toScopeKey(runId);
    setConversations((prev) => ({
      ...prev,
      [scopeKey]: createEmptyScope(scopeKey),
    }));
  }, []);

  const value = useMemo<AssistantContextValue>(
    () => ({
      status,
      loadingStatus,
      statusError,
      refreshStatus,
      saveConfig,
      drawerOpen,
      setDrawerOpen,
      toggleDrawer,
      configDialogOpen,
      setConfigDialogOpen,
      activeRunId,
      setActiveRunId,
      getScope,
      sendMessage,
      clearConversation,
    }),
    [
      status,
      loadingStatus,
      statusError,
      refreshStatus,
      saveConfig,
      drawerOpen,
      toggleDrawer,
      configDialogOpen,
      activeRunId,
      getScope,
      sendMessage,
      clearConversation,
    ],
  );

  return <AssistantContext.Provider value={value}>{children}</AssistantContext.Provider>;
}

export function useOptionalAssistant(): AssistantContextValue | null {
  return useContext(AssistantContext);
}

export function useAssistant(): AssistantContextValue {
  const ctx = useContext(AssistantContext);
  if (!ctx) {
    throw new Error("useAssistant must be used inside <AssistantProvider>");
  }
  return ctx;
}
