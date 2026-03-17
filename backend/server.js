require('dotenv').config();
const http = require('http');
const express = require('express');
const cors = require('cors');
const { attachChat } = require('./chat');
const { router: seoRouter, orgStructuredData } = require('./routes/seo');

const app = express();
const server = http.createServer(app); // needed for WebSocket
const PORT = process.env.PORT || 4000;

// ── Middleware ──────────────────────────────────────────────────────────────
app.use(cors({ origin: process.env.CLIENT_URL || '*', credentials: true }));
app.use('/api/payments/stripe/webhook', express.raw({ type: 'application/json' }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── SEO (served at root level) ──────────────────────────────────────────────
app.use('/', seoRouter);

// ── API Routes ──────────────────────────────────────────────────────────────
app.use('/api/auth',     require('./routes/auth'));
app.use('/api/pets',     require('./routes/pets'));
app.use('/api/payments', require('./routes/payments'));
app.use('/api/messages', require('./routes/messages'));
app.use('/api/upload',   require('./routes/upload'));
app.use('/api/admin',    require('./routes/admin'));
app.use('/api/seo',      seoRouter);

// ── Org structured data endpoint ────────────────────────────────────────────
app.get('/api/structured-data', (req, res) => res.json(orgStructuredData()));

// ── Health ──────────────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => res.json({ status: 'ok', time: new Date() }));

// ── Attach WebSocket chat ────────────────────────────────────────────────────
attachChat(server);

// ── Error handlers ──────────────────────────────────────────────────────────
app.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Internal server error' });
});

server.listen(PORT, () => {
  console.log(`🐾 PetHaven API  →  http://localhost:${PORT}`);
  console.log(`💬 WebSocket     →  ws://localhost:${PORT}/ws/chat`);
});
