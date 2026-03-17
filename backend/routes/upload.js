const router = require('express').Router();
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const pool = require('../db/pool');
const { auth } = require('../middleware/auth');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (req, file, cb) => {
    if (['image/jpeg','image/png','image/webp'].includes(file.mimetype)) cb(null, true);
    else cb(new Error('Only JPEG/PNG/WEBP allowed'));
  },
});

// POST /api/upload/pet/:petId  (multipart, field name: "images", up to 8 files)
router.post('/pet/:petId', auth, upload.array('images', 8), async (req, res) => {
  try {
    // Verify ownership
    const { rows } = await pool.query('SELECT user_id FROM pets WHERE id=$1', [req.params.petId]);
    if (!rows.length) return res.status(404).json({ error: 'Pet not found' });
    if (rows[0].user_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });

    const uploaded = [];
    for (let i = 0; i < req.files.length; i++) {
      const file = req.files[i];
      const result = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          { folder: 'pethaven/pets', transformation: [{ width: 800, height: 800, crop: 'limit', quality: 'auto' }] },
          (err, res) => err ? reject(err) : resolve(res)
        );
        stream.end(file.buffer);
      });

      const isPrimary = i === 0;
      const { rows: imgRows } = await pool.query(
        `INSERT INTO pet_images (pet_id, url, public_id, is_primary, sort_order)
         VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [req.params.petId, result.secure_url, result.public_id, isPrimary, i]
      );
      uploaded.push(imgRows[0]);
    }
    res.json(uploaded);
  } catch (err) {
    console.error('Upload error:', err);
    res.status(500).json({ error: 'Upload failed' });
  }
});

// DELETE /api/upload/image/:imageId
router.delete('/image/:imageId', auth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT i.*, p.user_id FROM pet_images i JOIN pets p ON p.id=i.pet_id WHERE i.id=$1`,
      [req.params.imageId]
    );
    if (!rows.length) return res.status(404).json({ error: 'Image not found' });
    if (rows[0].user_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });

    if (rows[0].public_id) await cloudinary.uploader.destroy(rows[0].public_id);
    await pool.query('DELETE FROM pet_images WHERE id=$1', [req.params.imageId]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Delete failed' });
  }
});

module.exports = router;
