const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { body, validationResult } = require('express-validator');
const pool = require('../db/pool');
const { auth } = require('../middleware/auth');

const sign = (user) =>
  jwt.sign({ id: user.id, email: user.email }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });

// ── POST /api/auth/register ───────────────────────────────────────────────
router.post(
  '/register',
  [
    body('name').trim().notEmpty().withMessage('Name is required'),
    body('email').isEmail().normalizeEmail(),
    body('password').isLength({ min: 6 }).withMessage('Password min 6 chars'),
    body('country').optional().isLength({ min: 2, max: 3 }),
    body('language').optional().isIn(['en', 'ru', 'hy']),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { name, email, password, country = 'ARM', city, language = 'en' } = req.body;

    try {
      const exists = await pool.query('SELECT id FROM users WHERE email=$1', [email]);
      if (exists.rows.length) return res.status(409).json({ error: 'Email already registered' });

      const hash = await bcrypt.hash(password, 12);
      const { rows } = await pool.query(
        `INSERT INTO users (name,email,password_hash,country,city,language)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,name,email,country,city,language,created_at`,
        [name, email, hash, country, city, language]
      );
      res.status(201).json({ token: sign(rows[0]), user: rows[0] });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// ── POST /api/auth/login ──────────────────────────────────────────────────
router.post(
  '/login',
  [body('email').isEmail().normalizeEmail(), body('password').notEmpty()],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { email, password } = req.body;
    try {
      const { rows } = await pool.query('SELECT * FROM users WHERE email=$1', [email]);
      if (!rows.length) return res.status(401).json({ error: 'Invalid credentials' });

      const user = rows[0];
      const match = await bcrypt.compare(password, user.password_hash);
      if (!match) return res.status(401).json({ error: 'Invalid credentials' });

      const { password_hash, ...safe } = user;
      res.json({ token: sign(safe), user: safe });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// ── GET /api/auth/me ──────────────────────────────────────────────────────
router.get('/me', auth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT id,name,email,avatar_url,phone,bio,country,city,language,is_verified,created_at FROM users WHERE id=$1',
      [req.user.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'User not found' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── PATCH /api/auth/me ────────────────────────────────────────────────────
router.patch('/me', auth, async (req, res) => {
  const { name, phone, bio, city, country, language } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE users SET
         name=COALESCE($1,name), phone=COALESCE($2,phone),
         bio=COALESCE($3,bio), city=COALESCE($4,city),
         country=COALESCE($5,country), language=COALESCE($6,language),
         updated_at=NOW()
       WHERE id=$7
       RETURNING id,name,email,avatar_url,phone,bio,country,city,language`,
      [name, phone, bio, city, country, language, req.user.id]
    );
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
