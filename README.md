# 🐾 PetHaven — Complete Setup & Deployment Guide

Pet marketplace for Armenia 🇦🇲 · Russia 🇷🇺 · Georgia 🇬🇪

---

## Project structure

```
pethaven/
├── .github/
│   └── workflows/
│       └── deploy.yml          ← CI/CD: auto-deploy on git push
├── .gitignore
│
├── backend/
│   ├── chat.js                 ← WebSocket real-time chat server
│   ├── server.js               ← Express app entry point
│   ├── package.json
│   ├── Dockerfile              ← Production container
│   ├── railway.toml            ← Railway deployment config
│   ├── .env.example            ← Copy to .env and fill in
│   ├── db/
│   │   ├── schema.sql          ← PostgreSQL schema (run once)
│   │   ├── pool.js             ← DB connection pool
│   │   └── migrate.js          ← Migration + seed runner
│   ├── middleware/
│   │   └── auth.js             ← JWT auth middleware
│   └── routes/
│       ├── auth.js             ← Register / Login / Profile
│       ├── pets.js             ← CRUD + filters + map + favourites
│       ├── payments.js         ← Stripe + Idram + donations
│       ├── messages.js         ← Conversations
│       ├── upload.js           ← Cloudinary photo uploads
│       ├── admin.js            ← Admin dashboard API
│       └── seo.js              ← Sitemap + robots.txt + meta tags
│
└── frontend/
    ├── vercel.json             ← Vercel deployment config
    └── public/
        ├── index.html          ← Full SPA
        ├── manifest.json       ← PWA manifest
        ├── sw.js               ← Service worker (offline support)
        └── js/
            ├── i18n.js         ← Translations: EN | RU | HY
            └── api.js          ← API client (connects to backend)
```

---

## Step 1 — Local development

```bash
# Clone your repo
git clone https://github.com/YOUR_USERNAME/pethaven
cd pethaven

# Backend
cd backend
cp .env.example .env
# Fill in .env (see below)
npm install
node db/migrate.js --seed     # creates tables + demo data
npm run dev                   # starts on http://localhost:4000

# Frontend (separate terminal)
cd ../frontend/public
npx serve .                   # or: python3 -m http.server 3000
# Open http://localhost:3000
```

### .env values to fill in locally

```env
DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5432/pethaven
JWT_SECRET=any_long_random_string_here
PORT=4000
NODE_ENV=development
CLIENT_URL=http://localhost:3000

# Leave these blank until you have the accounts:
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
STRIPE_SECRET_KEY=
IDRAM_ACCOUNT_ID=
IDRAM_SECRET_KEY=
BUYMEACOFFEE_USERNAME=pethaven
```

---

## Step 2 — Create accounts (all free)

| Service | URL | Purpose | Cost |
|---------|-----|---------|------|
| GitHub | github.com | Code hosting + CI/CD | Free |
| Supabase | supabase.com | PostgreSQL database | Free |
| Railway | railway.app | Backend hosting | $5/mo |
| Vercel | vercel.com | Frontend hosting | Free |
| Cloudinary | cloudinary.com | Photo storage | Free |
| Buy Me a Coffee | buymeacoffee.com | Donations | Free |

---

## Step 3 — Push to GitHub

```bash
cd pethaven
git init
git add .
git commit -m "Initial commit — PetHaven v1.0"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/pethaven.git
git push -u origin main
```

---

## Step 4 — Set up Supabase (database)

1. Go to **supabase.com** → New project → name it `pethaven`
2. Choose region: **Europe (Frankfurt)** — closest to Armenia
3. Once created: **SQL Editor** → paste contents of `backend/db/schema.sql` → Run
4. Go to **Settings → Database → Connection string → URI** → copy it
5. Save this as `DATABASE_URL` — you'll need it in Railway

---

## Step 5 — Deploy backend to Railway

1. Go to **railway.app** → New Project → Deploy from GitHub repo
2. Select your `pethaven` repo
3. Set **Root Directory** to `/backend`
4. Go to **Variables** tab → add all these:

```
DATABASE_URL          = (paste from Supabase)
JWT_SECRET            = (run: node -e "console.log(require('crypto').randomBytes(64).toString('hex'))")
NODE_ENV              = production
PORT                  = 4000
CLIENT_URL            = https://pethaven.vercel.app   (update after Vercel deploy)
CLOUDINARY_CLOUD_NAME = (from cloudinary.com dashboard)
CLOUDINARY_API_KEY    = (from cloudinary.com dashboard)
CLOUDINARY_API_SECRET = (from cloudinary.com dashboard)
BUYMEACOFFEE_USERNAME = pethaven
```

5. Railway auto-deploys. Click **Generate Domain** → save your URL

**Test:** open `https://YOUR-RAILWAY-URL.up.railway.app/api/health`
Should return: `{"status":"ok"}`

---

## Step 6 — Deploy frontend to Vercel

1. Go to **vercel.com** → New Project → Import from GitHub
2. Select `pethaven` repo, set **Root Directory** to `/frontend`
3. Add environment variable:
   ```
   API_BASE = https://YOUR-RAILWAY-URL.up.railway.app
   ```
4. Click Deploy → get your URL e.g. `pethaven.vercel.app`
5. Go back to Railway → update `CLIENT_URL` to your Vercel URL

---

## Step 7 — Set up CI/CD (auto-deploy forever)

Add these secrets in GitHub → Settings → Secrets → Actions:

| Secret | Where to get it |
|--------|----------------|
| `RAILWAY_TOKEN` | railway.app → Account → Tokens → Create |
| `RAILWAY_DOMAIN` | your Railway URL without https:// |
| `DATABASE_URL` | Supabase connection string |
| `VERCEL_TOKEN` | vercel.com → Settings → Tokens → Create |
| `VERCEL_ORG_ID` | vercel.com → Settings → Team ID |
| `VERCEL_PROJECT_ID` | Vercel project → Settings → Project ID |

After this, every `git push main` auto-deploys everything. ✅

---

## Step 8 — Get a domain (optional but recommended)

| Domain | Registrar | Cost |
|--------|-----------|------|
| pethaven.am | amnic.am | ~$30/yr |
| pethaven.com | namecheap.com | ~$15/yr |
| pethaven.app | Google Domains | ~$14/yr |

DNS records to add:
```
@ (A record)   →  76.76.21.21              (Vercel)
www (CNAME)    →  cname.vercel-dns.com     (Vercel)
api (CNAME)    →  YOUR-RAILWAY-URL          (Railway)
```

---

## API Reference

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| POST | /api/auth/register | — | Register |
| POST | /api/auth/login | — | Login → JWT |
| GET | /api/auth/me | ✓ | Current user |
| PATCH | /api/auth/me | ✓ | Update profile |
| GET | /api/pets | — | List + filter |
| GET | /api/pets/map | — | Map pins |
| GET | /api/pets/:id | — | Pet detail |
| POST | /api/pets | ✓ | Create listing |
| PATCH | /api/pets/:id | ✓ | Update listing |
| DELETE | /api/pets/:id | ✓ | Delete |
| POST | /api/pets/:id/favourite | ✓ | Toggle save |
| POST | /api/upload/pet/:id | ✓ | Upload photos |
| GET | /api/messages/conversations | ✓ | All chats |
| POST | /api/messages | ✓ | Send message |
| POST | /api/payments/stripe/featured | ✓ | Feature ($4.99) |
| POST | /api/payments/stripe/donate | — | Card donation |
| POST | /api/payments/idram/init | ✓ | Idram (AMD) |
| GET | /api/admin/stats | admin | Dashboard stats |
| GET | /sitemap.xml | — | SEO sitemap |
| GET | /robots.txt | — | SEO robots |
| GET | /api/health | — | Health check |
| WS | /ws/chat?token= | JWT | Real-time chat |

---

## Monthly cost

| Service | Cost |
|---------|------|
| Railway (backend) | $5.00 |
| Supabase (database) | $0 |
| Vercel (frontend) | $0 |
| Cloudinary (photos) | $0 |
| Domain | ~$1.25 |
| **Total** | **~$6.25/mo** |

2 featured listing payments ($4.99 each) = hosting covered for the month.

---

## Admin access

After running `node db/migrate.js --seed`:
- Admin: `admin@pethaven.am` / `password123`
- Demo user: `ani@pethaven.am` / `password123`

**Change these passwords immediately after first login.**
