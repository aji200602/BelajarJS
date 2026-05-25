import React, { useState } from 'react';
import { useWhiteboard } from './hooks/useWhiteboard';
import { WhiteboardCanvas } from './components/WhiteboardCanvas';
import { Toolbar } from './components/Toolbar';

function App() {
  const [boardId, setBoardId] = useState<string | null>(null);
  const [selectedTool, setSelectedTool] = useState('rectangle');
  const [selectedColor, setSelectedColor] = useState('#000000');
  const [strokeWidth, setStrokeWidth] = useState(2);
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);

  const {
    objects,
    connected,
    clientId,
    createObject,
    updateObject,
    deleteObject,
    createBoard
  } = useWhiteboard(boardId);

  const handleCreateBoard = async () => {
    try {
      const name = prompt('Enter board name:') || 'My Whiteboard';
      const newBoardId = await createBoard(name);
      setBoardId(newBoardId);
      console.log('Board created:', newBoardId);
    } catch (error) {
      console.error('Failed to create board:', error);
      alert('Failed to create board. Make sure the backend is running on port 8000.');
    }
  };

  const handleJoinBoard = async () => {
    const inputBoardId = prompt('Enter board ID to join:');
    if (inputBoardId) {
      setBoardId(inputBoardId);
    }
  };

  const handleDeleteSelected = () => {
    if (selectedObjectId) {
      deleteObject(selectedObjectId);
      setSelectedObjectId(null);
    }
  };

  // If no board selected, show welcome screen
  if (!boardId) {
    return (
      <div style={styles.welcomeContainer}>
        <div style={styles.welcomeCard}>
          <h1 style={styles.title}>🎨 Collaborative Whiteboard</h1>
          <p style={styles.subtitle}>
            Real-time collaborative whiteboard with CRDT-based conflict resolution
          </p>
          
          <div style={styles.buttonGroup}>
            <button onClick={handleCreateBoard} style={styles.primaryButton}>
              Create New Board
            </button>
            <button onClick={handleJoinBoard} style={styles.secondaryButton}>
              Join Existing Board
            </button>
          </div>

          <div style={styles.features}>
            <h3 style={styles.featuresTitle}>Features:</h3>
            <ul style={styles.featuresList}>
              <li>✓ Real-time collaboration via WebSocket</li>
              <li>✓ CRDT-based conflict resolution</li>
              <li>✓ Multiple drawing tools (rectangle, circle, line, freehand, text)</li>
              <li>✓ Color selection and stroke width control</li>
              <li>✓ Object selection and drag-to-move</li>
              <li>✓ Persistent storage with SQLite</li>
            </ul>
          </div>

          <div style={styles.instructions}>
            <h3 style={styles.instructionsTitle}>How to run:</h3>
            <ol style={styles.instructionsList}>
              <li>Start backend: <code>cd backend && uvicorn main:app --reload</code></li>
              <li>Start frontend: <code>cd frontend && npm run dev</code></li>
              <li>Open multiple browser tabs to test collaboration!</li>
            </ol>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={styles.appContainer}>
      {/* Connection Status */}
      <div style={{
        ...styles.connectionStatus,
        backgroundColor: connected ? '#dcfce7' : '#fee2e2',
        color: connected ? '#166534' : '#991b1b'
      }}>
        {connected ? '🟢 Connected' : '🔴 Disconnected'} 
        {clientId && <span style={styles.clientId}> • Client: {clientId.substr(0, 20)}...</span>}
      </div>

      {/* Board Info */}
      <div style={styles.boardInfo}>
        Board ID: <code>{boardId}</code>
        <button 
          onClick={() => {
            navigator.clipboard.writeText(boardId);
            alert('Board ID copied to clipboard!');
          }}
          style={styles.copyButton}
        >
          📋 Copy
        </button>
      </div>

      {/* Objects Count */}
      <div style={styles.objectsCount}>
        Objects: {objects.length}
      </div>

      {/* Toolbar */}
      <Toolbar
        selectedTool={selectedTool}
        onSelectTool={setSelectedTool}
        selectedColor={selectedColor}
        onSelectColor={setSelectedColor}
        strokeWidth={strokeWidth}
        onStrokeWidthChange={setStrokeWidth}
        onDeleteSelected={handleDeleteSelected}
        hasSelection={!!selectedObjectId}
      />

      {/* Canvas */}
      <WhiteboardCanvas
        objects={objects}
        onCreateObject={createObject}
        onUpdateObject={updateObject}
        onDeleteObject={deleteObject}
        selectedTool={selectedTool}
        selectedColor={selectedColor}
        strokeWidth={strokeWidth}
      />
    </div>
  );
}

const styles: { [key: string]: React.CSSProperties } = {
  appContainer: {
    width: '100vw',
    height: '100vh',
    position: 'relative',
    overflow: 'hidden'
  },
  connectionStatus: {
    position: 'fixed',
    top: '10px',
    right: '20px',
    padding: '8px 16px',
    borderRadius: '20px',
    fontSize: '14px',
    fontWeight: 500,
    zIndex: 1001,
    boxShadow: '0 2px 4px rgba(0,0,0,0.1)'
  },
  clientId: {
    opacity: 0.8,
    fontSize: '12px'
  },
  boardInfo: {
    position: 'fixed',
    bottom: '20px',
    left: '20px',
    padding: '12px 16px',
    backgroundColor: 'white',
    borderRadius: '8px',
    boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
    fontSize: '14px',
    zIndex: 1000,
    display: 'flex',
    alignItems: 'center',
    gap: '8px'
  },
  copyButton: {
    padding: '4px 8px',
    backgroundColor: '#f3f4f6',
    border: '1px solid #d1d5db',
    borderRadius: '4px',
    cursor: 'pointer',
    fontSize: '12px'
  },
  objectsCount: {
    position: 'fixed',
    bottom: '20px',
    right: '20px',
    padding: '12px 16px',
    backgroundColor: 'white',
    borderRadius: '8px',
    boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
    fontSize: '14px',
    zIndex: 1000
  },
  welcomeContainer: {
    width: '100vw',
    height: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f9fafb'
  },
  welcomeCard: {
    backgroundColor: 'white',
    padding: '48px',
    borderRadius: '16px',
    boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
    maxWidth: '600px',
    textAlign: 'center'
  },
  title: {
    fontSize: '32px',
    fontWeight: 'bold',
    color: '#111827',
    marginBottom: '16px'
  },
  subtitle: {
    fontSize: '16px',
    color: '#6b7280',
    marginBottom: '32px'
  },
  buttonGroup: {
    display: 'flex',
    gap: '16px',
    justifyContent: 'center',
    marginBottom: '32px'
  },
  primaryButton: {
    padding: '12px 24px',
    backgroundColor: '#3b82f6',
    color: 'white',
    border: 'none',
    borderRadius: '8px',
    fontSize: '16px',
    fontWeight: 500,
    cursor: 'pointer',
    transition: 'background-color 0.2s'
  },
  secondaryButton: {
    padding: '12px 24px',
    backgroundColor: 'white',
    color: '#3b82f6',
    border: '2px solid #3b82f6',
    borderRadius: '8px',
    fontSize: '16px',
    fontWeight: 500,
    cursor: 'pointer',
    transition: 'all 0.2s'
  },
  features: {
    textAlign: 'left',
    marginBottom: '24px',
    padding: '20px',
    backgroundColor: '#f9fafb',
    borderRadius: '8px'
  },
  featuresTitle: {
    fontSize: '18px',
    fontWeight: 600,
    color: '#111827',
    marginBottom: '12px'
  },
  featuresList: {
    listStyle: 'none',
    padding: 0,
    margin: 0
  },
  instructions: {
    textAlign: 'left',
    padding: '20px',
    backgroundColor: '#fef3c7',
    borderRadius: '8px'
  },
  instructionsTitle: {
    fontSize: '18px',
    fontWeight: 600,
    color: '#92400e',
    marginBottom: '12px'
  },
  instructionsList: {
    padding: '0 0 0 20px',
    margin: 0,
    color: '#78350f',
    lineHeight: '1.8'
  }
};

export default App;
