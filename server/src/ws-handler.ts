import { WebSocket, WebSocketServer } from 'ws';
import { v4 as uuidv4 } from 'uuid';
import {
  ClientMessageSchema,
  ServerMessage,
  HelloMessage,
  EventMessage,
  MAX_MESSAGE_SIZE,
  MAX_EVENTS_PER_SYNC,
} from '@p2p-sync/shared';
import { EventStore } from './database.js';
import { RateLimiter } from './rate-limiter.js';

interface ClientConnection {
  ws: WebSocket;
  connectionId: string;
  actorId: string | null;
  isAuthenticated: boolean;
  lastSeenSeq: number;
}

export class WebSocketHandler {
  private wss: WebSocketServer;
  private eventStore: EventStore;
  private rateLimiter: RateLimiter;
  private clients: Map<string, ClientConnection> = new Map();

  constructor(wss: WebSocketServer, eventStore: EventStore, rateLimiter: RateLimiter) {
    this.wss = wss;
    this.eventStore = eventStore;
    this.rateLimiter = rateLimiter;

    this.wss.on('connection', (ws) => this.handleConnection(ws));
  }

  private handleConnection(ws: WebSocket): void {
    const connectionId = uuidv4();
    const client: ClientConnection = {
      ws,
      connectionId,
      actorId: null,
      isAuthenticated: false,
      lastSeenSeq: 0,
    };

    this.clients.set(connectionId, client);
    console.log(`Client connected: ${connectionId}`);

    ws.on('message', (data) => this.handleMessage(client, data));
    ws.on('close', () => this.handleDisconnect(client));
    ws.on('error', (error) => this.handleError(client, error));
  }

  private handleMessage(client: ClientConnection, data: unknown): void {
    try {
      // Check message size
      const rawData = data as Buffer;
      if (rawData.length > MAX_MESSAGE_SIZE) {
        this.sendError(client, 'MESSAGE_TOO_LARGE', 'Message exceeds maximum size limit');
        return;
      }

      // Rate limiting
      const clientKey = client.actorId || client.connectionId;
      if (!this.rateLimiter.checkLimit(clientKey)) {
        this.sendError(client, 'RATE_LIMITED', 'Too many requests, please slow down');
        return;
      }

      // Parse and validate message
      let message: unknown;
      try {
        message = JSON.parse(rawData.toString('utf-8'));
      } catch {
        this.sendError(client, 'INVALID_MESSAGE', 'Invalid JSON');
        return;
      }

      const parseResult = ClientMessageSchema.safeParse(message);
      if (!parseResult.success) {
        this.sendError(
          client,
          'VALIDATION_ERROR',
          `Invalid message format: ${parseResult.error.message}`
        );
        return;
      }

      const validMessage = parseResult.data;

      switch (validMessage.type) {
        case 'HELLO':
          this.handleHello(client, validMessage);
          break;
        case 'EVENT':
          this.handleEvent(client, validMessage);
          break;
      }
    } catch (error) {
      console.error('Error handling message:', error);
      this.sendError(client, 'INTERNAL_ERROR', 'Internal server error');
    }
  }

  private handleHello(client: ClientConnection, message: HelloMessage): void {
    client.actorId = message.actorId;
    client.isAuthenticated = true;
    client.lastSeenSeq = message.lastSeenSeq;

    console.log(`Client authenticated: ${client.actorId}, lastSeenSeq: ${message.lastSeenSeq}`);

    // Send WELCOME
    const currentSeq = this.eventStore.getCurrentSeq();
    this.send(client, {
      type: 'WELCOME',
      serverTime: Date.now(),
      currentSeq,
    });

    // Send missed events (SYNC)
    this.sendSyncEvents(client, message.lastSeenSeq);
  }

  private sendSyncEvents(client: ClientConnection, afterSeq: number): void {
    const events = this.eventStore.getEventsAfter(afterSeq, MAX_EVENTS_PER_SYNC);
    const hasMore = this.eventStore.hasMoreEventsAfter(afterSeq, MAX_EVENTS_PER_SYNC);

    if (events.length > 0 || afterSeq === 0) {
      this.send(client, {
        type: 'SYNC',
        events,
        hasMore,
      });

      // If there are more events, the client should request them
      // by sending another HELLO with updated lastSeenSeq
      if (events.length > 0) {
        client.lastSeenSeq = events[events.length - 1].serverSeq;
      }
    }
  }

  private handleEvent(client: ClientConnection, message: EventMessage): void {
    if (!client.isAuthenticated) {
      this.sendError(client, 'VALIDATION_ERROR', 'Must send HELLO before events');
      return;
    }

    // Verify actorId matches
    if (message.event.actorId !== client.actorId) {
      this.sendError(
        client,
        'VALIDATION_ERROR',
        'Event actorId must match authenticated actorId',
        message.event.eventId
      );
      return;
    }

    // Store event (handles deduplication)
    const storedEvent = this.eventStore.storeEvent(message.event);

    if (storedEvent === null) {
      // Duplicate event - send error but don't disconnect
      this.sendError(
        client,
        'DUPLICATE_EVENT',
        'Event already processed',
        message.event.eventId
      );
      return;
    }

    console.log(
      `Event stored: ${storedEvent.type} ${storedEvent.entityId} (seq: ${storedEvent.serverSeq})`
    );

    // Send ACK to the sender
    this.send(client, {
      type: 'ACK',
      eventId: storedEvent.eventId,
      serverSeq: storedEvent.serverSeq,
    });

    // Broadcast to all other connected clients
    this.broadcast(client.connectionId, {
      type: 'BROADCAST',
      event: storedEvent,
    });
  }

  private handleDisconnect(client: ClientConnection): void {
    console.log(`Client disconnected: ${client.connectionId} (${client.actorId || 'unauthenticated'})`);
    this.clients.delete(client.connectionId);

    if (client.actorId) {
      this.rateLimiter.removeClient(client.actorId);
    }
  }

  private handleError(client: ClientConnection, error: Error): void {
    console.error(`WebSocket error for ${client.connectionId}:`, error.message);
  }

  private send(client: ClientConnection, message: ServerMessage): void {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(JSON.stringify(message));
    }
  }

  private sendError(
    client: ClientConnection,
    code: 'INVALID_MESSAGE' | 'VALIDATION_ERROR' | 'RATE_LIMITED' | 'MESSAGE_TOO_LARGE' | 'DUPLICATE_EVENT' | 'INTERNAL_ERROR',
    message: string,
    eventId?: string
  ): void {
    this.send(client, {
      type: 'ERROR',
      code,
      message,
      eventId,
    });
  }

  private broadcast(excludeConnectionId: string, message: ServerMessage): void {
    const messageStr = JSON.stringify(message);
    for (const [connectionId, client] of this.clients) {
      if (connectionId !== excludeConnectionId && client.isAuthenticated && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(messageStr);
      }
    }
  }

  /**
   * Get number of connected clients
   */
  getClientCount(): number {
    return this.clients.size;
  }

  /**
   * Get number of authenticated clients
   */
  getAuthenticatedClientCount(): number {
    let count = 0;
    for (const client of this.clients.values()) {
      if (client.isAuthenticated) count++;
    }
    return count;
  }
}
