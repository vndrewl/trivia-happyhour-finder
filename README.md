# Local Bar & Restaurant Events Finder (Trivia / Happy Hours / Themed Nights)

A full-stack app to enter a location (or use geolocation) and discover **trivia nights**, **happy hours**, and **themed nights** from nearby bars and restaurants. Uses public APIs and optional AI extraction.

## What’s inside
- **server/**: Node + Express API
  - `/api/geocode` — Geocode an address using OpenStreetMap Nominatim
  - `/api/places` — Bars & restaurants near a point from **Foursquare**, **Google Places**, and **Yelp** (any combination that you configure)
  - `/api/events` — Local events filtered for "trivia", "happy hour", "theme night" (Eventbrite; Meetup optional)
  - `/api/aiExtract` — Optional regex-based extractor for happy hour & themed nights from venue pages (upgradeable with OpenAI)
- **client/**: Vite + React front-end
  - Clean UI with location input, geolocation button, category filters, and radius control
  - Results grouped by **Trivia**, **Happy Hours**, and **Themed Nights**
  - Nearby bars/restaurants list

> Works out-of-the-box for geocoding and UI. Live data requires API keys. AI extraction is optional and **off** by default.

---

## Prereqs
- Node.js **18+**
- Optional API keys (set in `server/.env`):
  - `FOURSQUARE_API_KEY`
  - `GOOGLE_PLACES_API_KEY`
  - `YELP_API_KEY`
  - `EVENTBRITE_API_TOKEN`
  - `MEETUP_TOKEN` (optional)
  - `OPENAI_API_KEY` (optional; only for smarter extraction in `/api/aiExtract`)

---

## Quick start (local)

```bash
# 1) Server
cd server
cp .env.example .env
# edit .env with any keys you have
npm i
npm run dev   # http://localhost:3001

# 2) Client
cd ../client
npm i
npm run dev   # http://localhost:5173
```

### Production build (serve client from the Node server)
```bash
cd client && npm run build
cd ../server && npm run start  # serves client build on http://localhost:3001
```

---

## Deployment (pick one)

### Option A) Render (Docker)
1. Add env vars in the Render service (see `.env` below).
2. Create a **Web Service** from this repo or upload the folder. Render will detect the **Dockerfile**.
3. The app exposes port **3001**. Health check: `/api/health`.

### Option B) Railway (Docker)
1. Create a new Railway project → **New → Deploy from Repo** (or upload).
2. Railway uses the Dockerfile automatically.
3. Add env vars and deploy.

### Option C) Fly.io (Docker)
1. Install flyctl; `fly launch` (use the provided `fly.toml` as a template).
2. Set secrets:
   ```bash
   fly secrets set FOURSQUARE_API_KEY=... EVENTBRITE_API_TOKEN=... CLIENT_ORIGIN="https://yourdomain"
   ```
3. `fly deploy`

### Option D) Bare VPS / Local Docker
```bash
docker build -t local-events-finder .
docker run -p 3001:3001 --env-file ./server/.env local-events-finder
```

---

## Environment Variables (`server/.env`)

```
PORT=3001
CLIENT_ORIGIN=http://localhost:5173

# Data sources (set any subset)
FOURSQUARE_API_KEY=
GOOGLE_PLACES_API_KEY=
YELP_API_KEY=
EVENTBRITE_API_TOKEN=
MEETUP_TOKEN=

# Optional AI for smarter extraction (NOT used by default)
OPENAI_API_KEY=

# Tuning
DEFAULT_SEARCH_RADIUS_METERS=5000
MAX_PLACES=60
MAX_EVENTS=80
```

---

## Extra notes
- `/api/places` merges results from whatever providers you’ve configured and de-dupes by name + approximate lat/lng.
- Happy hours are often posted as recurring events on Eventbrite or Meetup. For venues that only post on their site or Instagram, you can selectively use `/api/aiExtract?url=...` to parse their pages (subject to TOS/robots, and your own key usage).
