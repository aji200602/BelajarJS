# Real-time Collaborative Whiteboard

Aplikasi whiteboard kolaboratif real-time seperti Figma/Miro versi sederhana dengan React frontend dan Python FastAPI backend menggunakan WebSocket untuk komunikasi real-time dan CRDT (Conflict-free Replicated Data Types) untuk conflict resolution.

## Arsitektur

```
┌─────────────────┐         WebSocket          ┌─────────────────┐
│   Frontend      │ ◄────────────────────────► │     Backend     │
│   (React +      │                            │  (FastAPI +     │
│    TypeScript)  │                            │   WebSocket)    │
│                 │                            │                 │
│ - Canvas API    │                            │ - CRDT Engine   │
│ - Tool Panel    │                            │ - SQLite DB     │
│ - WebSocket     │                            │ - Operation Log │
│   Client        │                            │                 │
└─────────────────┘                            └─────────────────┘
                                                        │
                                                        ▼
                                              ┌─────────────────┐
                                              │   SQLite DB     │
                                              │                 │
                                              │ - boards        │
                                              │ - board_objects │
                                              │ - operations_log│
                                              └─────────────────┘
```

## Conflict Resolution dengan CRDT

### Mengapa CRDT bukan OT (Operational Transformation)?

**CRDT (Conflict-free Replicated Data Types)** dipilih karena:

1. **Sederhana**: Tidak memerlukan server central untuk transformasi operasi
2. **Guaranteed Convergence**: Semua client akan converge ke state yang sama tanpa koordinasi kompleks
3. **Offline-first**: Operasi dapat dilakukan offline dan sync nanti
4. **Scalability**: Lebih mudah di-scale karena tidak ada bottleneck di server untuk transformasi

### Algoritma: LWW-Register dengan Vector Clock

Implementasi menggunakan **Last-Writer-Wins Register** dengan vector clock untuk ordering:

```python
class VectorClock:
    # Format: {client_id: str, timestamp: float, seq: int}
    
    @staticmethod
    def compare(vc1, vc2):
        if vc1["timestamp"] > vc2["timestamp"]:
            return 1  # vc1 wins
        elif vc1["timestamp"] < vc2["timestamp"]:
            return -1  # vc2 wins
        else:
            # Timestamp sama, gunakan client_id sebagai tie-breaker
            if vc1["client_id"] > vc2["client_id"]:
                return 1
            elif vc1["client_id"] < vc2["client_id"]:
                return -1
            else:
                # Client sama, gunakan sequence number
                return vc1["seq"] - vc2["seq"]
```

### Bagaimana Conflict Resolution Bekerja?

**Scenario**: Dua user (Alice dan Bob) menggambar rectangle pada objek yang sama secara bersamaan.

```
Time →

Alice: Draw Rectangle A at t=1000, client_id="alice"
Bob:   Draw Rectangle B at t=1000, client_id="bob"

Server receives both operations:
- Op Alice: {id: "obj1", type: "rectangle", vc: {client_id: "alice", timestamp: 1000, seq: 1}}
- Op Bob:   {id: "obj1", type: "rectangle", vc: {client_id: "bob", timestamp: 1000, seq: 1}}

Comparison:
- Timestamp sama (1000)
- Compare client_id: "bob" > "alice" (lexicographic)
- Result: Bob's operation WINS

Both clients will eventually see Bob's rectangle.
```

### Tombstone Pattern untuk Delete

Untuk operasi delete, kami menggunakan tombstone pattern:
- Object tidak benar-benar dihapus dari state
- Hanya di-mark sebagai `deleted: true`
- Ini mencegah "resurrection" jika ada update terlambat datang

## Skema Database

```sql
-- Boards table
CREATE TABLE boards (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Board objects dengan vector clock
CREATE TABLE board_objects (
    id TEXT PRIMARY KEY,
    board_id TEXT NOT NULL,
    object_type TEXT NOT NULL,  -- 'rectangle', 'circle', 'line', 'text', 'freehand'
    x REAL,
    y REAL,
    width REAL,
    height REAL,
    color TEXT,
    stroke_width REAL,
    content TEXT,  -- untuk text
    points TEXT,   -- JSON array untuk freehand
    vector_clock TEXT NOT NULL,  -- JSON: {"client_id": "...", "timestamp": ..., "seq": ...}
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE
);

-- Operations log untuk audit trail
CREATE TABLE operations_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    board_id TEXT NOT NULL,
    operation_type TEXT NOT NULL,  -- 'create', 'update', 'delete'
    object_id TEXT,
    operation_data TEXT NOT NULL,
    vector_clock TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE
);
```

## Cara Menjalankan

### Prerequisites
- Python 3.9+
- Node.js 18+
- npm

### Backend (Python FastAPI)

```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

Backend akan berjalan di: `http://localhost:8000`

API Endpoints:
- `POST /boards` - Create new board
- `GET /boards/{board_id}` - Get board with all objects
- `POST /boards/{board_id}/operations` - Apply operation via REST
- `WS /ws/board/{board_id}` - WebSocket endpoint untuk real-time collaboration
- `GET /health` - Health check

### Frontend (React + Vite)

```bash
cd frontend
npm install
npm run dev
```

Frontend akan berjalan di: `http://localhost:3000`

## Testing Collaboration

1. Buka dua atau lebih browser tab/window
2. Di tab pertama, klik "Create New Board"
3. Copy Board ID yang ditampilkan
4. Di tab kedua, klik "Join Existing Board" dan paste Board ID
5. Gambar di salah satu tab, lihat perubahan real-time di tab lainnya!

## Fitur

- ✅ Real-time collaboration via WebSocket
- ✅ CRDT-based conflict resolution
- ✅ Multiple drawing tools:
  - Rectangle
  - Circle
  - Line
  - Freehand drawing
  - Text
- ✅ Color selection (6 colors)
- ✅ Stroke width control (1-20px)
- ✅ Object selection dan drag-to-move
- ✅ Delete selected object
- ✅ Persistent storage dengan SQLite
- ✅ Connection status indicator
- ✅ Optimistic UI updates

## Struktur Folder

```
/workspace
├── backend/
│   ├── main.py              # FastAPI app dengan CRDT implementation
│   └── requirements.txt     # Python dependencies
├── frontend/
│   ├── src/
│   │   ├── App.tsx          # Main React component
│   │   ├── main.tsx         # Entry point
│   │   ├── types.ts         # TypeScript types
│   │   ├── index.css        # Global styles
│   │   ├── components/
│   │   │   ├── WhiteboardCanvas.tsx  # Canvas rendering
│   │   │   └── Toolbar.tsx           # Tools toolbar
│   │   └── hooks/
│   │       └── useWhiteboard.ts      # Custom hook untuk WebSocket & state
│   ├── index.html
│   ├── vite.config.ts
│   ├── tsconfig.json
│   └── package.json
└── README.md
```

## Protokol WebSocket

### Client → Server

```json
{
  "type": "operation",
  "payload": {
    "type": "create|update|delete",
    "object_id": "obj_xxx",
    "object_type": "rectangle",  // hanya untuk create
    "data": {...},
    "vector_clock": {
      "client_id": "client_xxx",
      "timestamp": 1234567890.123,
      "seq": 1
    }
  }
}
```

### Server → Client

Initial Sync:
```json
{
  "type": "initial_sync",
  "client_id": "client_xxx",
  "objects": [...]
}
```

Real-time Update:
```json
{
  "type": "sync",
  "payload": {
    "type": "object_created|object_updated|object_deleted",
    "object": {...},
    "object_id": "obj_xxx"
  },
  "source_client_id": "client_yyy"
}
```

## Production Considerations

Untuk production, pertimbangkan:

1. **Authentication & Authorization**: Tambahkan user auth untuk board access control
2. **Redis Pub/Sub**: Untuk scaling WebSocket ke multiple server instances
3. **PostgreSQL**: Ganti SQLite dengan database yang lebih robust
4. **Rate Limiting**: Prevent abuse dari WebSocket connections
5. **Compression**: Gunakan message compression untuk large drawings
6. **Snapshotting**: Periodic snapshot untuk faster board loading
7. **Monitoring**: Add metrics untuk connection count, operations/sec, etc.

## License

MIT
