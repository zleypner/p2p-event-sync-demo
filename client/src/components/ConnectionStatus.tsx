import type { ConnectionStatus as Status } from '@p2p-sync/shared';

interface Props {
  status: Status;
  actorId: string;
}

const statusConfig: Record<Status, { color: string; text: string; emoji: string }> = {
  disconnected: { color: '#dc2626', text: 'Disconnected', emoji: '🔴' },
  connecting: { color: '#f59e0b', text: 'Connecting...', emoji: '🟡' },
  connected: { color: '#3b82f6', text: 'Connected', emoji: '🔵' },
  reconnecting: { color: '#f59e0b', text: 'Reconnecting...', emoji: '🟡' },
  synced: { color: '#22c55e', text: 'Synced', emoji: '🟢' },
};

export function ConnectionStatus({ status, actorId }: Props) {
  const config = statusConfig[status];

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        padding: '12px 16px',
        backgroundColor: '#1e293b',
        borderRadius: '8px',
        color: '#e2e8f0',
        fontFamily: 'monospace',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span>{config.emoji}</span>
        <span style={{ color: config.color, fontWeight: 'bold' }}>{config.text}</span>
      </div>
      <div style={{ borderLeft: '1px solid #475569', paddingLeft: '12px', fontSize: '12px' }}>
        Actor: <code style={{ color: '#94a3b8' }}>{actorId.slice(0, 8)}...</code>
      </div>
    </div>
  );
}
