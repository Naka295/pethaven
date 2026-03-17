/**
 * PetHaven — API Client
 * Centralises all fetch calls to the backend.
 * Set window.API_BASE before loading this file, or it defaults to localhost.
 *
 * Usage:
 *   const pets = await api.pets.list({ species: 'dog', country: 'ARM' });
 *   const token = await api.auth.login(email, password);
 */

const API_BASE = window.API_BASE || 'http://localhost:4000';
const WS_BASE  = API_BASE.replace(/^http/, 'ws');

// ── Auth token helpers ────────────────────────────────────────────────────
const token = {
  get: ()        => localStorage.getItem('ph_token'),
  set: (t)       => localStorage.setItem('ph_token', t),
  clear: ()      => localStorage.removeItem('ph_token'),
};

// ── Base fetch wrapper ────────────────────────────────────────────────────
async function req(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...opts.headers };
  if (token.get()) headers['Authorization'] = `Bearer ${token.get()}`;
  const res = await fetch(`${API_BASE}${path}`, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: res.status, data });
  return data;
}

const get  = (path, params) => req(path + (params ? '?' + new URLSearchParams(params) : ''));
const post = (path, body)   => req(path, { method: 'POST',   body: JSON.stringify(body) });
const patch = (path, body)  => req(path, { method: 'PATCH',  body: JSON.stringify(body) });
const del  = (path)         => req(path, { method: 'DELETE' });

// ── API surface ───────────────────────────────────────────────────────────
const api = {
  token,

  auth: {
    register: (data)    => post('/api/auth/register', data).then(r => { token.set(r.token); return r; }),
    login:    (email, password) => post('/api/auth/login', { email, password }).then(r => { token.set(r.token); return r; }),
    me:       ()        => get('/api/auth/me'),
    update:   (data)    => patch('/api/auth/me', data),
    logout:   ()        => { token.clear(); window.location.reload(); },
  },

  pets: {
    list:      (params) => get('/api/pets', params),
    map:       (params) => get('/api/pets/map', params),
    get:       (id)     => get(`/api/pets/${id}`),
    create:    (data)   => post('/api/pets', data),
    update:    (id, data) => patch(`/api/pets/${id}`, data),
    delete:    (id)     => del(`/api/pets/${id}`),
    favourite: (id)     => post(`/api/pets/${id}/favourite`),
    favourites: ()      => get('/api/pets/user/favourites'),
  },

  messages: {
    conversations: () => get('/api/messages/conversations'),
    thread:   (userId) => get(`/api/messages/${userId}`),
    send:     (toUser, body, petId) => post('/api/messages', { to_user: toUser, body, pet_id: petId }),
  },

  payments: {
    donateLinks:    ()       => get('/api/payments/donate'),
    featuredStripe: (petId)  => post('/api/payments/stripe/featured', { pet_id: petId }),
    featuredIdram:  (petId)  => post('/api/payments/idram/init', { pet_id: petId }),
    donateCard:     (amount) => post('/api/payments/stripe/donate', { amount }),
    history:        ()       => get('/api/payments/history'),
  },

  upload: {
    petPhotos: async (petId, files) => {
      const form = new FormData();
      files.forEach(f => form.append('images', f));
      const res = await fetch(`${API_BASE}/api/upload/pet/${petId}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token.get()}` },
        body: form,
      });
      if (!res.ok) throw new Error('Upload failed');
      return res.json();
    },
  },

  admin: {
    stats:          ()       => get('/api/admin/stats'),
    revenue:        ()       => get('/api/admin/stats/revenue'),
    users:          (params) => get('/api/admin/users', params),
    updateUser:     (id, data) => patch(`/api/admin/users/${id}`, data),
    deleteUser:     (id)     => del(`/api/admin/users/${id}`),
    pets:           (params) => get('/api/admin/pets', params),
    updatePet:      (id, data) => patch(`/api/admin/pets/${id}`, data),
    deletePet:      (id)     => del(`/api/admin/pets/${id}`),
    payments:       (params) => get('/api/admin/payments', params),
    refund:         (id)     => post(`/api/admin/payments/${id}/refund`),
    reports:        ()       => get('/api/admin/reports'),
  },

  // ── WebSocket chat ─────────────────────────────────────────────────────
  chat: {
    connect(onMessage) {
      const t = token.get();
      if (!t) throw new Error('Not authenticated');
      const ws = new WebSocket(`${WS_BASE}/ws/chat?token=${t}`);

      ws.onopen    = () => console.log('💬 Chat connected');
      ws.onmessage = e => onMessage(JSON.parse(e.data));
      ws.onerror   = e => console.error('WS error', e);
      ws.onclose   = () => console.log('💬 Chat disconnected');

      return {
        join:   (toUserId)        => ws.send(JSON.stringify({ type: 'join', toUserId })),
        send:   (toUserId, body, petId) => ws.send(JSON.stringify({ type: 'message', toUserId, body, petId })),
        typing: (toUserId, isTyping)    => ws.send(JSON.stringify({ type: 'typing', toUserId, isTyping })),
        read:   (fromUserId)      => ws.send(JSON.stringify({ type: 'read', fromUserId })),
        close:  ()                => ws.close(),
      };
    },
  },
};

window.api = api;
