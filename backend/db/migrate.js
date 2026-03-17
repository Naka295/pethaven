/**
 * PetHaven — Database migration runner
 * Usage:
 *   node db/migrate.js           → run schema only
 *   node db/migrate.js --seed    → run schema + insert sample data
 */
require('dotenv').config();
const { Client } = require('pg');
const fs = require('fs');
const path = require('path');

async function migrate() {
  const client = new Client({ connectionString: process.env.DATABASE_URL,
    ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false });

  await client.connect();
  console.log('✅ Connected to database');

  // Run schema
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await client.query(schema);
  console.log('✅ Schema applied');

  // Optional seed
  if (process.argv.includes('--seed')) {
    const bcrypt = require('bcryptjs');
    const hash = await bcrypt.hash('password123', 12);

    // Admin user
    await client.query(`
      INSERT INTO users (name, email, password_hash, country, city, language, is_verified, is_admin)
      VALUES ('Admin', 'admin@pethaven.am', $1, 'ARM', 'Yerevan', 'hy', TRUE, TRUE)
      ON CONFLICT (email) DO NOTHING`, [hash]);

    // Demo user
    await client.query(`
      INSERT INTO users (name, email, password_hash, country, city, language, is_verified)
      VALUES ('Ani Harutyunyan', 'ani@pethaven.am', $1, 'ARM', 'Yerevan', 'hy', TRUE)
      ON CONFLICT (email) DO NOTHING`, [hash]);

    // Sample pets
    const { rows: [admin] } = await client.query(`SELECT id FROM users WHERE email='ani@pethaven.am'`);
    if (admin) {
      const pets = [
        ['Max', 'dog', 'Golden Retriever', '2 years', 'male', 'adopt', null, 'ARM', 'Yerevan', 40.1872, 44.5152, true, false],
        ['Luna', 'cat', 'Persian', '6 months', 'female', 'sale', 180, 'ARM', 'Gyumri', 40.7942, 43.8453, true, true],
        ['Rio', 'bird', 'African Grey Parrot', '3 years', 'male', 'gift', null, 'RUS', 'Moscow', 55.7558, 37.6173, false, false],
        ['Spike', 'reptile', 'Bearded Dragon', '1 year', 'male', 'sale', 95, 'GEO', 'Tbilisi', 41.6938, 44.8015, false, false],
      ];
      for (const [name, species, breed, age, gender, type, price, country, city, lat, lng, vax, featured] of pets) {
        await client.query(`
          INSERT INTO pets (user_id,name,species,breed,age_label,gender,listing_type,price,country,city,lat,lng,is_vaccinated,is_featured)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
          ON CONFLICT DO NOTHING`,
          [admin.id, name, species, breed, age, gender, type, price, country, city, lat, lng, vax, featured]);
      }
    }
    console.log('✅ Seed data inserted');
    console.log('   Admin login: admin@pethaven.am / password123');
    console.log('   Demo login:  ani@pethaven.am / password123');
  }

  await client.end();
  console.log('🐾 Migration complete');
}

migrate().catch(err => { console.error('Migration failed:', err.message); process.exit(1); });
