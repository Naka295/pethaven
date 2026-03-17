const router = require('express').Router();
const pool = require('../db/pool');
const { auth } = require('../middleware/auth');

// GET /api/messages/conversations
router.get('/conversations', auth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT DISTINCT ON (LEAST(m.from_user, m.to_user), GREATEST(m.from_user, m.to_user))
              m.id, m.body, m.created_at, m.is_read, m.pet_id,
              CASE WHEN m.from_user = $1 THEN m.to_user ELSE m.from_user END AS other_user_id,
              u.name AS other_user_name, u.avatar_url AS other_user_avatar,
              p.name AS pet_name
       FROM messages m
       JOIN users u ON u.id = CASE WHEN m.from_user=$1 THEN m.to_user ELSE m.from_user END
       LEFT JOIN pets p ON p.id = m.pet_id
       WHERE m.from_user=$1 OR m.to_user=$1
       ORDER BY LEAST(m.from_user,m.to_user), GREATEST(m.from_user,m.to_user), m.created_at DESC`,
      [req.user.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/messages/:userId
router.get('/:userId', auth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT m.*, u.name AS sender_name
       FROM messages m JOIN users u ON u.id = m.from_user
       WHERE (m.from_user=$1 AND m.to_user=$2) OR (m.from_user=$2 AND m.to_user=$1)
       ORDER BY m.created_at ASC`,
      [req.user.id, req.params.userId]
    );
    // Mark as read
    await pool.query(
      `UPDATE messages SET is_read=TRUE WHERE to_user=$1 AND from_user=$2 AND is_read=FALSE`,
      [req.user.id, req.params.userId]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/messages
router.post('/', auth, async (req, res) => {
  const { to_user, body, pet_id } = req.body;
  if (!to_user || !body) return res.status(400).json({ error: 'to_user and body required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO messages (from_user, to_user, pet_id, body) VALUES ($1,$2,$3,$4) RETURNING *`,
      [req.user.id, to_user, pet_id || null, body]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
