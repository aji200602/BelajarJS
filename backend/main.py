"""
Real-time Collaborative Whiteboard Backend with CRDT-based Conflict Resolution

Arsitektur:
- FastAPI untuk HTTP API dan WebSocket handling
- SQLite untuk persistence (schema sederhana)
- CRDT (Conflict-free Replicated Data Type) menggunakan algoritma LWW-Register 
  dengan vector clock untuk conflict resolution

Algoritma CRDT yang dipilih: LWW-Element-Set dengan Timestamp
- Setiap operasi memiliki timestamp unik (client_id + sequence_number)
- Jika ada konflik (operasi pada objek yang sama di waktu bersamaan), 
  menang yang memiliki timestamp lebih tinggi
- Jika timestamp sama, gunakan client_id sebagai tie-breaker (lexicographic order)

Keunggulan CRDT vs OT:
- CRDT tidak memerlukan server central untuk transformasi operasi
- Lebih mudah diimplementasikan untuk use case whiteboard sederhana
- Guaranteed convergence tanpa perlu operational transformation complex
"""

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Dict, List, Optional, Any
import asyncio
import json
import uuid
import time
from datetime import datetime
import sqlite3
from contextlib import asynccontextmanager

# ============================================
# DATABASE SCHEMA
# ============================================
"""
SQLite Schema untuk persistence:

CREATE TABLE IF NOT EXISTS boards (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS board_objects (
    id TEXT PRIMARY KEY,
    board_id TEXT NOT NULL,
    object_type TEXT NOT NULL,  -- 'rectangle', 'circle', 'line', 'text', 'freehand'
    x REAL NOT NULL,
    y REAL NOT NULL,
    width REAL,
    height REAL,
    color TEXT,
    stroke_width REAL,
    content TEXT,  -- untuk text objects
    points TEXT,   -- JSON array untuk freehand drawings
    vector_clock TEXT NOT NULL,  -- JSON: {"client_id": "...", "timestamp": ..., "seq": ...}
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS operations_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    board_id TEXT NOT NULL,
    operation_type TEXT NOT NULL,  -- 'create', 'update', 'delete'
    object_id TEXT,
    operation_data TEXT NOT NULL,  -- JSON full operation
    vector_clock TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE
);
"""

# ============================================
# CRDT IMPLEMENTATION
# ============================================

class VectorClock:
    """
    Vector Clock untuk ordering operasi dalam CRDT
    Format: {client_id: str, timestamp: float, seq: int}
    
    Comparison rules:
    - vc1 > vc2 jika timestamp lebih besar, atau timestamp sama dan client_id lebih besar (lexicographic)
    """
    
    @staticmethod
    def create(client_id: str, seq: int) -> dict:
        return {
            "client_id": client_id,
            "timestamp": time.time(),
            "seq": seq
        }
    
    @staticmethod
    def compare(vc1: dict, vc2: dict) -> int:
        """
        Returns:
          1  if vc1 > vc2 (vc1 wins)
          -1 if vc1 < vc2 (vc2 wins)
          0  if equal
        """
        if vc1["timestamp"] > vc2["timestamp"]:
            return 1
        elif vc1["timestamp"] < vc2["timestamp"]:
            return -1
        else:
            # Timestamp sama, gunakan client_id sebagai tie-breaker
            if vc1["client_id"] > vc2["client_id"]:
                return 1
            elif vc1["client_id"] < vc2["client_id"]:
                return -1
            else:
                # Client sama, gunakan sequence number
                if vc1["seq"] > vc2["seq"]:
                    return 1
                elif vc1["seq"] < vc2["seq"]:
                    return -1
                return 0
    
    @staticmethod
    def from_json(json_str: str) -> dict:
        return json.loads(json_str)
    
    @staticmethod
    def to_json(vc: dict) -> str:
        return json.dumps(vc)


class CRDTObject:
    """
    CRDT Object untuk merepresentasikan setiap elemen di whiteboard
    Menggunakan Last-Writer-Wins (LWW) semantics berdasarkan vector clock
    """
    
    def __init__(self, object_id: str, object_type: str, vector_clock: dict):
        self.id = object_id
        self.type = object_type
        self.vector_clock = vector_clock
        self.data = {}
        self.deleted = False
    
    def should_apply_update(self, new_vc: dict) -> bool:
        """
        Menentukan apakah update baru harus diaplikasikan berdasarkan CRDT rules
        """
        comparison = VectorClock.compare(new_vc, self.vector_clock)
        return comparison > 0
    
    def apply_update(self, new_data: dict, new_vc: dict):
        """
        Apply update jika vector clock lebih baru
        """
        if self.should_apply_update(new_vc):
            self.data = new_data.copy()
            self.vector_clock = new_vc.copy()
            return True
        return False
    
    def mark_deleted(self, vector_clock: dict):
        """
        Mark object sebagai deleted (tombstone pattern)
        """
        if self.should_apply_update(vector_clock):
            self.deleted = True
            self.vector_clock = vector_clock.copy()
            return True
        return False
    
    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "type": self.type,
            "data": self.data,
            "vector_clock": self.vector_clock,
            "deleted": self.deleted
        }


class CRDTBoard:
    """
    CRDT Board mengelola collection dari CRDTObject untuk satu whiteboard
    Thread-safe dengan lock untuk concurrent access
    """
    
    def __init__(self, board_id: str):
        self.board_id = board_id
        self.objects: Dict[str, CRDTObject] = {}
        self.client_sequences: Dict[str, int] = {}  # Track sequence per client
        self.lock = asyncio.Lock()
    
    async def apply_operation(self, operation: dict) -> tuple[bool, Optional[dict]]:
        """
        Apply operasi ke board dengan CRDT semantics
        
        Operation format:
        {
            "type": "create" | "update" | "delete",
            "object_id": str,
            "object_type": str,  # hanya untuk create
            "data": dict,
            "vector_clock": dict
        }
        
        Returns: (success, broadcast_message or None)
        """
        async with self.lock:
            op_type = operation["type"]
            obj_id = operation["object_id"]
            vc = operation["vector_clock"]
            
            # Update client sequence tracker
            client_id = vc["client_id"]
            if client_id not in self.client_sequences:
                self.client_sequences[client_id] = 0
            self.client_sequences[client_id] = max(
                self.client_sequences[client_id], 
                vc.get("seq", 0)
            )
            
            if op_type == "create":
                if obj_id not in self.objects:
                    # Create new object
                    crdt_obj = CRDTObject(obj_id, operation["object_type"], vc)
                    crdt_obj.data = operation.get("data", {})
                    self.objects[obj_id] = crdt_obj
                    return True, {"type": "object_created", "object": crdt_obj.to_dict()}
                else:
                    # Object sudah ada, coba update jika vc lebih baru
                    existing = self.objects[obj_id]
                    if existing.should_apply_update(vc) and not existing.deleted:
                        existing.apply_update(operation.get("data", {}), vc)
                        return True, {"type": "object_updated", "object": existing.to_dict()}
                    return False, None
            
            elif op_type == "update":
                if obj_id in self.objects and not self.objects[obj_id].deleted:
                    obj = self.objects[obj_id]
                    if obj.apply_update(operation.get("data", {}), vc):
                        return True, {"type": "object_updated", "object": obj.to_dict()}
                    return False, None  # Update ditolak karena vc lebih lama
                return False, None
            
            elif op_type == "delete":
                if obj_id in self.objects:
                    obj = self.objects[obj_id]
                    if obj.mark_deleted(vc):
                        return True, {"type": "object_deleted", "object_id": obj_id}
                    return False, None
                return False, None
            
            return False, None
    
    async def get_all_objects(self) -> List[dict]:
        """Return semua object yang tidak deleted"""
        async with self.lock:
            return [
                obj.to_dict() 
                for obj in self.objects.values() 
                if not obj.deleted
            ]
    
    def get_next_sequence(self, client_id: str) -> int:
        """Get next sequence number untuk client tertentu"""
        if client_id not in self.client_sequences:
            self.client_sequences[client_id] = 0
        self.client_sequences[client_id] += 1
        return self.client_sequences[client_id]


# ============================================
# FASTAPI APPLICATION
# ============================================

# Global state untuk boards dan connections
boards: Dict[str, CRDTBoard] = {}
websocket_connections: Dict[str, List[WebSocket]] = {}  # board_id -> list of websockets

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: Initialize database
    init_database()
    yield
    # Shutdown: Cleanup
    pass

app = FastAPI(title="Collaborative Whiteboard API", lifespan=lifespan)

# CORS middleware untuk frontend React
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Untuk development, production harus dibatasi
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def init_database():
    """Initialize SQLite database dengan schema"""
    conn = sqlite3.connect("whiteboard.db")
    cursor = conn.cursor()
    
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS boards (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS board_objects (
            id TEXT PRIMARY KEY,
            board_id TEXT NOT NULL,
            object_type TEXT NOT NULL,
            x REAL,
            y REAL,
            width REAL,
            height REAL,
            color TEXT,
            stroke_width REAL,
            content TEXT,
            points TEXT,
            vector_clock TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE
        )
    """)
    
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS operations_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            board_id TEXT NOT NULL,
            operation_type TEXT NOT NULL,
            object_id TEXT,
            operation_data TEXT NOT NULL,
            vector_clock TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE
        )
    """)
    
    conn.commit()
    conn.close()


def save_object_to_db(board_id: str, crdt_obj: CRDTObject):
    """Persist object ke database"""
    conn = sqlite3.connect("whiteboard.db")
    cursor = conn.cursor()
    
    data = crdt_obj.data
    cursor.execute("""
        INSERT OR REPLACE INTO board_objects 
        (id, board_id, object_type, x, y, width, height, color, stroke_width, content, points, vector_clock, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    """, (
        crdt_obj.id,
        board_id,
        crdt_obj.type,
        data.get("x"),
        data.get("y"),
        data.get("width"),
        data.get("height"),
        data.get("color"),
        data.get("stroke_width"),
        data.get("content"),
        json.dumps(data.get("points", [])),
        VectorClock.to_json(crdt_obj.vector_clock)
    ))
    
    conn.commit()
    conn.close()


def log_operation(board_id: str, op_type: str, obj_id: str, operation: dict):
    """Log operasi untuk audit trail"""
    conn = sqlite3.connect("whiteboard.db")
    cursor = conn.cursor()
    
    cursor.execute("""
        INSERT INTO operations_log (board_id, operation_type, object_id, operation_data, vector_clock)
        VALUES (?, ?, ?, ?, ?)
    """, (
        board_id,
        op_type,
        obj_id,
        json.dumps(operation),
        VectorClock.to_json(operation["vector_clock"])
    ))
    
    conn.commit()
    conn.close()


# Pydantic models untuk API
class BoardCreate(BaseModel):
    name: str


class Operation(BaseModel):
    type: str  # create, update, delete
    object_id: str
    object_type: Optional[str] = None
    data: Optional[Dict[str, Any]] = None


# REST API Endpoints
@app.post("/boards")
async def create_board(board: BoardCreate):
    """Create new whiteboard"""
    board_id = str(uuid.uuid4())
    
    conn = sqlite3.connect("whiteboard.db")
    cursor = conn.cursor()
    cursor.execute("INSERT INTO boards (id, name) VALUES (?, ?)", (board_id, board.name))
    conn.commit()
    conn.close()
    
    # Initialize CRDT board in memory
    boards[board_id] = CRDTBoard(board_id)
    websocket_connections[board_id] = []
    
    return {"board_id": board_id, "name": board.name}


@app.get("/boards/{board_id}")
async def get_board(board_id: str):
    """Get board details and all objects"""
    conn = sqlite3.connect("whiteboard.db")
    cursor = conn.cursor()
    cursor.execute("SELECT id, name, created_at FROM boards WHERE id = ?", (board_id,))
    row = cursor.fetchone()
    conn.close()
    
    if not row:
        raise HTTPException(status_code=404, detail="Board not found")
    
    # Get objects from CRDT state or database
    if board_id in boards:
        objects = await boards[board_id].get_all_objects()
    else:
        # Load from database if not in memory
        objects = load_objects_from_db(board_id)
        boards[board_id] = CRDTBoard(board_id)
    
    return {
        "board_id": row[0],
        "name": row[1],
        "created_at": row[2],
        "objects": objects
    }


def load_objects_from_db(board_id: str) -> List[dict]:
    """Load objects dari database ke CRDT board"""
    conn = sqlite3.connect("whiteboard.db")
    cursor = conn.cursor()
    cursor.execute("""
        SELECT id, object_type, x, y, width, height, color, stroke_width, content, points, vector_clock
        FROM board_objects
        WHERE board_id = ?
    """, (board_id,))
    
    objects = []
    for row in cursor.fetchall():
        obj = {
            "id": row[0],
            "type": row[1],
            "data": {
                "x": row[2],
                "y": row[3],
                "width": row[4],
                "height": row[5],
                "color": row[6],
                "stroke_width": row[7],
                "content": row[8],
                "points": json.loads(row[9]) if row[9] else []
            },
            "vector_clock": VectorClock.from_json(row[10]),
            "deleted": False
        }
        objects.append(obj)
    
    conn.close()
    return objects


@app.post("/boards/{board_id}/operations")
async def apply_operation_rest(board_id: str, operation: Operation):
    """
    Apply operation via REST API (fallback jika WebSocket tidak tersedia)
    """
    if board_id not in boards:
        boards[board_id] = CRDTBoard(board_id)
    
    # Generate vector clock
    client_id = str(uuid.uuid4())  # Dalam production, ini dari session/auth
    seq = boards[board_id].get_next_sequence(client_id)
    vc = VectorClock.create(client_id, seq)
    
    op_dict = {
        "type": operation.type,
        "object_id": operation.object_id,
        "object_type": operation.object_type,
        "data": operation.data,
        "vector_clock": vc
    }
    
    success, broadcast_msg = await boards[board_id].apply_operation(op_dict)
    
    if success:
        # Persist to database
        if operation.object_id in boards[board_id].objects:
            save_object_to_db(board_id, boards[board_id].objects[operation.object_id])
        log_operation(board_id, operation.type, operation.object_id, op_dict)
    
    return {"success": success, "operation": op_dict}


# WebSocket Endpoint untuk real-time collaboration
@app.websocket("/ws/board/{board_id}")
async def websocket_endpoint(websocket: WebSocket, board_id: str):
    """
    WebSocket endpoint untuk real-time collaboration
    
    Protocol:
    - Client sends: {"type": "operation", "payload": {...}}
    - Server broadcasts: {"type": "sync", "payload": {...}}
    
    Conflict Resolution:
    - Setiap client menghasilkan vector clock lokal
    - Server menerima operasi dan apply CRDT semantics
    - Hanya operasi dengan vector clock lebih baru yang diaplikasikan
    - Server broadcast hasil ke semua connected clients
    """
    await websocket.accept()
    
    # Initialize board if not exists
    if board_id not in boards:
        boards[board_id] = CRDTBoard(board_id)
        websocket_connections[board_id] = []
    
    if board_id not in websocket_connections:
        websocket_connections[board_id] = []
    
    # Add connection to pool
    websocket_connections[board_id].append(websocket)
    
    # Assign unique client ID untuk connection ini
    client_id = str(uuid.uuid4())
    
    try:
        # Send initial sync - semua object yang ada
        objects = await boards[board_id].get_all_objects()
        await websocket.send_json({
            "type": "initial_sync",
            "client_id": client_id,
            "objects": objects
        })
        
        while True:
            # Wait for message from client
            data = await websocket.receive_json()
            
            if data.get("type") == "operation":
                operation = data.get("payload", {})
                
                # Add/validate vector clock
                if "vector_clock" not in operation:
                    seq = boards[board_id].get_next_sequence(client_id)
                    operation["vector_clock"] = VectorClock.create(client_id, seq)
                
                # Apply operation dengan CRDT semantics
                success, broadcast_msg = await boards[board_id].apply_operation(operation)
                
                if success and broadcast_msg:
                    # Persist asynchronously (dalam production, gunakan background task)
                    if operation["object_id"] in boards[board_id].objects:
                        save_object_to_db(
                            board_id, 
                            boards[board_id].objects[operation["object_id"]]
                        )
                    log_operation(
                        board_id, 
                        operation["type"], 
                        operation["object_id"], 
                        operation
                    )
                    
                    # Broadcast ke semua connected clients termasuk sender
                    broadcast_message = {
                        "type": "sync",
                        "payload": broadcast_msg,
                        "source_client_id": client_id
                    }
                    
                    # Send to all connected websockets
                    disconnected = []
                    for ws in websocket_connections[board_id]:
                        try:
                            await ws.send_json(broadcast_message)
                        except:
                            disconnected.append(ws)
                    
                    # Cleanup disconnected
                    for ws in disconnected:
                        websocket_connections[board_id].remove(ws)
            
            elif data.get("type") == "heartbeat":
                # Heartbeat untuk keep connection alive
                await websocket.send_json({"type": "heartbeat_ack"})
    
    except WebSocketDisconnect:
        # Client disconnected
        websocket_connections[board_id].remove(websocket)
        if len(websocket_connections[board_id]) == 0:
            del websocket_connections[board_id]
    except Exception as e:
        print(f"WebSocket error: {e}")
        if websocket in websocket_connections.get(board_id, []):
            websocket_connections[board_id].remove(websocket)


@app.get("/health")
async def health_check():
    return {"status": "healthy", "boards_count": len(boards)}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
