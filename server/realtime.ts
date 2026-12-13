import type http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { getSessionUser } from './auth.ts';
import { db, isCompanyManagerRole, isSystemDeveloperRole, normalizeUserRole } from './db.ts';
import type {
  RealtimeEvent,
  RealtimePresenceUser,
  TeamMessageAttachment,
  User,
  UserRole,
} from '../src/types/index.ts';

interface ConnectedClient {
  ws: WebSocket;
  userId: string;
  name: string;
  role: UserRole;
  roleLabel: string;
  companyId: string;
  connectedAt: string;
  isAlive: boolean;
}

const companyRooms = new Map<string, Set<ConnectedClient>>();

export function getBengaliRoleLabel(role?: UserRole | string): string {
  switch (role) {
    case 'manager_1':
    case 'master_admin':
    case 'company_admin':
      return 'সিস্টেম এডমিন';
    case 'md_1':
    case 'manager_2':
    case 'moderator':
      return 'ব্য. প.-১';
    case 'md_2':
      return 'ব্য. প.-২';
    case 'md_3':
      return 'ব্য. প.-৩';
    case 'manager_3':
      return 'ম্যানেজার';
    case 'coordinator':
    case 'down_counter_head':
      return 'সমন্বয়ক';
    case 'advisor':
      return 'পরিচালক';
    case 'supervisor':
      return 'সুপারভাইজার';
    case 'driver':
      return 'ড্রাইভার';
    case 'checker':
      return 'চেকার';
    case 'fuel_manager':
      return 'ফুয়েল ম্যানেজার';
    case 'system_developer':
    case 'super_admin':
      return 'ডেভেলপার';
    default:
      return 'কাউন্টার';
  }
}

export function getOnlineCompanyUsers(companyId: string): RealtimePresenceUser[] {
  const room = companyRooms.get(companyId);
  if (!room || room.size === 0) return [];
  const byUser = new Map<string, RealtimePresenceUser>();
  for (const client of room) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (!byUser.has(client.userId)) {
      byUser.set(client.userId, {
        userId: client.userId,
        name: client.name,
        role: client.role,
        roleLabel: client.roleLabel,
        connectedAt: client.connectedAt,
      });
    }
  }
  return Array.from(byUser.values());
}

export function broadcastCompanyEvent(companyId: string, event: RealtimeEvent): void {
  const room = companyRooms.get(companyId);
  if (!room || room.size === 0) return;
  const serialized = JSON.stringify(event);
  for (const client of room) {
    if (client.ws.readyState === WebSocket.OPEN) {
      try {
        client.ws.send(serialized);
      } catch {
        // Ignore single socket send failures; heartbeat will clean up dead sockets
      }
    }
  }
}

function broadcastPresence(companyId: string): void {
  broadcastCompanyEvent(companyId, {
    type: 'presence:update',
    companyId,
    onlineUsers: getOnlineCompanyUsers(companyId),
  });
}

function canPinUrgent(userRole: UserRole): boolean {
  return isCompanyManagerRole(userRole) || userRole === 'coordinator';
}

export function attachRealtimeWebSocket(httpServer: http.Server): void {
  const wss = new WebSocketServer({ noServer: true });

  const heartbeatInterval = setInterval(() => {
    for (const [companyId, room] of companyRooms.entries()) {
      let removedAny = false;
      for (const client of Array.from(room)) {
        if (!client.isAlive || client.ws.readyState !== WebSocket.OPEN) {
          room.delete(client);
          removedAny = true;
          try {
            client.ws.terminate();
          } catch {}
          continue;
        }
        client.isAlive = false;
        try {
          client.ws.ping();
        } catch {}
      }
      if (room.size === 0) {
        companyRooms.delete(companyId);
      } else if (removedAny) {
        broadcastPresence(companyId);
      }
    }
  }, 30000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  httpServer.on('upgrade', async (request, socket, head) => {
    try {
      const parsedUrl = new URL(request.url || '/', 'http://localhost');
      if (parsedUrl.pathname !== '/ws/realtime') {
        return;
      }

      const queryToken = parsedUrl.searchParams.get('token')?.trim();
      const authHeader = request.headers.authorization;
      const headerToken =
        typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
          ? authHeader.slice(7).trim()
          : '';
      const token = queryToken || headerToken;

      await db.ensureSqlSynced().catch(() => {});
      const user = getSessionUser(token);

      if (!user || isSystemDeveloperRole(user) || !user.companyId) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        const canonicalRole = normalizeUserRole(user.role, user.companyId, user.loginId);
        const companyId = user.companyId!;
        const client: ConnectedClient = {
          ws,
          userId: user.id,
          name: user.name,
          role: canonicalRole,
          roleLabel: getBengaliRoleLabel(canonicalRole),
          companyId,
          connectedAt: new Date().toISOString(),
          isAlive: true,
        };

        let room = companyRooms.get(companyId);
        if (!room) {
          room = new Set<ConnectedClient>();
          companyRooms.set(companyId, room);
        }
        room.add(client);

        ws.on('pong', () => {
          client.isAlive = true;
        });

        ws.on('message', (rawData) => {
          client.isAlive = true;
          try {
            const msg = JSON.parse(rawData.toString('utf-8'));
            if (!msg || typeof msg !== 'object') return;

            if (msg.type === 'ping') {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'pong', time: new Date().toISOString() }));
              }
              return;
            }

            if (msg.type === 'chat:send') {
              const payload = msg.payload || {};
              const text = String(payload.text || '').trim();
              let attachment: TeamMessageAttachment | undefined;
              if (payload.attachment && typeof payload.attachment === 'object') {
                const rawAtt = payload.attachment;
                const mimeType =
                  rawAtt.mimeType === 'image/jpeg' ||
                  rawAtt.mimeType === 'image/png' ||
                  rawAtt.mimeType === 'application/pdf'
                    ? rawAtt.mimeType
                    : null;
                const kind =
                  rawAtt.kind === 'image' ||
                  rawAtt.kind === 'pdf' ||
                  rawAtt.kind === 'trip_chart_image'
                    ? rawAtt.kind
                    : null;
                const url = typeof rawAtt.url === 'string' ? rawAtt.url.trim() : '';
                const sizeBytes = Number(rawAtt.sizeBytes) || 0;
                if (
                  mimeType &&
                  kind &&
                  url.startsWith(`/api/chat-files/${companyId}/`) &&
                  sizeBytes > 0 &&
                  sizeBytes <= 5 * 1024 * 1024
                ) {
                  attachment = {
                    id: String(rawAtt.id || `att-${Date.now()}`).slice(0, 64),
                    fileName: String(rawAtt.fileName || 'attachment').slice(0, 140),
                    mimeType,
                    sizeBytes,
                    kind,
                    url,
                    chartDate: rawAtt.chartDate ? String(rawAtt.chartDate).slice(0, 16) : undefined,
                  };
                }
              }

              if (!text && !attachment) return;

              const messageId =
                typeof payload.id === 'string' && payload.id.trim().startsWith('msg-')
                  ? payload.id.trim().slice(0, 64)
                  : undefined;

              const priority = payload.priority === 'urgent' ? 'urgent' : 'normal';
              const isPinned = canPinUrgent(canonicalRole) ? Boolean(payload.isPinned) : false;

              const { message, created } = db.createTeamMessage(companyId, {
                id: messageId,
                senderId: client.userId,
                senderName: client.name,
                senderRole: client.role,
                senderRoleLabel: client.roleLabel,
                text,
                priority,
                isPinned,
                routeId: payload.routeId ? String(payload.routeId) : undefined,
                routeName: payload.routeName ? String(payload.routeName) : undefined,
                tripTime: payload.tripTime ? String(payload.tripTime) : undefined,
                attachment,
              });

              if (created) {
                broadcastCompanyEvent(companyId, {
                  type: 'chat:message:created',
                  companyId,
                  message,
                });
              }

              if (ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    type: 'chat:ack',
                    id: message.id,
                    message,
                  })
                );
              }
            }
          } catch {
            // Ignore malformed WS payloads cleanly
          }
        });

        ws.on('close', () => {
          const currentRoom = companyRooms.get(companyId);
          if (currentRoom) {
            currentRoom.delete(client);
            if (currentRoom.size === 0) {
              companyRooms.delete(companyId);
            } else {
              broadcastPresence(companyId);
            }
          }
        });

        ws.on('error', () => {
          const currentRoom = companyRooms.get(companyId);
          if (currentRoom) {
            currentRoom.delete(client);
            if (currentRoom.size === 0) {
              companyRooms.delete(companyId);
            }
          }
        });

        // Notify everyone in company room of updated presence
        broadcastPresence(companyId);
      });
    } catch {
      try {
        socket.destroy();
      } catch {}
    }
  });
}
