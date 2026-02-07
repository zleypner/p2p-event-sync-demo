import { useActorId } from './hooks/useActorId';
import { useWebSocket } from './hooks/useWebSocket';
import { ConnectionStatus } from './components/ConnectionStatus';
import { CreateNote } from './components/CreateNote';
import { NoteList } from './components/NoteList';
import { DebugPanel } from './components/DebugPanel';

function App() {
  const actorId = useActorId();
  const { state, connectionStatus, pendingEvents, eventLog, createNote, updateNote, deleteNote } =
    useWebSocket({ actorId });

  const isConnected = connectionStatus === 'connected' || connectionStatus === 'synced';

  return (
    <div
      style={{
        minHeight: '100vh',
        backgroundColor: '#0f172a',
        color: '#e2e8f0',
        padding: '24px',
      }}
    >
      <div style={{ maxWidth: '800px', margin: '0 auto' }}>
        {/* Header */}
        <header style={{ marginBottom: '32px' }}>
          <h1
            style={{
              fontSize: '28px',
              fontWeight: 'bold',
              marginBottom: '16px',
              color: '#f8fafc',
            }}
          >
            P2P Event Sync Demo
          </h1>
          <ConnectionStatus status={connectionStatus} actorId={actorId} />
        </header>

        {/* Main Content */}
        <main>
          <div style={{ marginBottom: '24px' }}>
            <CreateNote onCreate={createNote} disabled={!isConnected} />
          </div>

          <NoteList state={state} actorId={actorId} onUpdate={updateNote} onDelete={deleteNote} />
        </main>

        {/* Info */}
        <footer
          style={{
            marginTop: '48px',
            padding: '16px',
            backgroundColor: '#1e293b',
            borderRadius: '8px',
            fontSize: '14px',
            color: '#94a3b8',
          }}
        >
          <p style={{ margin: 0 }}>
            Open this page in multiple browser windows to see real-time sync in action. Each window
            gets a unique actor ID and can create, edit, and delete notes. All changes are
            synchronized across all connected clients.
          </p>
        </footer>

        {/* Debug Panel */}
        <DebugPanel state={state} pendingEvents={pendingEvents} eventLog={eventLog} />
      </div>
    </div>
  );
}

export default App;
