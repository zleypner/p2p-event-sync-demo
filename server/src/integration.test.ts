import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { WebSocketServer, WebSocket } from 'ws';
import http from 'http';
import { v4 as uuidv4 } from 'uuid';
import { EventStore } from './database';
import { RateLimiter } from './rate-limiter';
import { WebSocketHandler } from './ws-handler';
import type {
  ClientMessage,
  ServerMessage,
  ClientEvent,
  ServerEvent,
} from '@p2p-sync/shared';
import { createInitialState, applyEvents, applyEvent } from '@p2p-sync/shared';
import fs from 'fs';

const TEST_PORT = 3099;
const TEST_DB_PATH = './data/integration-test.db';

interface TestClient {
  id: string;
  ws: WebSocket;
  receivedMessages: ServerMessage[];
  receivedEvents: ServerEvent[];
}

function createTestClient(port: number): Promise<TestClient> {
  return new Promise((resolve, reject) => {
    const id = uuidv4();
    const ws = new WebSocket(`ws://localhost:${port}`);
    const client: TestClient = {
      id,
      ws,
      receivedMessages: [],
      receivedEvents: [],
    };

    ws.on('open', () => resolve(client));
    ws.on('error', reject);
    ws.on('message', (data) => {
      const message = JSON.parse(data.toString()) as ServerMessage;
      client.receivedMessages.push(message);
      if (message.type === 'BROADCAST') {
        client.receivedEvents.push(message.event);
      } else if (message.type === 'SYNC') {
        client.receivedEvents.push(...message.events);
      }
    });
  });
}

function sendMessage(client: TestClient, message: ClientMessage): void {
  client.ws.send(JSON.stringify(message));
}

function waitForMessage(
  client: TestClient,
  predicate: (msg: ServerMessage) => boolean,
  timeout = 5000
): Promise<ServerMessage> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Timeout waiting for message'));
    }, timeout);

    const check = () => {
      const found = client.receivedMessages.find(predicate);
      if (found) {
        clearTimeout(timer);
        resolve(found);
        return true;
      }
      return false;
    };

    if (check()) return;

    const originalOnMessage = client.ws.onmessage;
    client.ws.onmessage = (event) => {
      if (originalOnMessage) {
        (originalOnMessage as (event: unknown) => void)(event);
      }
      check();
    };
  });
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Integration Tests', () => {
  let server: http.Server;
  let wss: WebSocketServer;
  let eventStore: EventStore;
  let rateLimiter: RateLimiter;
  let wsHandler: WebSocketHandler;
  let clients: TestClient[] = [];

  beforeAll(async () => {
    // Clean up test database
    try {
      fs.unlinkSync(TEST_DB_PATH);
    } catch {
      // Ignore
    }

    eventStore = new EventStore(TEST_DB_PATH);
    rateLimiter = new RateLimiter();

    server = http.createServer();
    wss = new WebSocketServer({ server });
    wsHandler = new WebSocketHandler(wss, eventStore, rateLimiter);

    await new Promise<void>((resolve) => {
      server.listen(TEST_PORT, resolve);
    });
  });

  afterAll(async () => {
    for (const client of clients) {
      client.ws.close();
    }
    clients = [];

    await new Promise<void>((resolve) => {
      wss.close(() => {
        server.close(() => {
          eventStore.close();
          rateLimiter.destroy();
          try {
            fs.unlinkSync(TEST_DB_PATH);
          } catch {
            // Ignore
          }
          resolve();
        });
      });
    });
  });

  beforeEach(() => {
    // Clear received messages for existing clients
    for (const client of clients) {
      client.receivedMessages = [];
      client.receivedEvents = [];
    }
  });

  describe('Basic handshake', () => {
    it('client receives WELCOME after HELLO', async () => {
      const client = await createTestClient(TEST_PORT);
      clients.push(client);

      sendMessage(client, {
        type: 'HELLO',
        actorId: client.id,
        lastSeenSeq: 0,
      });

      const welcome = await waitForMessage(client, (msg) => msg.type === 'WELCOME');
      expect(welcome.type).toBe('WELCOME');
      if (welcome.type === 'WELCOME') {
        expect(welcome.serverTime).toBeGreaterThan(0);
        expect(welcome.currentSeq).toBeGreaterThanOrEqual(0);
      }
    });
  });

  describe('Event synchronization', () => {
    it('event from one client is broadcast to another', async () => {
      const client1 = await createTestClient(TEST_PORT);
      const client2 = await createTestClient(TEST_PORT);
      clients.push(client1, client2);

      // Both clients authenticate
      sendMessage(client1, { type: 'HELLO', actorId: client1.id, lastSeenSeq: 0 });
      sendMessage(client2, { type: 'HELLO', actorId: client2.id, lastSeenSeq: 0 });

      await waitForMessage(client1, (msg) => msg.type === 'WELCOME');
      await waitForMessage(client2, (msg) => msg.type === 'WELCOME');
      await wait(100); // Wait for SYNC messages

      // Client 1 sends an event
      const event: ClientEvent = {
        eventId: uuidv4(),
        actorId: client1.id,
        entityId: uuidv4(),
        type: 'CREATE',
        timestamp: Date.now(),
        payload: { title: 'Test Note', content: 'Test Content' },
      };

      sendMessage(client1, { type: 'EVENT', event });

      // Client 1 should receive ACK
      const ack = await waitForMessage(client1, (msg) => msg.type === 'ACK');
      expect(ack.type).toBe('ACK');

      // Client 2 should receive BROADCAST
      const broadcast = await waitForMessage(client2, (msg) => msg.type === 'BROADCAST');
      expect(broadcast.type).toBe('BROADCAST');
      if (broadcast.type === 'BROADCAST') {
        expect(broadcast.event.eventId).toBe(event.eventId);
        expect(broadcast.event.serverSeq).toBeGreaterThan(0);
      }
    });
  });

  describe('Deduplication', () => {
    it('duplicate events are rejected', async () => {
      const client = await createTestClient(TEST_PORT);
      clients.push(client);

      sendMessage(client, { type: 'HELLO', actorId: client.id, lastSeenSeq: 0 });
      await waitForMessage(client, (msg) => msg.type === 'WELCOME');

      const eventId = uuidv4();
      const event: ClientEvent = {
        eventId,
        actorId: client.id,
        entityId: uuidv4(),
        type: 'CREATE',
        timestamp: Date.now(),
        payload: { title: 'Test', content: 'Test' },
      };

      // Send same event twice
      sendMessage(client, { type: 'EVENT', event });
      await waitForMessage(client, (msg) => msg.type === 'ACK');

      sendMessage(client, { type: 'EVENT', event });
      const error = await waitForMessage(
        client,
        (msg) => msg.type === 'ERROR' && msg.code === 'DUPLICATE_EVENT'
      );

      expect(error.type).toBe('ERROR');
      if (error.type === 'ERROR') {
        expect(error.code).toBe('DUPLICATE_EVENT');
      }
    });
  });

  describe('State convergence', () => {
    it('two clients converge on same state after receiving same events', async () => {
      const client1 = await createTestClient(TEST_PORT);
      const client2 = await createTestClient(TEST_PORT);
      clients.push(client1, client2);

      // Authenticate both
      sendMessage(client1, { type: 'HELLO', actorId: client1.id, lastSeenSeq: 0 });
      sendMessage(client2, { type: 'HELLO', actorId: client2.id, lastSeenSeq: 0 });

      await waitForMessage(client1, (msg) => msg.type === 'WELCOME');
      await waitForMessage(client2, (msg) => msg.type === 'WELCOME');
      await wait(100);

      const noteId = uuidv4();

      // Client 1 creates a note
      const createEvent: ClientEvent = {
        eventId: uuidv4(),
        actorId: client1.id,
        entityId: noteId,
        type: 'CREATE',
        timestamp: Date.now(),
        payload: { title: 'Shared Note', content: 'Original content' },
      };

      sendMessage(client1, { type: 'EVENT', event: createEvent });
      const ack1 = await waitForMessage(client1, (msg) => msg.type === 'ACK');

      // Client 2 should receive the broadcast
      await waitForMessage(client2, (msg) => msg.type === 'BROADCAST' && msg.event.entityId === noteId);
      await wait(100);

      // Client 2 updates the note
      const updateEvent: ClientEvent = {
        eventId: uuidv4(),
        actorId: client2.id,
        entityId: noteId,
        type: 'UPDATE',
        timestamp: Date.now(),
        payload: { title: 'Updated Note', content: 'Updated content' },
      };

      sendMessage(client2, { type: 'EVENT', event: updateEvent });
      const ack2 = await waitForMessage(client2, (msg) => msg.type === 'ACK');

      // Client 1 should receive the update broadcast
      await waitForMessage(client1, (msg) => msg.type === 'BROADCAST' && msg.event.type === 'UPDATE');
      await wait(100);

      // Verify both events were stored with correct ordering
      expect(ack1.type).toBe('ACK');
      expect(ack2.type).toBe('ACK');

      if (ack1.type === 'ACK' && ack2.type === 'ACK') {
        expect(ack1.serverSeq).toBeLessThan(ack2.serverSeq);
      }

      // Get events from server and verify convergence
      const allEvents = eventStore.getEventsAfter(0, 1000);
      const noteEvents = allEvents.filter((e) => e.entityId === noteId);

      expect(noteEvents.length).toBe(2);
      expect(noteEvents[0].type).toBe('CREATE');
      expect(noteEvents[1].type).toBe('UPDATE');

      // Both clients can build the same final state from server events
      const sortedEvents = [...noteEvents].sort((a, b) => a.serverSeq - b.serverSeq);

      let finalState = createInitialState();
      for (const event of sortedEvents) {
        finalState = { ...finalState, lastAppliedSeq: event.serverSeq - 1 };
        finalState = applyEvent(finalState, event);
      }

      const note = finalState.notes.get(noteId);
      expect(note).toBeDefined();
      expect(note?.title).toBe('Updated Note');
      expect(note?.content).toBe('Updated content');
    });
  });

  describe('Reconnection and resync', () => {
    it('client receives missed events on reconnect', async () => {
      const client1 = await createTestClient(TEST_PORT);
      clients.push(client1);

      // Client 1 connects and creates some events
      sendMessage(client1, { type: 'HELLO', actorId: client1.id, lastSeenSeq: 0 });
      await waitForMessage(client1, (msg) => msg.type === 'WELCOME');

      const noteIds = [uuidv4(), uuidv4(), uuidv4()];

      for (const noteId of noteIds) {
        const event: ClientEvent = {
          eventId: uuidv4(),
          actorId: client1.id,
          entityId: noteId,
          type: 'CREATE',
          timestamp: Date.now(),
          payload: { title: `Note ${noteId.slice(0, 4)}`, content: 'Content' },
        };
        sendMessage(client1, { type: 'EVENT', event });
        await waitForMessage(client1, (msg) => msg.type === 'ACK');
      }

      // New client connects with lastSeenSeq: 0
      const client2 = await createTestClient(TEST_PORT);
      clients.push(client2);

      sendMessage(client2, { type: 'HELLO', actorId: client2.id, lastSeenSeq: 0 });

      await waitForMessage(client2, (msg) => msg.type === 'WELCOME');
      const sync = await waitForMessage(client2, (msg) => msg.type === 'SYNC');

      expect(sync.type).toBe('SYNC');
      if (sync.type === 'SYNC') {
        // Should receive all 3 events
        expect(sync.events.length).toBeGreaterThanOrEqual(3);
      }
    });
  });

  describe('Ordering guarantees', () => {
    it('events are assigned strictly increasing serverSeq', async () => {
      const client = await createTestClient(TEST_PORT);
      clients.push(client);

      sendMessage(client, { type: 'HELLO', actorId: client.id, lastSeenSeq: 0 });
      await waitForMessage(client, (msg) => msg.type === 'WELCOME');
      await wait(100);

      const initialSeq = eventStore.getCurrentSeq();

      // Send multiple events quickly
      const eventCount = 5;
      const events: ClientEvent[] = [];

      for (let i = 0; i < eventCount; i++) {
        const event: ClientEvent = {
          eventId: uuidv4(),
          actorId: client.id,
          entityId: uuidv4(),
          type: 'CREATE',
          timestamp: Date.now(),
          payload: { title: `Note ${i}`, content: `Content ${i}` },
        };
        events.push(event);
        sendMessage(client, { type: 'EVENT', event });
      }

      // Wait for all ACKs
      await wait(500);

      // Verify sequence numbers are monotonically increasing
      const storedEvents = eventStore.getEventsAfter(initialSeq, 100);
      expect(storedEvents.length).toBe(eventCount);

      for (let i = 1; i < storedEvents.length; i++) {
        expect(storedEvents[i].serverSeq).toBe(storedEvents[i - 1].serverSeq + 1);
      }
    });
  });
});
