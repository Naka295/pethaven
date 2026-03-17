/**
 * PetHaven — SEO utilities
 * Routes: /sitemap.xml, /robots.txt
 * Middleware: generateMeta() for SSR meta tags
 */

const router = require('express').Router();
const pool = require('../db/pool');

const BASE_URL = process.env.CLIENT_URL || 'https://pethaven.am';

// ── robots.txt ────────────────────────────────────────────────────────────
router.get('/robots.txt', (req, res) => {
  res.type('text/plain');
  res.send(`User-agent: *
Allow: /
Disallow: /admin/
Disallow: /profile/
Disallow: /api/

Sitemap: ${BASE_URL}/sitemap.xml`);
});

// ── Sitemap.xml ───────────────────────────────────────────────────────────
router.get('/sitemap.xml', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, updated_at FROM pets WHERE is_active=TRUE ORDER BY updated_at DESC LIMIT 5000`
    );

    const staticPages = [
      { url: '/', priority: '1.0', freq: 'daily' },
      { url: '/browse', priority: '0.9', freq: 'hourly' },
      { url: '/post', priority: '0.7', freq: 'monthly' },
      { url: '/about', priority: '0.5', freq: 'monthly' },
      { url: '/blog', priority: '0.6', freq: 'weekly' },
    ];

    const petPages = rows.map(p => ({
      url: `/pets/${p.id}`,
      lastmod: new Date(p.updated_at).toISOString().split('T')[0],
      priority: '0.8',
      freq: 'weekly',
    }));

    const allPages = [...staticPages, ...petPages];

    res.type('application/xml');
    res.send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${allPages.map(p => `  <url>
    <loc>${BASE_URL}${p.url}</loc>
    ${p.lastmod ? `<lastmod>${p.lastmod}</lastmod>` : ''}
    <changefreq>${p.freq}</changefreq>
    <priority>${p.priority}</priority>
  </url>`).join('\n')}
</urlset>`);
  } catch (err) {
    res.status(500).send('<?xml version="1.0"?><urlset/>');
  }
});

// ── Structured data helper (JSON-LD for pet listings) ─────────────────────
function petStructuredData(pet, baseUrl = BASE_URL) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: `${pet.name} — ${pet.breed || pet.species}`,
    description: pet.description || `${pet.listing_type === 'adopt' ? 'For adoption' : pet.listing_type === 'sale' ? 'For sale' : 'Free gift'}: ${pet.name}, ${pet.age_label || ''} ${pet.species} in ${pet.city || ''}, ${pet.country}`,
    image: pet.primary_image || `${baseUrl}/images/default-pet.jpg`,
    url: `${baseUrl}/pets/${pet.id}`,
    offers: {
      '@type': 'Offer',
      price: pet.price || 0,
      priceCurrency: pet.currency || 'USD',
      availability: pet.is_active
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock',
      seller: {
        '@type': 'Person',
        name: pet.owner_name,
      },
    },
    additionalProperty: [
      { '@type': 'PropertyValue', name: 'Species', value: pet.species },
      { '@type': 'PropertyValue', name: 'Breed', value: pet.breed },
      { '@type': 'PropertyValue', name: 'Age', value: pet.age_label },
      { '@type': 'PropertyValue', name: 'Gender', value: pet.gender },
      pet.is_vaccinated && { '@type': 'PropertyValue', name: 'Vaccinated', value: 'Yes' },
    ].filter(Boolean),
  };
}

// ── Organization structured data (site-wide) ──────────────────────────────
function orgStructuredData() {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'PetHaven',
    url: BASE_URL,
    logo: `${BASE_URL}/images/logo.png`,
    sameAs: [
      'https://www.facebook.com/pethaven',
      'https://www.instagram.com/pethaven',
      'https://t.me/pethaven',
    ],
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'customer service',
      email: 'hello@pethaven.am',
      availableLanguage: ['English', 'Armenian', 'Russian'],
    },
    areaServed: ['AM', 'RU', 'GE'],
  };
}

// ── GET /api/seo/meta/:petId — returns meta tags for SSR or prerender ─────
router.get('/meta/:petId', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT p.*, u.name AS owner_name,
              (SELECT url FROM pet_images WHERE pet_id=p.id AND is_primary=TRUE LIMIT 1) AS primary_image
       FROM pets p JOIN users u ON u.id=p.user_id WHERE p.id=$1`,
      [req.params.petId]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    const p = rows[0];
    const title = `${p.name} — ${p.breed || p.species} ${p.listing_type === 'adopt' ? 'for adoption' : p.listing_type === 'gift' ? 'free gift' : 'for sale'} in ${p.city || p.country} | PetHaven`;
    const desc = (p.description || `${p.name} is a ${p.age_label || ''} ${p.breed || p.species} available for ${p.listing_type} in ${p.city || p.country}.`).slice(0, 160);

    res.json({
      title,
      description: desc,
      og: {
        title,
        description: desc,
        image: p.primary_image || `${BASE_URL}/images/og-default.jpg`,
        url: `${BASE_URL}/pets/${p.id}`,
        type: 'product',
        locale: 'en_US',
        site_name: 'PetHaven',
      },
      twitter: {
        card: 'summary_large_image',
        title,
        description: desc,
        image: p.primary_image || `${BASE_URL}/images/og-default.jpg`,
      },
      structuredData: petStructuredData(p),
    });
  } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

module.exports = { router, petStructuredData, orgStructuredData };
