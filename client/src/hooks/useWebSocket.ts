import { useEffect, useRef, useCallback, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import type {
  ConnectionStatus,
  ServerMessage,
  ClientMessage,
  ClientEvent,
  ServerEvent,
  AppState,
  NotePayload,
} from '@p2p-sync/shared';
import { createInitialState, applyEvent, applyEvents } from '@p2p-sync/shared';

const WS_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:3001';
const MAX_RECONNECT_DELAY = 30000;
const INITIAL_RECONNECT_DELAY = 1000;
const MAX_EVENT_CACHE_SIZE = 10000;

interface UseWebSocketOptions {
  actorId: string;
}

interface UseWebSocketResult {
  state: AppState;
  connectionStatus: ConnectionStatus;
  pendingEvents: ClientEvent[];
  eventLog: ServerEvent[];
  createNote: (payload: NotePayload) => void;
  updateNote: (entityId: string, payload: NotePayload) => void;
  deleteNote: (entityId: string) => void;
}

export function useWebSocket({ actorId }: UseWebSocketOptions): UseWebSocketResult {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<number | null>(null);
  const reconnectDelayRef = useRef(INITIAL_RECONNECT_DELAY);

  const [state, setState] = useState<AppState>(createInitialState);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');
  const [pendingEvents, setPendingEvents] = useState<ClientEvent[]>([]);
  const [eventLog, setEventLog] = useState<ServerEvent[]>([]);

  // Track applied event IDs to prevent duplicates
  const appliedEventIdsRef = useRef<Set<string>>(new Set());

  // Track last applied sequence for reconnect
  const lastAppliedSeqRef = useRef(0);

  const addToEventCache = useCallback((eventId: string) => {
    appliedEventIdsRef.current.add(eventId);
    // Bounded cache - remove oldest entries if too large
    if (appliedEventIdsRef.current.size > MAX_EVENT_CACHE_SIZE) {
      const iterator = appliedEventIdsRef.current.values();
      const toDelete = Math.floor(MAX_EVENT_CACHE_SIZE / 10);
      for (let i = 0; i < toDelete; i++) {
        const val = iterator.next().value;
        if (val) {
          appliedEventIdsRef.current.delete(val);
        }
      }
    }
  }, []);

  const send = useCallback((message: ClientMessage) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(message));
    }
  }, []);

  const handleServerMessage = useCallback(
    (message: ServerMessage) => {
      switch (message.type) {
        case 'WELCOME':
          console.log('Received WELCOME, currentSeq:', message.currentSeq);
          setConnectionStatus('connected');
          break;

        case 'SYNC': {
          console.log(`Received SYNC with ${message.events.length} events`);
          setState((prev) => {
            const newState = applyEvents(prev, message.events);
            lastAppliedSeqRef.current = newState.lastAppliedSeq;
            return newState;
          });
          message.events.forEach((e) => addToEventCache(e.eventId));
          setEventLog((prev) => [...prev, ...message.events].slice(-1000));
          setConnectionStatus('synced');
          break;
        }

        case 'BROADCAST': {
          const event = message.event;
          console.log(`Received BROADCAST: ${event.type} (seq: ${event.serverSeq})`);

          // Check if we've already applied this event
          if (appliedEventIdsRef.current.has(event.eventId)) {
            console.log('Skipping duplicate event:', event.eventId);
            return;
          }

          setState((prev) => {
            const newState = applyEvent(prev, event);
            lastAppliedSeqRef.current = newState.lastAppliedSeq;
            return newState;
          });
          addToEventCache(event.eventId);
          setEventLog((prev) => [...prev, event].slice(-1000));

          // Remove from pending if it was our event
          if (event.actorId === actorId) {
            setPendingEvents((prev) => prev.filter((e) => e.eventId !== event.eventId));
          }
          break;
        }

        case 'ACK':
          console.log(`Event acknowledged: ${message.eventId} (seq: ${message.serverSeq})`);
          // ACK means our event was accepted - it will come back as BROADCAST
          break;

        case 'ERROR':
          console.error(`Server error: ${message.code} - ${message.message}`);
          if (message.eventId) {
            // Remove failed event from pending
            setPendingEvents((prev) => prev.filter((e) => e.eventId !== message.eventId));
          }
          break;
      }
    },
    [actorId, addToEventCache]
  );

  const connect = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      return;
    }

    console.log('Connecting to WebSocket...');
    setConnectionStatus('connecting');

    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => {
      console.log('WebSocket connected, sending HELLO');
      reconnectDelayRef.current = INITIAL_RECONNECT_DELAY;

      // Send HELLO with last known sequence
      send({
        type: 'HELLO',
        actorId,
        lastSeenSeq: lastAppliedSeqRef.current,
      });

      // Resend any pending events
      pendingEvents.forEach((event) => {
        send({ type: 'EVENT', event });
      });
    };

    ws.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data) as ServerMessage;
        handleServerMessage(message);
      } catch (error) {
        console.error('Failed to parse server message:', error);
      }
    };

    ws.onclose = (event) => {
      console.log(`WebSocket closed: ${event.code} ${event.reason}`);
      wsRef.current = null;

      if (event.code !== 1000) {
        // Not a clean close - schedule reconnect
        setConnectionStatus('reconnecting');
        const delay = reconnectDelayRef.current;
        console.log(`Reconnecting in ${delay}ms...`);

        reconnectTimeoutRef.current = window.setTimeout(() => {
          reconnectDelayRef.current = Math.min(reconnectDelayRef.current * 2, MAX_RECONNECT_DELAY);
          connect();
        }, delay);
      } else {
        setConnectionStatus('disconnected');
      }
    };

    ws.onerror = (error) => {
      console.error('WebSocket error:', error);
    };
  }, [actorId, send, handleServerMessage, pendingEvents]);

  // Initial connection
  useEffect(() => {
    connect();

    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close(1000, 'Component unmounting');
      }
    };
  }, [connect]);

  // Event creation functions
  const createEvent = useCallback(
    (type: 'CREATE' | 'UPDATE' | 'DELETE', entityId: string, payload: NotePayload | undefined) => {
      const event: ClientEvent = {
        eventId: uuidv4(),
        actorId,
        entityId,
        type,
        timestamp: Date.now(),
        payload: payload || {},
      };

      // Optimistic update - add to pending
      setPendingEvents((prev) => [...prev, event]);

      // Send to server
      send({ type: 'EVENT', event });

      return event;
    },
    [actorId, send]
  );

  const createNote = useCallback(
    (payload: NotePayload) => {
      const entityId = uuidv4();
      createEvent('CREATE', entityId, payload);
    },
    [createEvent]
  );

  const updateNote = useCallback(
    (entityId: string, payload: NotePayload) => {
      createEvent('UPDATE', entityId, payload);
    },
    [createEvent]
  );

  const deleteNote = useCallback(
    (entityId: string) => {
      createEvent('DELETE', entityId, undefined);
    },
    [createEvent]
  );

  return {
    state,
    connectionStatus,
    pendingEvents,
    eventLog,
    createNote,
    updateNote,
    deleteNote,
  };
}
