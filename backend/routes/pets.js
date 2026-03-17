const router = require('express').Router();
const pool = require('../db/pool');
const { auth, optionalAuth } = require('../middleware/auth');
const { body, query, validationResult } = require('express-validator');

// ── GET /api/pets ─────────────────────────────────────────────────────────
// Supports: ?species=dog&country=ARM&listing_type=adopt&page=1&limit=20
//           &min_price=0&max_price=500&q=labrador&lat=40.18&lng=44.51&radius_km=50
router.get('/', optionalAuth, async (req, res) => {
  try {
    const {
      species, country, listing_type, q, gender,
      vaccinated, neutered,
      min_price, max_price,
      lat, lng, radius_km = 50,
      sort = 'newest',
      page = 1, limit = 24,
    } = req.query;

    const params = [];
    const conditions = ['p.is_active = TRUE'];

    if (species)       { params.push(species);       conditions.push(`p.species = $${params.length}`); }
    if (country)       { params.push(country);        conditions.push(`p.country = $${params.length}`); }
    if (listing_type)  { params.push(listing_type);   conditions.push(`p.listing_type = $${params.length}`); }
    if (gender)        { params.push(gender);          conditions.push(`p.gender = $${params.length}`); }
    if (vaccinated === 'true') conditions.push('p.is_vaccinated = TRUE');
    if (neutered === 'true')   conditions.push('p.is_neutered = TRUE');
    if (min_price)     { params.push(+min_price);     conditions.push(`p.price >= $${params.length}`); }
    if (max_price)     { params.push(+max_price);     conditions.push(`p.price <= $${params.length}`); }
    if (q) {
      params.push(`%${q.toLowerCase()}%`);
      conditions.push(`(LOWER(p.name) LIKE $${params.length} OR LOWER(p.breed) LIKE $${params.length} OR LOWER(p.description) LIKE $${params.length})`);
    }

    // Geo radius filter (using Haversine approx via bounding box for performance)
    if (lat && lng) {
      const r = +radius_km;
      const latDelta = r / 111.0;
      const lngDelta = r / (111.0 * Math.cos((+lat * Math.PI) / 180));
      params.push(+lat - latDelta, +lat + latDelta, +lng - lngDelta, +lng + lngDelta);
      const i = params.length;
      conditions.push(`p.lat BETWEEN $${i-3} AND $${i-2} AND p.lng BETWEEN $${i-1} AND $${i}`);
    }

    const where = 'WHERE ' + conditions.join(' AND ');
    const orderMap = {
      newest: 'p.created_at DESC',
      oldest: 'p.created_at ASC',
      price_asc: 'p.price ASC NULLS FIRST',
      price_desc: 'p.price DESC NULLS LAST',
      popular: 'p.view_count DESC',
    };
    const orderBy = orderMap[sort] || orderMap.newest;

    const offset = (Math.max(1, +page) - 1) * Math.min(48, +limit);
    params.push(Math.min(48, +limit), offset);
    const limitClause = `LIMIT $${params.length - 1} OFFSET $${params.length}`;

    const { rows } = await pool.query(
      `SELECT p.*,
              u.name AS owner_name, u.avatar_url AS owner_avatar,
              i.url AS primary_image
       FROM pets p
       JOIN users u ON u.id = p.user_id
       LEFT JOIN pet_images i ON i.pet_id = p.id AND i.is_primary = TRUE
       ${where}
       ORDER BY p.is_featured DESC, ${orderBy}
       ${limitClause}`,
      params
    );

    // total count (without limit)
    const countParams = params.slice(0, -2);
    const { rows: countRows } = await pool.query(
      `SELECT COUNT(*) FROM pets p ${where}`,
      countParams
    );

    res.json({ pets: rows, total: +countRows[0].count, page: +page, limit: +limit });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ── GET /api/pets/map ─────────────────────────────────────────────────────
// Lightweight endpoint returning only id, lat, lng, species, listing_type, name, price
router.get('/map', async (req, res) => {
  try {
    const { country, species, listing_type } = req.query;
    const params = [];
    const conditions = ['is_active = TRUE', 'lat IS NOT NULL', 'lng IS NOT NULL'];
    if (country)      { params.push(country);      conditions.push(`country = $${params.length}`); }
    if (species)      { params.push(species);       conditions.push(`species = $${params.length}`); }
    if (listing_type) { params.push(listing_type);  conditions.push(`listing_type = $${params.length}`); }

    const { rows } = await pool.query(
      `SELECT id, lat, lng, species, listing_type, name, price, currency, city
       FROM pets WHERE ${conditions.join(' AND ')} LIMIT 2000`,
      params
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── GET /api/pets/:id ─────────────────────────────────────────────────────
router.get('/:id', optionalAuth, async (req, res) => {
  try {
    // Increment view count
    await pool.query('UPDATE pets SET view_count = view_count + 1 WHERE id=$1', [req.params.id]);

    const { rows } = await pool.query(
      `SELECT p.*,
              u.name AS owner_name, u.avatar_url AS owner_avatar,
              u.phone AS owner_phone, u.created_at AS owner_since,
              json_agg(json_build_object('url', i.url, 'is_primary', i.is_primary) ORDER BY i.sort_order) FILTER (WHERE i.id IS NOT NULL) AS images
       FROM pets p
       JOIN users u ON u.id = p.user_id
       LEFT JOIN pet_images i ON i.pet_id = p.id
       WHERE p.id = $1
       GROUP BY p.id, u.id`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Pet not found' });

    // is it in current user's favourites?
    let is_favourite = false;
    if (req.user) {
      const fav = await pool.query(
        'SELECT 1 FROM favourites WHERE user_id=$1 AND pet_id=$2',
        [req.user.id, req.params.id]
      );
      is_favourite = fav.rows.length > 0;
    }
    res.json({ ...rows[0], is_favourite });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── POST /api/pets ────────────────────────────────────────────────────────
router.post('/', auth, [
  body('name').trim().notEmpty(),
  body('species').isIn(['dog','cat','bird','reptile','rabbit','fish','exotic','farm','other']),
  body('listing_type').isIn(['adopt','sale','gift']),
  body('country').notEmpty(),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const {
    name, species, breed, age_label, gender, listing_type,
    price, currency, description, country, city, lat, lng,
    is_vaccinated, is_neutered, is_microchipped, is_vet_checked,
  } = req.body;

  try {
    const { rows } = await pool.query(
      `INSERT INTO pets (user_id,name,species,breed,age_label,gender,listing_type,
                         price,currency,description,country,city,lat,lng,
                         is_vaccinated,is_neutered,is_microchipped,is_vet_checked)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       RETURNING *`,
      [req.user.id, name, species, breed, age_label, gender, listing_type,
       price || null, currency || 'USD', description, country, city,
       lat || null, lng || null,
       !!is_vaccinated, !!is_neutered, !!is_microchipped, !!is_vet_checked]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ── PATCH /api/pets/:id ───────────────────────────────────────────────────
router.patch('/:id', auth, async (req, res) => {
  try {
    const { rows: existing } = await pool.query('SELECT user_id FROM pets WHERE id=$1', [req.params.id]);
    if (!existing.length) return res.status(404).json({ error: 'Not found' });
    if (existing[0].user_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });

    const fields = ['name','species','breed','age_label','gender','listing_type','price',
                    'currency','description','country','city','lat','lng','is_active',
                    'is_vaccinated','is_neutered','is_microchipped','is_vet_checked'];
    const updates = [];
    const params = [];
    fields.forEach(f => {
      if (req.body[f] !== undefined) {
        params.push(req.body[f]);
        updates.push(`${f}=$${params.length}`);
      }
    });
    if (!updates.length) return res.status(400).json({ error: 'Nothing to update' });
    params.push(req.params.id);
    const { rows } = await pool.query(
      `UPDATE pets SET ${updates.join(',')}, updated_at=NOW() WHERE id=$${params.length} RETURNING *`,
      params
    );
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── DELETE /api/pets/:id ──────────────────────────────────────────────────
router.delete('/:id', auth, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT user_id FROM pets WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    if (rows[0].user_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });
    await pool.query('DELETE FROM pets WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── POST /api/pets/:id/favourite ──────────────────────────────────────────
router.post('/:id/favourite', auth, async (req, res) => {
  try {
    const exists = await pool.query(
      'SELECT 1 FROM favourites WHERE user_id=$1 AND pet_id=$2',
      [req.user.id, req.params.id]
    );
    if (exists.rows.length) {
      await pool.query('DELETE FROM favourites WHERE user_id=$1 AND pet_id=$2', [req.user.id, req.params.id]);
      return res.json({ saved: false });
    }
    await pool.query('INSERT INTO favourites (user_id,pet_id) VALUES ($1,$2)', [req.user.id, req.params.id]);
    res.json({ saved: true });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── GET /api/pets/user/favourites ─────────────────────────────────────────
router.get('/user/favourites', auth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT p.*, i.url AS primary_image
       FROM pets p
       JOIN favourites f ON f.pet_id = p.id
       LEFT JOIN pet_images i ON i.pet_id = p.id AND i.is_primary = TRUE
       WHERE f.user_id = $1 ORDER BY f.created_at DESC`,
      [req.user.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
