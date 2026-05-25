// Types untuk Collaborative Whiteboard

export interface VectorClock {
  client_id: string;
  timestamp: number;
  seq: number;
}

export interface WhiteboardObject {
  id: string;
  type: 'rectangle' | 'circle' | 'line' | 'text' | 'freehand';
  data: {
    x: number;
    y: number;
    width?: number;
    height?: number;
    color?: string;
    stroke_width?: number;
    content?: string;
    points?: Array<{x: number; y: number}>;
  };
  vector_clock: VectorClock;
  deleted?: boolean;
}

export interface Operation {
  type: 'create' | 'update' | 'delete';
  object_id: string;
  object_type?: string;
  data?: any;
  vector_clock?: VectorClock;
}

export interface SyncMessage {
  type: 'initial_sync' | 'sync';
  client_id?: string;
  objects?: WhiteboardObject[];
  payload?: {
    type: 'object_created' | 'object_updated' | 'object_deleted';
    object?: WhiteboardObject;
    object_id?: string;
  };
  source_client_id?: string;
}

export interface Board {
  board_id: string;
  name: string;
  created_at?: string;
  objects: WhiteboardObject[];
}
