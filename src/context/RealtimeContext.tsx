import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext.tsx';
import { api } from '../services/api.ts';
import { getDhakaDateKeyFromIso } from '../utils/departureTiming.ts';
import type {
  RealtimeEvent,
  RealtimePresenceUser,
  TeamMessage,
  TeamMessageAttachment,
  TeamMessagePriority,
} from '../types/index.ts';

export type WsConnectionState = 'disconnected' | 'connecting' | 'connected';

interface SendTeamMessageInput {
  text?: string;
  priority?: TeamMessagePriority;
  isPinned?: boolean;
  routeId?: string;
  routeName?: string;
  tripTime?: string;
  attachment?: TeamMessageAttachment;
}

interface RealtimeContextType {
  connectionState: WsConnectionState;
  messages: TeamMessage[];
  loadingMessages: boolean;
  onlineUsers: RealtimePresenceUser[];
  unreadCount: number;
  urgentUnreadCount: number;
  latestUrgentBanner: TeamMessage | null;
  timeScheduleVersion: number;
  departureVersion: number;
  setChatTabActive: (active: boolean) => void;
  markAllRead: () => void;
  dismissUrgentBanner: () => void;
  refreshMessages: () => Promise<void>;
  sendMessage: (input: SendTeamMessageInput) => Promise<TeamMessage | null>;
  pinMessage: (id: string, isPinned?: boolean) => Promise<void>;
  deleteMessage: (id: string) => Promise<void>;
  pruneOldMessages: () => Promise<{ deletedCount: number; remainingCount: number; cutoffDate: string }>;
}

const RealtimeContext = createContext<RealtimeContextType | undefined>(undefined);

function getLastReadStorageKey(userId: string): string {
  return `zb_team_msg_last_read_${userId}`;
}

export const RealtimeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isSystemDeveloper } = useAuth();
  const [connectionState, setConnectionState] = useState<WsConnectionState>('disconnected');
  const [messages, setMessages] = useState<TeamMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState<boolean>(false);
  const [onlineUsers, setOnlineUsers] = useState<RealtimePresenceUser[]>([]);
  const [lastReadAt, setLastReadAt] = useState<string>('');
  const [latestUrgentBanner, setLatestUrgentBanner] = useState<TeamMessage | null>(null);
  const [timeScheduleVersion, setTimeScheduleVersion] = useState<number>(0);
  const [departureVersion, setDepartureVersion] = useState<number>(0);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef<number>(0);
  const isChatTabActiveRef = useRef<boolean>(false);
  const lastMessageIsoRef = useRef<string>('');
  const mountedRef = useRef<boolean>(true);

  const isEligibleCompanyUser = Boolean(user && user.companyId && !isSystemDeveloper);

  const readStoredLastRead = useCallback((userId: string): string => {
    try {
      return localStorage.getItem(getLastReadStorageKey(userId)) || '';
    } catch {
      return '';
    }
  }, []);

  const persistLastRead = useCallback((userId: string, iso: string) => {
    setLastReadAt(iso);
    try {
      localStorage.setItem(getLastReadStorageKey(userId), iso);
    } catch {}
  }, []);

  const markAllRead = useCallback(() => {
    if (!user?.id) return;
    const latestIso =
      messages.length > 0
        ? messages[messages.length - 1].createdAt
        : new Date().toISOString();
    persistLastRead(user.id, latestIso);
    setLatestUrgentBanner(null);
  }, [messages, persistLastRead, user?.id]);

  const setChatTabActive = useCallback(
    (active: boolean) => {
      isChatTabActiveRef.current = active;
      if (active && user?.id) {
        const latestIso =
          messages.length > 0
            ? messages[messages.length - 1].createdAt
            : new Date().toISOString();
        persistLastRead(user.id, latestIso);
        setLatestUrgentBanner(null);
      }
    },
    [messages, persistLastRead, user?.id]
  );

  const dismissUrgentBanner = useCallback(() => {
    setLatestUrgentBanner(null);
  }, []);

  const mergeIncomingMessage = useCallback(
    (incoming: TeamMessage, triggerAlertIfNew: boolean) => {
      setMessages((prev) => {
        const exists = prev.some((m) => m.id === incoming.id);
        if (exists) {
          return prev.map((m) => (m.id === incoming.id ? incoming : m));
        }
        const next = [...prev, incoming].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        return next.length > 500 ? next.slice(-500) : next;
      });

      if (incoming.createdAt > lastMessageIsoRef.current) {
        lastMessageIsoRef.current = incoming.createdAt;
      }

      if (triggerAlertIfNew && user?.id) {
        if (isChatTabActiveRef.current) {
          persistLastRead(user.id, incoming.createdAt);
        } else if (incoming.senderId !== user.id && incoming.priority === 'urgent') {
          setLatestUrgentBanner(incoming);
        }
      }
    },
    [persistLastRead, user?.id]
  );

  const refreshMessages = useCallback(async () => {
    if (!isEligibleCompanyUser) return;
    setLoadingMessages(true);
    try {
      const res = await api.getTeamMessages();
      if (!mountedRef.current) return;
      const sorted = [...(res.messages || [])].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt)
      );
      setMessages(sorted);
      setOnlineUsers(res.onlineUsers || []);
      if (sorted.length > 0) {
        lastMessageIsoRef.current = sorted[sorted.length - 1].createdAt;
      }
    } catch {
      // Ignore silent fetch errors during background sync
    } finally {
      if (mountedRef.current) {
        setLoadingMessages(false);
      }
    }
  }, [isEligibleCompanyUser]);

  // Initial load + reset when user changes
  useEffect(() => {
    mountedRef.current = true;
    if (!isEligibleCompanyUser || !user?.id) {
      setMessages([]);
      setOnlineUsers([]);
      setLatestUrgentBanner(null);
      setConnectionState('disconnected');
      lastMessageIsoRef.current = '';
      return;
    }

    const stored = readStoredLastRead(user.id);
    if (stored) {
      setLastReadAt(stored);
    } else {
      // First-time baseline: mark messages prior to initial login moment unread only if urgent, else start clean
      const nowIso = new Date().toISOString();
      persistLastRead(user.id, nowIso);
    }

    refreshMessages();

    return () => {
      mountedRef.current = false;
    };
  }, [isEligibleCompanyUser, persistLastRead, readStoredLastRead, refreshMessages, user?.id]);

  // Real-time WebSocket Connection + Exponential Backoff Reconnect
  useEffect(() => {
    if (!isEligibleCompanyUser || !user?.id || !user?.companyId) {
      return;
    }

    let disposed = false;

    const clearTimer = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    const connect = () => {
      if (disposed) return;
      const token = (() => {
        try {
          return localStorage.getItem('zb_auth_token') || '';
        } catch {
          return '';
        }
      })();
      if (!token) {
        setConnectionState('disconnected');
        return;
      }

      setConnectionState('connecting');
      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${wsProto}//${window.location.host}/ws/realtime?token=${encodeURIComponent(token)}`;
      const socket = new WebSocket(wsUrl);
      wsRef.current = socket;

      socket.onopen = () => {
        if (disposed) {
          socket.close();
          return;
        }
        reconnectAttemptRef.current = 0;
        setConnectionState('connected');

        // Catch up any missed messages while disconnected
        if (lastMessageIsoRef.current) {
          api
            .getTeamMessages(lastMessageIsoRef.current)
            .then((res) => {
              if (disposed) return;
              if (Array.isArray(res.messages) && res.messages.length > 0) {
                res.messages.forEach((m) => mergeIncomingMessage(m, false));
              }
              if (Array.isArray(res.onlineUsers)) {
                setOnlineUsers(res.onlineUsers);
              }
            })
            .catch(() => {});
        }
      };

      socket.onmessage = (evt) => {
        if (disposed) return;
        try {
          const data = JSON.parse(evt.data) as
            | RealtimeEvent
            | { type: 'chat:ack'; id: string; message: TeamMessage }
            | { type: 'pong' };

          if (!data || typeof data !== 'object') return;

          if (data.type === 'presence:update') {
            setOnlineUsers(data.onlineUsers || []);
          } else if (data.type === 'chat:message:created') {
            mergeIncomingMessage(data.message, true);
          } else if (data.type === 'chat:message:updated') {
            setMessages((prev) =>
              prev.map((m) => (m.id === data.message.id ? data.message : m))
            );
          } else if (data.type === 'chat:message:deleted') {
            setMessages((prev) => prev.filter((m) => m.id !== data.messageId));
          } else if (data.type === 'chat:messages:pruned') {
            const cutoff = data.cutoffDate;
            setMessages((prev) =>
              prev.filter((m) => {
                const dk = getDhakaDateKeyFromIso(m.createdAt);
                return !dk || dk >= cutoff;
              })
            );
          } else if (data.type === 'time:schedule:updated') {
            setTimeScheduleVersion((v) => v + 1);
          } else if (data.type === 'departure:log:updated') {
            setDepartureVersion((v) => v + 1);
          } else if (data.type === 'chat:ack' && data.message) {
            mergeIncomingMessage(data.message, false);
          }
        } catch {
          // Ignore malformed JSON frames
        }
      };

      socket.onclose = () => {
        if (wsRef.current === socket) {
          wsRef.current = null;
        }
        if (disposed) return;
        setConnectionState('disconnected');
        const attempt = Math.min(reconnectAttemptRef.current, 5);
        const delayMs = Math.min(20000, 1000 * Math.pow(2, attempt));
        reconnectAttemptRef.current += 1;
        clearTimer();
        reconnectTimerRef.current = window.setTimeout(connect, delayMs);
      };

      socket.onerror = () => {
        // onclose will handle cleanup and reconnect
      };
    };

    connect();

    // Keepalive ping frame every 25s
    const keepaliveInterval = window.setInterval(() => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({ type: 'ping' }));
        } catch {}
      }
    }, 25000);

    return () => {
      disposed = true;
      clearTimer();
      window.clearInterval(keepaliveInterval);
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {}
        wsRef.current = null;
      }
      setConnectionState('disconnected');
    };
  }, [isEligibleCompanyUser, mergeIncomingMessage, user?.companyId, user?.id]);

  const sendMessage = useCallback(
    async (input: SendTeamMessageInput): Promise<TeamMessage | null> => {
      if (!isEligibleCompanyUser || !user) return null;
      const trimmed = (input.text || '').trim();
      if (!trimmed && !input.attachment) return null;

      const clientId = `msg-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'chat:send',
            payload: {
              id: clientId,
              text: trimmed,
              priority: input.priority || 'normal',
              isPinned: Boolean(input.isPinned),
              routeId: input.routeId,
              routeName: input.routeName,
              tripTime: input.tripTime,
              attachment: input.attachment,
            },
          })
        );
        // Optimistic confirmation handled instantly when server broadcasts back (~5ms)
        return null;
      }

      // Fallback to REST if WS is reconnecting
      const res = await api.sendTeamMessage({
        id: clientId,
        text: trimmed,
        priority: input.priority || 'normal',
        isPinned: input.isPinned,
        routeId: input.routeId,
        routeName: input.routeName,
        tripTime: input.tripTime,
        attachment: input.attachment,
      });
      if (res.success && res.message) {
        mergeIncomingMessage(res.message, false);
        return res.message;
      }
      return null;
    },
    [isEligibleCompanyUser, mergeIncomingMessage, user]
  );

  const pinMessage = useCallback(async (id: string, isPinned?: boolean) => {
    const res = await api.pinTeamMessage(id, isPinned);
    if (res.success && res.message) {
      setMessages((prev) =>
        prev.map((m) => (m.id === res.message.id ? res.message : m))
      );
    }
  }, []);

  const deleteMessage = useCallback(async (id: string) => {
    const res = await api.deleteTeamMessage(id);
    if (res.success) {
      setMessages((prev) => prev.filter((m) => m.id !== id));
    }
  }, []);

  const pruneOldMessages = useCallback(async () => {
    const res = await api.prunePreviousDateMessages();
    if (res.success) {
      const cutoff = res.cutoffDate;
      setMessages((prev) =>
        prev.filter((m) => {
          const dk = getDhakaDateKeyFromIso(m.createdAt);
          return !dk || dk >= cutoff;
        })
      );
    }
    return {
      deletedCount: res.deletedCount || 0,
      remainingCount: res.remainingCount || 0,
      cutoffDate: res.cutoffDate,
    };
  }, []);

  const unreadMessages = messages.filter(
    (m) => m.senderId !== user?.id && (!lastReadAt || m.createdAt > lastReadAt)
  );
  const unreadCount = isChatTabActiveRef.current ? 0 : unreadMessages.length;
  const urgentUnreadCount = isChatTabActiveRef.current
    ? 0
    : unreadMessages.filter((m) => m.priority === 'urgent').length;

  return (
    <RealtimeContext.Provider
      value={{
        connectionState,
        messages,
        loadingMessages,
        onlineUsers,
        unreadCount,
        urgentUnreadCount,
        latestUrgentBanner,
        timeScheduleVersion,
        departureVersion,
        setChatTabActive,
        markAllRead,
        dismissUrgentBanner,
        refreshMessages,
        sendMessage,
        pinMessage,
        deleteMessage,
        pruneOldMessages,
      }}
    >
      {children}
    </RealtimeContext.Provider>
  );
};

export function useRealtime(): RealtimeContextType {
  const ctx = useContext(RealtimeContext);
  if (!ctx) {
    throw new Error('useRealtime must be used inside RealtimeProvider');
  }
  return ctx;
}
