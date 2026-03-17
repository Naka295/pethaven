/**
 * PetHaven — Real-time Chat Server (WebSocket via ws library)
 * 
 * Usage: attach to existing Express HTTP server
 *   const { attachChat } = require('./chat');
 *   attachChat(server);  // server = http.createServer(app)
 * 
 * Install: npm install ws jsonwebtoken
 */

const WebSocket = require('ws');
const jwt = require('jsonwebtoken');
const pool = require('./db/pool');

// ── In-memory state ────────────────────────────────────────────────────────
// rooms: Map<roomId, Set<wsClient>>
// roomId = sorted user IDs joined: "uuid1:uuid2"
const rooms = new Map();
const clients = new Map(); // ws → { userId, userName }

function getRoomId(a, b) {
  return [a, b].sort().join(':');
}

function broadcastToRoom(roomId, message, exceptWs = null) {
  const room = rooms.get(roomId);
  if (!room) return;
  const payload = JSON.stringify(message);
  room.forEach(ws => {
    if (ws !== exceptWs && ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  });
}

function send(ws, data) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
}

// ── Attach to HTTP server ─────────────────────────────────────────────────
function attachChat(server) {
  const wss = new WebSocket.Server({ server, path: '/ws/chat' });

  wss.on('connection', (ws, req) => {
    // ── Auth: expect token in query string ?token=...
    const url = new URL(req.url, 'http://localhost');
    const token = url.searchParams.get('token');
    let user;
    try {
      user = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
      send(ws, { type: 'error', message: 'Unauthorized' });
      return ws.close(4001, 'Unauthorized');
    }

    clients.set(ws, { userId: user.id, userName: user.name || user.email });
    send(ws, { type: 'connected', userId: user.id });

    // ── Message handler ──────────────────────────────────────────────────
    ws.on('message', async (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }

      const me = clients.get(ws);
      if (!me) return;

      switch (msg.type) {

        // Join a 1:1 room with another user
        case 'join': {
          const roomId = getRoomId(me.userId, msg.toUserId);
          if (!rooms.has(roomId)) rooms.set(roomId, new Set());
          rooms.get(roomId).add(ws);
          ws._roomId = roomId;

          // Send last 50 messages from DB
          try {
            const { rows } = await pool.query(
              `SELECT m.*, u.name AS sender_name
               FROM messages m JOIN users u ON u.id = m.from_user
               WHERE (m.from_user=$1 AND m.to_user=$2) OR (m.from_user=$2 AND m.to_user=$1)
               ORDER BY m.created_at DESC LIMIT 50`,
              [me.userId, msg.toUserId]
            );
            send(ws, { type: 'history', messages: rows.reverse() });
            // Mark received messages as read
            await pool.query(
              `UPDATE messages SET is_read=TRUE WHERE to_user=$1 AND from_user=$2 AND is_read=FALSE`,
              [me.userId, msg.toUserId]
            );
          } catch (e) { console.error('Chat history error:', e.message); }
          break;
        }

        // Send a chat message
        case 'message': {
          if (!msg.toUserId || !msg.body?.trim()) return;
          const roomId = getRoomId(me.userId, msg.toUserId);

          // Persist to DB
          let saved;
          try {
            const { rows } = await pool.query(
              `INSERT INTO messages (from_user, to_user, pet_id, body)
               VALUES ($1,$2,$3,$4) RETURNING *`,
              [me.userId, msg.toUserId, msg.petId || null, msg.body.trim()]
            );
            saved = rows[0];
          } catch (e) {
            console.error('Message save error:', e.message);
            return send(ws, { type: 'error', message: 'Failed to send message' });
          }

          const outbound = {
            type: 'message',
            id: saved.id,
            fromUser: me.userId,
            senderName: me.userName,
            body: saved.body,
            petId: saved.pet_id,
            createdAt: saved.created_at,
            isOwn: false,
          };

          // Echo to sender (marked as own)
          send(ws, { ...outbound, isOwn: true });

          // Broadcast to other user in room
          broadcastToRoom(roomId, outbound, ws);
          break;
        }

        // Typing indicator
        case 'typing': {
          if (!msg.toUserId) return;
          const roomId = getRoomId(me.userId, msg.toUserId);
          broadcastToRoom(roomId, {
            type: 'typing',
            fromUser: me.userId,
            isTyping: !!msg.isTyping,
          }, ws);
          break;
        }

        // Mark messages as read
        case 'read': {
          if (!msg.fromUserId) return;
          try {
            await pool.query(
              `UPDATE messages SET is_read=TRUE WHERE to_user=$1 AND from_user=$2 AND is_read=FALSE`,
              [me.userId, msg.fromUserId]
            );
          } catch {}
          break;
        }

        default:
          send(ws, { type: 'error', message: `Unknown type: ${msg.type}` });
      }
    });

    // ── Disconnect ───────────────────────────────────────────────────────
    ws.on('close', () => {
      const me = clients.get(ws);
      if (me && ws._roomId) {
        const room = rooms.get(ws._roomId);
        if (room) {
          room.delete(ws);
          if (room.size === 0) rooms.delete(ws._roomId);
        }
        // Notify other party of offline status
        broadcastToRoom(ws._roomId, { type: 'presence', userId: me.userId, online: false });
      }
      clients.delete(ws);
    });

    ws.on('error', (err) => console.error('WS error:', err.message));
  });

  console.log('💬 WebSocket chat attached at /ws/chat');
  return wss;
}

module.exports = { attachChat };
