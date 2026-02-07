import Database from 'better-sqlite3';
import type { ServerEvent, ClientEvent } from '@p2p-sync/shared';
import path from 'path';
import fs from 'fs';

export class EventStore {
  private db: Database.Database;
  private insertStmt: Database.Statement;
  private getAfterSeqStmt: Database.Statement;
  private getByEventIdStmt: Database.Statement;
  private getMaxSeqStmt: Database.Statement;
  private currentSeq: number;

  constructor(dbPath: string = './data/events.db') {
    // Ensure data directory exists
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');

    this.initSchema();
    this.insertStmt = this.prepareInsert();
    this.getAfterSeqStmt = this.prepareGetAfterSeq();
    this.getByEventIdStmt = this.prepareGetByEventId();
    this.getMaxSeqStmt = this.prepareGetMaxSeq();

    // Initialize current sequence number
    this.currentSeq = this.getMaxSequence();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        server_seq INTEGER PRIMARY KEY,
        event_id TEXT UNIQUE NOT NULL,
        actor_id TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        type TEXT NOT NULL,
        timestamp INTEGER NOT NULL,
        payload TEXT NOT NULL,
        created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000)
      );

      CREATE INDEX IF NOT EXISTS idx_events_event_id ON events(event_id);
      CREATE INDEX IF NOT EXISTS idx_events_entity_id ON events(entity_id);
      CREATE INDEX IF NOT EXISTS idx_events_server_seq ON events(server_seq);
    `);
  }

  private prepareInsert(): Database.Statement {
    return this.db.prepare(`
      INSERT INTO events (server_seq, event_id, actor_id, entity_id, type, timestamp, payload)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
  }

  private prepareGetAfterSeq(): Database.Statement {
    return this.db.prepare(`
      SELECT server_seq, event_id, actor_id, entity_id, type, timestamp, payload
      FROM events
      WHERE server_seq > ?
      ORDER BY server_seq ASC
      LIMIT ?
    `);
  }

  private prepareGetByEventId(): Database.Statement {
    return this.db.prepare(`
      SELECT server_seq, event_id, actor_id, entity_id, type, timestamp, payload
      FROM events
      WHERE event_id = ?
    `);
  }

  private prepareGetMaxSeq(): Database.Statement {
    return this.db.prepare(`
      SELECT COALESCE(MAX(server_seq), 0) as max_seq FROM events
    `);
  }

  /**
   * Checks if an event with the given eventId already exists (deduplication)
   */
  hasEvent(eventId: string): boolean {
    const row = this.getByEventIdStmt.get(eventId);
    return row !== undefined;
  }

  /**
   * Gets the current maximum sequence number
   */
  getMaxSequence(): number {
    const row = this.getMaxSeqStmt.get() as { max_seq: number };
    return row.max_seq;
  }

  /**
   * Gets the current sequence number (in-memory, faster than DB query)
   */
  getCurrentSeq(): number {
    return this.currentSeq;
  }

  /**
   * Stores an event and assigns it the next serverSeq.
   * Returns the complete ServerEvent with serverSeq assigned.
   * Returns null if the event already exists (duplicate).
   */
  storeEvent(event: ClientEvent): ServerEvent | null {
    // Check for duplicate
    if (this.hasEvent(event.eventId)) {
      return null;
    }

    // Assign next sequence number
    const serverSeq = ++this.currentSeq;

    const payloadJson = JSON.stringify(event.payload);

    try {
      this.insertStmt.run(
        serverSeq,
        event.eventId,
        event.actorId,
        event.entityId,
        event.type,
        event.timestamp,
        payloadJson
      );

      return {
        ...event,
        serverSeq,
      };
    } catch (error) {
      // Rollback sequence on error
      this.currentSeq--;
      throw error;
    }
  }

  /**
   * Gets all events after a given sequence number.
   * Used for syncing clients that have missed events.
   */
  getEventsAfter(afterSeq: number, limit: number = 1000): ServerEvent[] {
    const rows = this.getAfterSeqStmt.all(afterSeq, limit) as Array<{
      server_seq: number;
      event_id: string;
      actor_id: string;
      entity_id: string;
      type: string;
      timestamp: number;
      payload: string;
    }>;

    return rows.map((row) => ({
      serverSeq: row.server_seq,
      eventId: row.event_id,
      actorId: row.actor_id,
      entityId: row.entity_id,
      type: row.type as 'CREATE' | 'UPDATE' | 'DELETE',
      timestamp: row.timestamp,
      payload: JSON.parse(row.payload),
    }));
  }

  /**
   * Checks if there are more events after the given sequence
   */
  hasMoreEventsAfter(afterSeq: number, batchSize: number): boolean {
    const count = this.db
      .prepare('SELECT COUNT(*) as count FROM events WHERE server_seq > ?')
      .get(afterSeq) as { count: number };
    return count.count > batchSize;
  }

  /**
   * Closes the database connection
   */
  close(): void {
    this.db.close();
  }
}
