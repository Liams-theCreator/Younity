import { AuthService } from '../auth/auth.service.js';
import { legacySessionKey } from '../auth/session-cookie.js';
import { Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { WebSocketGateway, type OnGatewayConnection, type OnGatewayInit } from '@nestjs/websockets';
import { parseCookie } from 'cookie';
import type { Server, Socket } from 'socket.io';

import type { AuthenticatedUser } from '../auth/types/authenticated-user.type.js';
import { JwtStrategy } from '../auth/strategies/jwt.strategy.js';
import { validateEnvironment } from '../config/environment.js';
import { NotificationDeliveryService } from '../notifications/notification-delivery.service.js';

interface ServerEvents {
  'notification.created': (event: { id: string }) => void;
}

type SessionData = { user: AuthenticatedUser & { sessionExpiresAt: number } };
type RealtimeServer = Server<never, ServerEvents, never, SessionData>;
type RealtimeSocket = Socket<never, ServerEvents, never, SessionData>;

const sessionRoom = (id: string) => `session:${id}`;
const roomFor = (userId: string) => `user:${userId}`;

@WebSocketGateway({ path: '/api/socket.io', transports: ['websocket'] })
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeGateway.name);
  private unsubscribe?: () => void;

  constructor(
    private readonly config: ConfigService,
    private readonly jwt: JwtService,
    private readonly strategy: JwtStrategy,
    private readonly auth: AuthService,
    private readonly delivery: NotificationDeliveryService,
  ) {}

  afterInit(server: RealtimeServer): void {
    const origins = new Set(validateEnvironment().corsOrigins);
    origins.add(this.config.getOrThrow<string>('FRONTEND_ORIGIN'));

    server.use((socket, next) => {
      void this.authorize(socket, origins).then(
        (user) => {
          socket.data.user = user;
          next();
        },
        () => next(new Error('Unauthorized')),
      );
    });

    const revocations = this.auth.sessionRevoked.subscribe(id => {
      server.in(sessionRoom(id)).disconnectSockets(true);
    });
    const unsubscribeDelivery = this.delivery.subscribe(({ userId, notificationId }) => {
      // A room identifies recipients, but a handshake can outlive authorization.
      void this.deliver(server, origins, userId, notificationId).catch(() => {
        this.logger.error('Unable to deliver realtime notification');
      });
    });
    this.unsubscribe = () => {
      unsubscribeDelivery();
      revocations.unsubscribe();
    };
  }

  private async deliver(server: RealtimeServer, origins: ReadonlySet<string>, userId: string, id: string) {
    const sockets = await server.local.in(roomFor(userId)).fetchSockets();
    await Promise.all(sockets.map(async socket => {
      try {
        const current = await this.authorize(socket, origins);
        if (current.id === userId && current.sessionExpiresAt > Date.now()) {
          socket.emit('notification.created', { id });
          return;
        }
      } catch {
        // Invalid credentials and unavailable authorization both fail closed.
      }
      socket.disconnect(true);
    }));
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
  }

  async handleConnection(socket: RealtimeSocket): Promise<void> {
    const { user } = socket.data;
    if (user.sessionExpiresAt <= Date.now()) {
      socket.disconnect(true);
      return;
    }
    const session = user.rotation?.sid ?? legacySessionKey(user.id, user.sessionExpiresAt / 1000);
    await socket.join([roomFor(user.id), sessionRoom(session)]);
    if (!socket.connected) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    socket.once('disconnect', () => clearTimeout(timer));

    // A socket can outlive the cookie that authorized it.
    const expire = () => {
      const delay = user.sessionExpiresAt - Date.now();
      if (delay <= 0) {
        socket.disconnect(true);
        return;
      }
      timer = setTimeout(expire, Math.min(delay, 2_147_483_647));
      timer.unref();
    };
    expire();
  }

  private async authorize(
    socket: Pick<RealtimeSocket, 'handshake'>,
    origins: ReadonlySet<string>,
  ): Promise<SessionData['user']> {
    const { origin, cookie } = socket.handshake.headers;
    if (!origin || !origins.has(origin) || !cookie) {
      throw new Error('Missing trusted origin or session');
    }

    const token = parseCookie(cookie).access_token;
    if (!token) {
      throw new Error('Missing session');
    }

    const payload = await this.jwt.verifyAsync<{ sub?: unknown; exp?: unknown }>(
      token,
      { algorithms: ['HS256'] },
    );
    return this.strategy.validate(payload);
  }
}
