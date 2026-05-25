import { useState, useEffect, useRef, useCallback } from 'react';
import { WhiteboardObject, Operation, VectorClock, SyncMessage } from './types';

const API_BASE = 'http://localhost:8000';
const WS_BASE = 'ws://localhost:8000';

export function useWhiteboard(boardId: string | null) {
  const [objects, setObjects] = useState<WhiteboardObject[]>([]);
  const [connected, setConnected] = useState(false);
  const [clientId, setClientId] = useState<string>('');
  
  const wsRef = useRef<WebSocket | null>(null);
  const sequenceRef = useRef<number>(0);
  const clientIdRef = useRef<string>('');

  // Generate unique client ID
  useEffect(() => {
    clientIdRef.current = `client_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    setClientId(clientIdRef.current);
  }, []);

  // Connect to WebSocket
  useEffect(() => {
    if (!boardId || !clientIdRef.current) return;

    const connectWebSocket = () => {
      try {
        wsRef.current = new WebSocket(`${WS_BASE}/ws/board/${boardId}`);

        wsRef.current.onopen = () => {
          console.log('WebSocket connected');
          setConnected(true);
        };

        wsRef.current.onmessage = (event) => {
          const message: SyncMessage = JSON.parse(event.data);
          
          if (message.type === 'initial_sync') {
            setObjects(message.objects || []);
            if (message.client_id) {
              clientIdRef.current = message.client_id;
              setClientId(message.client_id);
            }
          } else if (message.type === 'sync') {
            // Apply sync update dari server
            const payload = message.payload;
            if (payload) {
              setObjects(prev => {
                switch (payload.type) {
                  case 'object_created':
                    if (payload.object) {
                      return [...prev, payload.object];
                    }
                    return prev;
                  
                  case 'object_updated':
                    if (payload.object) {
                      return prev.map(obj => 
                        obj.id === payload.object!.id ? payload.object! : obj
                      );
                    }
                    return prev;
                  
                  case 'object_deleted':
                    return prev.filter(obj => obj.id !== payload.object_id);
                  
                  default:
                    return prev;
                }
              });
            }
          }
        };

        wsRef.current.onclose = () => {
          console.log('WebSocket disconnected');
          setConnected(false);
          // Reconnect after 1 second
          setTimeout(connectWebSocket, 1000);
        };

        wsRef.current.onerror = (error) => {
          console.error('WebSocket error:', error);
        };
      } catch (error) {
        console.error('Failed to connect WebSocket:', error);
      }
    };

    connectWebSocket();

    return () => {
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, [boardId]);

  // Get next sequence number for this client
  const getNextSequence = useCallback(() => {
    sequenceRef.current += 1;
    return sequenceRef.current;
  }, []);

  // Create vector clock
  const createVectorClock = useCallback((): VectorClock => {
    return {
      client_id: clientIdRef.current,
      timestamp: Date.now() / 1000, // Unix timestamp in seconds
      seq: getNextSequence()
    };
  }, [getNextSequence]);

  // Send operation to server
  const sendOperation = useCallback((operation: Operation) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      console.warn('WebSocket not connected, operation queued');
      return false;
    }

    // Add vector clock if not present
    const opWithClock: Operation = {
      ...operation,
      vector_clock: operation.vector_clock || createVectorClock()
    };

    const message = {
      type: 'operation',
      payload: opWithClock
    };

    wsRef.current.send(JSON.stringify(message));
    return true;
  }, [createVectorClock]);

  // Create object
  const createObject = useCallback((objectType: string, data: any) => {
    const objectId = `obj_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    const operation: Operation = {
      type: 'create',
      object_id: objectId,
      object_type: objectType,
      data: data
    };

    // Optimistically add to local state
    const newObject: WhiteboardObject = {
      id: objectId,
      type: objectType as any,
      data: data,
      vector_clock: createVectorClock(),
      deleted: false
    };
    
    setObjects(prev => [...prev, newObject]);
    
    // Send to server
    sendOperation(operation);
    
    return objectId;
  }, [sendOperation, createVectorClock]);

  // Update object
  const updateObject = useCallback((objectId: string, data: any) => {
    const operation: Operation = {
      type: 'update',
      object_id: objectId,
      data: data
    };

    sendOperation(operation);
  }, [sendOperation]);

  // Delete object
  const deleteObject = useCallback((objectId: string) => {
    const operation: Operation = {
      type: 'delete',
      object_id: objectId
    };

    sendOperation(operation);
  }, [sendOperation]);

  // Create board
  const createBoard = useCallback(async (name: string): Promise<string> => {
    const response = await fetch(`${API_BASE}/boards`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ name })
    });

    if (!response.ok) {
      throw new Error('Failed to create board');
    }

    const data = await response.json();
    return data.board_id;
  }, []);

  // Load board
  const loadBoard = useCallback(async (boardId: string) => {
    const response = await fetch(`${API_BASE}/boards/${boardId}`);
    
    if (!response.ok) {
      throw new Error('Failed to load board');
    }

    const data = await response.json();
    setObjects(data.objects || []);
    return data;
  }, []);

  return {
    objects,
    connected,
    clientId,
    createObject,
    updateObject,
    deleteObject,
    createBoard,
    loadBoard
  };
}
