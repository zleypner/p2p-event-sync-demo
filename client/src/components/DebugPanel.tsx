import { useState } from 'react';
import type { ServerEvent, ClientEvent, AppState } from '@p2p-sync/shared';

interface Props {
  state: AppState;
  pendingEvents: ClientEvent[];
  eventLog: ServerEvent[];
}

export function DebugPanel({ state, pendingEvents, eventLog }: Props) {
  const [isExpanded, setIsExpanded] = useState(false);

  if (!isExpanded) {
    return (
      <button
        onClick={() => setIsExpanded(true)}
        style={{
          position: 'fixed',
          bottom: '16px',
          right: '16px',
          padding: '8px 16px',
          backgroundColor: '#0f172a',
          border: '1px solid #334155',
          borderRadius: '4px',
          color: '#94a3b8',
          cursor: 'pointer',
          fontSize: '12px',
          fontFamily: 'monospace',
        }}
      >
        Debug ({eventLog.length})
      </button>
    );
  }

  return (
    <div
      style={{
        position: 'fixed',
        bottom: '16px',
        right: '16px',
        width: '400px',
        maxHeight: '60vh',
        backgroundColor: '#0f172a',
        border: '1px solid #334155',
        borderRadius: '8px',
        overflow: 'hidden',
        fontFamily: 'monospace',
        fontSize: '11px',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '8px 12px',
          backgroundColor: '#1e293b',
          borderBottom: '1px solid #334155',
        }}
      >
        <span style={{ color: '#e2e8f0' }}>Debug Panel</span>
        <button
          onClick={() => setIsExpanded(false)}
          style={{
            background: 'none',
            border: 'none',
            color: '#94a3b8',
            cursor: 'pointer',
            fontSize: '14px',
          }}
        >
          Close
        </button>
      </div>

      <div style={{ padding: '12px', overflowY: 'auto', maxHeight: 'calc(60vh - 40px)' }}>
        {/* State Summary */}
        <div style={{ marginBottom: '16px' }}>
          <div style={{ color: '#3b82f6', marginBottom: '4px' }}>State</div>
          <div style={{ color: '#94a3b8' }}>
            Last Applied Seq: {state.lastAppliedSeq}
            <br />
            Notes Count: {state.notes.size}
            <br />
            Pending Events: {pendingEvents.length}
          </div>
        </div>

        {/* Pending Events */}
        {pendingEvents.length > 0 && (
          <div style={{ marginBottom: '16px' }}>
            <div style={{ color: '#f59e0b', marginBottom: '4px' }}>Pending Events</div>
            {pendingEvents.map((event) => (
              <div
                key={event.eventId}
                style={{
                  padding: '4px 8px',
                  marginBottom: '4px',
                  backgroundColor: '#1e293b',
                  borderRadius: '4px',
                  color: '#fbbf24',
                }}
              >
                {event.type} {event.entityId.slice(0, 8)}...
              </div>
            ))}
          </div>
        )}

        {/* Event Log */}
        <div>
          <div style={{ color: '#22c55e', marginBottom: '4px' }}>
            Event Log (last {Math.min(eventLog.length, 50)})
          </div>
          <div style={{ maxHeight: '200px', overflowY: 'auto' }}>
            {eventLog
              .slice(-50)
              .reverse()
              .map((event) => (
                <div
                  key={event.eventId}
                  style={{
                    padding: '4px 8px',
                    marginBottom: '2px',
                    backgroundColor: '#1e293b',
                    borderRadius: '4px',
                    color: '#94a3b8',
                  }}
                >
                  <span style={{ color: '#64748b' }}>#{event.serverSeq}</span>{' '}
                  <span
                    style={{
                      color:
                        event.type === 'CREATE'
                          ? '#22c55e'
                          : event.type === 'UPDATE'
                            ? '#3b82f6'
                            : '#ef4444',
                    }}
                  >
                    {event.type}
                  </span>{' '}
                  <span style={{ color: '#64748b' }}>{event.entityId.slice(0, 8)}...</span>
                </div>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
