import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OnGatewayConnection, OnGatewayInit, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import { config } from './config';

/** Socket.IO en el namespace /ws (contrato §6). Auth por `auth: { token }`; todos entran a la sala `restaurant`. */
@WebSocketGateway({ namespace: '/ws', cors: { origin: config.corsOrigins } })
@Injectable()
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection {
  @WebSocketServer() server!: Namespace;

  constructor(private readonly jwt: JwtService) {}

  afterInit(server: Namespace) {
    server.use((socket, next) => {
      try {
        const token = socket.handshake.auth?.token as string | undefined;
        socket.data.user = this.jwt.verify(token ?? '');
        next();
      } catch {
        next(new Error('UNAUTHORIZED'));
      }
    });
  }

  handleConnection(socket: Socket) {
    void socket.join('restaurant');
  }

  private listeners: (() => void)[] = [];

  /** Avisa a quien lo pida (el resumen del admin) cuando cambia algo que lo afecta. */
  onChange(fn: () => void) {
    this.listeners.push(fn);
  }

  /** Sobre del contrato: `{ at, data }`. */
  emit(event: string, data: unknown) {
    this.server?.to('restaurant').emit(event, { at: new Date().toISOString(), data });
    if (event !== 'summary.updated' && /^(payment\.paid|ticket\.|table\.updated)/.test(event)) for (const fn of this.listeners) fn();
  }
}
