-- PetHaven International — PostgreSQL Schema
-- Run: psql -U postgres -d pethaven -f schema.sql

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ─── USERS ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name          VARCHAR(120) NOT NULL,
  email         VARCHAR(200) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  avatar_url    TEXT,
  phone         VARCHAR(30),
  bio           TEXT,
  country       VARCHAR(3) NOT NULL DEFAULT 'ARM',  -- ISO 3166-1 alpha-3
  city          VARCHAR(100),
  language      VARCHAR(5) NOT NULL DEFAULT 'en',   -- en | ru | hy
  is_verified   BOOLEAN DEFAULT FALSE,
  is_admin      BOOLEAN DEFAULT FALSE,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

-- ─── PETS ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS pets (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_type  VARCHAR(10) NOT NULL CHECK (listing_type IN ('adopt','sale','gift')),
  species       VARCHAR(30) NOT NULL,  -- dog|cat|bird|reptile|rabbit|fish|exotic|farm|other
  name          VARCHAR(80) NOT NULL,
  breed         VARCHAR(100),
  age_label     VARCHAR(40),           -- "2 years", "6 months" etc
  gender        VARCHAR(10) CHECK (gender IN ('male','female','unknown')),
  price         NUMERIC(10,2),         -- NULL if free/gift
  currency      VARCHAR(3) DEFAULT 'USD',
  description   TEXT,
  country       VARCHAR(3) NOT NULL,
  city          VARCHAR(100),
  lat           NUMERIC(9,6),
  lng           NUMERIC(9,6),
  is_vaccinated   BOOLEAN DEFAULT FALSE,
  is_neutered     BOOLEAN DEFAULT FALSE,
  is_microchipped BOOLEAN DEFAULT FALSE,
  is_vet_checked  BOOLEAN DEFAULT FALSE,
  is_active     BOOLEAN DEFAULT TRUE,
  is_featured   BOOLEAN DEFAULT FALSE,
  view_count    INTEGER DEFAULT 0,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

-- ─── PET IMAGES ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS pet_images (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  pet_id     UUID NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
  url        TEXT NOT NULL,
  public_id  TEXT,                  -- Cloudinary public_id for deletion
  is_primary BOOLEAN DEFAULT FALSE,
  sort_order INTEGER DEFAULT 0
);

-- ─── FAVOURITES ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS favourites (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pet_id  UUID NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (user_id, pet_id)
);

-- ─── MESSAGES ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS messages (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  from_user   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pet_id      UUID REFERENCES pets(id) ON DELETE SET NULL,
  body        TEXT NOT NULL,
  is_read     BOOLEAN DEFAULT FALSE,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ─── PAYMENTS ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS payments (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id         UUID REFERENCES users(id) ON DELETE SET NULL,
  payment_type    VARCHAR(30) NOT NULL, -- 'featured_listing'|'donation'
  provider        VARCHAR(20) NOT NULL, -- 'stripe'|'idram'|'buymeacoffee'|'paypal'
  provider_ref    TEXT,                 -- external transaction ID
  amount          NUMERIC(10,2) NOT NULL,
  currency        VARCHAR(3) NOT NULL DEFAULT 'USD',
  status          VARCHAR(20) DEFAULT 'pending', -- pending|success|failed|refunded
  metadata        JSONB,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

-- ─── REVIEWS ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS reviews (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  reviewer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reviewed_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating      SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment     TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(reviewer_id, reviewed_id)
);

-- ─── INDEXES ──────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_pets_species    ON pets(species);
CREATE INDEX IF NOT EXISTS idx_pets_country    ON pets(country);
CREATE INDEX IF NOT EXISTS idx_pets_listing    ON pets(listing_type);
CREATE INDEX IF NOT EXISTS idx_pets_active     ON pets(is_active);
CREATE INDEX IF NOT EXISTS idx_pets_location   ON pets(lat, lng);
CREATE INDEX IF NOT EXISTS idx_pets_user       ON pets(user_id);
CREATE INDEX IF NOT EXISTS idx_messages_users  ON messages(from_user, to_user);
CREATE INDEX IF NOT EXISTS idx_favourites_user ON favourites(user_id);
