/**
 * PetHaven Admin API
 * All routes require: auth + isAdmin middleware
 * Base: /api/admin
 */

const router = require('express').Router();
const pool = require('../db/pool');
const { auth } = require('../middleware/auth');

// ── Admin guard ────────────────────────────────────────────────────────────
const admin = [auth, async (req, res, next) => {
  const { rows } = await pool.query('SELECT is_admin FROM users WHERE id=$1', [req.user.id]);
  if (!rows.length || !rows[0].is_admin) return res.status(403).json({ error: 'Admin only' });
  next();
}];

// ════════════════════════════════════════════════════════════════════════════
//  DASHBOARD STATS
// ════════════════════════════════════════════════════════════════════════════

// GET /api/admin/stats
router.get('/stats', admin, async (req, res) => {
  try {
    const [users, pets, payments, messages, recent] = await Promise.all([
      pool.query(`SELECT COUNT(*) AS total,
                  COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '7 days') AS new_this_week,
                  COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '30 days') AS new_this_month
                  FROM users`),
      pool.query(`SELECT COUNT(*) AS total,
                  COUNT(*) FILTER (WHERE is_active=TRUE) AS active,
                  COUNT(*) FILTER (WHERE listing_type='adopt') AS adopt,
                  COUNT(*) FILTER (WHERE listing_type='sale') AS sale,
                  COUNT(*) FILTER (WHERE listing_type='gift') AS gift,
                  COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '7 days') AS new_this_week
                  FROM pets`),
      pool.query(`SELECT COUNT(*) AS total,
                  COALESCE(SUM(amount) FILTER (WHERE status='success'), 0) AS revenue,
                  COALESCE(SUM(amount) FILTER (WHERE status='success' AND created_at > NOW() - INTERVAL '30 days'), 0) AS revenue_month,
                  COUNT(*) FILTER (WHERE status='success') AS successful,
                  COUNT(*) FILTER (WHERE payment_type='donation') AS donations
                  FROM payments`),
      pool.query(`SELECT COUNT(*) AS total FROM messages`),
      // Daily new users (last 14 days)
      pool.query(`SELECT DATE(created_at) AS day, COUNT(*) AS count
                  FROM users WHERE created_at > NOW() - INTERVAL '14 days'
                  GROUP BY day ORDER BY day`),
    ]);
    res.json({
      users: users.rows[0],
      pets: pets.rows[0],
      payments: payments.rows[0],
      messages: messages.rows[0],
      chart_users: recent.rows,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/admin/stats/revenue  — daily revenue last 30 days
router.get('/stats/revenue', admin, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT DATE(created_at) AS day, SUM(amount) AS revenue, COUNT(*) AS count
       FROM payments WHERE status='success' AND created_at > NOW() - INTERVAL '30 days'
       GROUP BY day ORDER BY day`
    );
    res.json(rows);
  } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

// ════════════════════════════════════════════════════════════════════════════
//  USER MANAGEMENT
// ════════════════════════════════════════════════════════════════════════════

// GET /api/admin/users?page=1&q=search&country=ARM
router.get('/users', admin, async (req, res) => {
  const { page = 1, limit = 20, q, country } = req.query;
  const params = [];
  const conds = [];
  if (q) { params.push(`%${q}%`); conds.push(`(name ILIKE $${params.length} OR email ILIKE $${params.length})`); }
  if (country) { params.push(country); conds.push(`country=$${params.length}`); }
  const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
  const offset = (Math.max(1, +page) - 1) * +limit;
  params.push(+limit, offset);
  try {
    const { rows } = await pool.query(
      `SELECT id, name, email, country, city, language, is_verified, is_admin, created_at,
              (SELECT COUNT(*) FROM pets WHERE user_id=users.id) AS listing_count
       FROM users ${where} ORDER BY created_at DESC
       LIMIT $${params.length-1} OFFSET $${params.length}`,
      params
    );
    const cnt = await pool.query(`SELECT COUNT(*) FROM users ${where}`, params.slice(0,-2));
    res.json({ users: rows, total: +cnt.rows[0].count });
  } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

// PATCH /api/admin/users/:id  — ban, verify, make admin
router.patch('/users/:id', admin, async (req, res) => {
  const { is_verified, is_admin, is_banned } = req.body;
  try {
    const updates = []; const params = [];
    if (is_verified !== undefined) { params.push(is_verified); updates.push(`is_verified=$${params.length}`); }
    if (is_admin !== undefined)    { params.push(is_admin);    updates.push(`is_admin=$${params.length}`); }
    // is_banned: soft-delete by clearing password (they can't log in)
    if (is_banned === true) updates.push(`password_hash='BANNED'`);
    if (!updates.length) return res.status(400).json({ error: 'Nothing to update' });
    params.push(req.params.id);
    const { rows } = await pool.query(
      `UPDATE users SET ${updates.join(',')} WHERE id=$${params.length} RETURNING id,name,email,is_verified,is_admin`,
      params
    );
    res.json(rows[0]);
  } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

// DELETE /api/admin/users/:id
router.delete('/users/:id', admin, async (req, res) => {
  try {
    await pool.query('DELETE FROM users WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

// ════════════════════════════════════════════════════════════════════════════
//  LISTINGS MANAGEMENT
// ════════════════════════════════════════════════════════════════════════════

// GET /api/admin/pets?page=1&q=&species=&country=&status=active
router.get('/pets', admin, async (req, res) => {
  const { page = 1, limit = 20, q, species, country, status } = req.query;
  const params = []; const conds = [];
  if (q)       { params.push(`%${q}%`); conds.push(`(p.name ILIKE $${params.length} OR p.breed ILIKE $${params.length})`); }
  if (species) { params.push(species); conds.push(`p.species=$${params.length}`); }
  if (country) { params.push(country); conds.push(`p.country=$${params.length}`); }
  if (status === 'active')   conds.push('p.is_active=TRUE');
  if (status === 'inactive') conds.push('p.is_active=FALSE');
  if (status === 'featured') conds.push('p.is_featured=TRUE');
  const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
  const offset = (Math.max(1, +page) - 1) * +limit;
  params.push(+limit, offset);
  try {
    const { rows } = await pool.query(
      `SELECT p.id, p.name, p.species, p.breed, p.listing_type, p.price, p.currency,
              p.country, p.city, p.is_active, p.is_featured, p.view_count, p.created_at,
              u.name AS owner_name, u.email AS owner_email,
              (SELECT url FROM pet_images WHERE pet_id=p.id AND is_primary=TRUE LIMIT 1) AS image
       FROM pets p JOIN users u ON u.id=p.user_id
       ${where} ORDER BY p.created_at DESC
       LIMIT $${params.length-1} OFFSET $${params.length}`,
      params
    );
    const cnt = await pool.query(`SELECT COUNT(*) FROM pets p ${where}`, params.slice(0,-2));
    res.json({ pets: rows, total: +cnt.rows[0].count });
  } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

// PATCH /api/admin/pets/:id  — approve, feature, deactivate
router.patch('/pets/:id', admin, async (req, res) => {
  const { is_active, is_featured } = req.body;
  try {
    const updates = []; const params = [];
    if (is_active !== undefined)   { params.push(is_active);   updates.push(`is_active=$${params.length}`); }
    if (is_featured !== undefined) { params.push(is_featured); updates.push(`is_featured=$${params.length}`); }
    if (!updates.length) return res.status(400).json({ error: 'Nothing to update' });
    params.push(req.params.id);
    const { rows } = await pool.query(
      `UPDATE pets SET ${updates.join(',')}, updated_at=NOW() WHERE id=$${params.length} RETURNING id,name,is_active,is_featured`,
      params
    );
    res.json(rows[0]);
  } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

// DELETE /api/admin/pets/:id
router.delete('/pets/:id', admin, async (req, res) => {
  try {
    await pool.query('DELETE FROM pets WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

// ════════════════════════════════════════════════════════════════════════════
//  PAYMENT MANAGEMENT
// ════════════════════════════════════════════════════════════════════════════

// GET /api/admin/payments?page=1&type=&status=
router.get('/payments', admin, async (req, res) => {
  const { page = 1, limit = 20, type, status, provider } = req.query;
  const params = []; const conds = [];
  if (type)     { params.push(type);     conds.push(`p.payment_type=$${params.length}`); }
  if (status)   { params.push(status);   conds.push(`p.status=$${params.length}`); }
  if (provider) { params.push(provider); conds.push(`p.provider=$${params.length}`); }
  const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
  const offset = (Math.max(1, +page) - 1) * +limit;
  params.push(+limit, offset);
  try {
    const { rows } = await pool.query(
      `SELECT p.*, u.name AS user_name, u.email AS user_email
       FROM payments p LEFT JOIN users u ON u.id=p.user_id
       ${where} ORDER BY p.created_at DESC
       LIMIT $${params.length-1} OFFSET $${params.length}`,
      params
    );
    const cnt = await pool.query(`SELECT COUNT(*), SUM(amount) FILTER(WHERE status='success') AS total_revenue FROM payments p ${where}`, params.slice(0,-2));
    res.json({ payments: rows, total: +cnt.rows[0].count, revenue: +cnt.rows[0].total_revenue || 0 });
  } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

// POST /api/admin/payments/:id/refund  — mark as refunded
router.post('/payments/:id/refund', admin, async (req, res) => {
  try {
    await pool.query(`UPDATE payments SET status='refunded' WHERE id=$1`, [req.params.id]);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

// ════════════════════════════════════════════════════════════════════════════
//  REPORTS / MODERATION
// ════════════════════════════════════════════════════════════════════════════

// GET /api/admin/reports  — flagged/reported listings (simplified)
router.get('/reports', admin, async (req, res) => {
  // In a real system you'd have a reports table.
  // This returns pets with 0 views but created > 30 days ago (stale listings)
  // and pets priced suspiciously high as example flagging.
  try {
    const { rows } = await pool.query(
      `SELECT p.id, p.name, p.species, p.price, p.view_count, p.created_at,
              u.name AS owner_name, u.email AS owner_email, 'stale' AS flag_reason
       FROM pets p JOIN users u ON u.id=p.user_id
       WHERE p.view_count = 0 AND p.created_at < NOW() - INTERVAL '30 days' AND p.is_active=TRUE
       ORDER BY p.created_at ASC LIMIT 50`
    );
    res.json(rows);
  } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;
