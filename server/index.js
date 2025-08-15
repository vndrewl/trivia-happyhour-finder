import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3001;
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173';

app.use(cors({ origin: CLIENT_ORIGIN }));
app.use(express.json());

const DEFAULT_RADIUS = Number(process.env.DEFAULT_SEARCH_RADIUS_METERS || 5000);
const MAX_PLACES = Number(process.env.MAX_PLACES || 60);
const MAX_EVENTS = Number(process.env.MAX_EVENTS || 80);

// ---------- Helpers ----------
function metersToMiles(m) { return m / 1609.344; }
function milesToMeters(mi) { return mi * 1609.344; }

function haversineMiles(lat1, lon1, lat2, lon2) {
  const R = 3958.8; // miles
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2) ** 2 +
            Math.cos(lat1 * Math.PI/180) * Math.cos(lat2 * Math.PI/180) *
            Math.sin(dLon/2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

const categoryKeywords = {
  trivia: ['trivia', 'quiz night', 'pub quiz', 'trivia night'],
  happy_hour: ['happy hour', 'happy-hour', 'half-price drinks'],
  themed: ['theme night', 'themed night', 'karaoke', '80s night', 'ladies night', 'latin night']
};

function tagEvent(name = '', description = '') {
  const text = `${name} ${description}`.toLowerCase();
  const tags = [];
  for (const [tag, words] of Object.entries(categoryKeywords)) {
    if (words.some(w => text.includes(w))) tags.push(tag);
  }
  return tags;
}

function uniqueByKey(items, keyFn) {
  const seen = new Set();
  const out = [];
  for (const it of items) {
    const k = keyFn(it);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(it);
  }
  return out;
}

// ---------- Routes ----------

// Health
app.get('/api/health', (_, res) => res.json({ ok: true }));

// Geocode (OpenStreetMap Nominatim)
app.get('/api/geocode', async (req, res) => {
  try {
    const q = (req.query.q || '').toString();
    if (!q) return res.status(400).json({ error: 'Missing q parameter' });
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('q', q);
    url.searchParams.set('format', 'json');
    url.searchParams.set('limit', '1');

    const resp = await fetch(url, {
      headers: { 'User-Agent': 'local-events-finder/0.2 (non-commercial demo)' }
    });
    if (!resp.ok) throw new Error(`Nominatim error: ${resp.status}`);
    const data = await resp.json();
    if (!data?.length) return res.status(404).json({ error: 'No results' });
    const first = data[0];
    res.json({
      lat: Number(first.lat),
      lng: Number(first.lon),
      display_name: first.display_name
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Places (Foursquare + Google Places + Yelp Fusion; any subset)
app.get('/api/places', async (req, res) => {
  try {
    const { lat, lng } = req.query;
    const radius = Number(req.query.radius || DEFAULT_RADIUS);
    if (!lat || !lng) return res.status(400).json({ error: 'lat,lng required' });

    const out = [];

    const add = (o) => { if (o && o.name) out.push(o); };

    const tryFoursquare = async () => {
      const key = process.env.FOURSQUARE_API_KEY;
      if (!key) return;
      const categories = ['13003','13018','13009','13007','13017','13065'].join(',');
      const url = new URL('https://api.foursquare.com/v3/places/search');
      url.searchParams.set('ll', `${lat},${lng}`);
      url.searchParams.set('radius', String(radius));
      url.searchParams.set('categories', categories);
      url.searchParams.set('limit', String(Math.min(50, MAX_PLACES)));
      url.searchParams.set('sort', 'DISTANCE');
      const resp = await fetch(url, { headers: { 'Authorization': key, 'Accept': 'application/json' } });
      if (!resp.ok) return;
      const data = await resp.json();
      (data.results || []).forEach(r => add({
        id: `fsq_${r.fsq_id}`,
        source: 'foursquare',
        name: r.name,
        venueName: r.name,
        address: r.location?.formatted_address,
        lat: r.geocodes?.main?.latitude,
        lng: r.geocodes?.main?.longitude,
        distance_mi: r.distance != null ? metersToMiles(Number(r.distance)) : null,
        tags: [],
        url: r.website || r.link,
      }));
    };

    const tryGoogle = async () => {
      const key = process.env.GOOGLE_PLACES_API_KEY;
      if (!key) return;
      const base = 'https://maps.googleapis.com/maps/api/place/nearbysearch/json';
      // bars
      const u1 = new URL(base);
      u1.searchParams.set('location', `${lat},${lng}`);
      u1.searchParams.set('radius', String(Math.min(radius, 50000)));
      u1.searchParams.set('type', 'bar');
      u1.searchParams.set('key', key);
      const r1 = await fetch(u1);
      if (r1.ok) {
        const j1 = await r1.json();
        (j1.results || []).forEach(r => add({
          id: `g_${r.place_id}`,
          source: 'google',
          name: r.name,
          venueName: r.name,
          address: r.vicinity,
          lat: r.geometry?.location?.lat,
          lng: r.geometry?.location?.lng,
          distance_mi: r.geometry?.location?.lat && r.geometry?.location?.lng
            ? haversineMiles(Number(lat), Number(lng), r.geometry.location.lat, r.geometry.location.lng) : null,
          tags: [],
          url: r.place_id ? `https://www.google.com/maps/place/?q=place_id:${r.place_id}` : undefined
        }));
      }
      // restaurants
      const u2 = new URL(base);
      u2.searchParams.set('location', `${lat},${lng}`);
      u2.searchParams.set('radius', String(Math.min(radius, 50000)));
      u2.searchParams.set('type', 'restaurant');
      u2.searchParams.set('key', key);
      const r2 = await fetch(u2);
      if (r2.ok) {
        const j2 = await r2.json();
        (j2.results || []).forEach(r => add({
          id: `g_${r.place_id}`,
          source: 'google',
          name: r.name,
          venueName: r.name,
          address: r.vicinity,
          lat: r.geometry?.location?.lat,
          lng: r.geometry?.location?.lng,
          distance_mi: r.geometry?.location?.lat && r.geometry?.location?.lng
            ? haversineMiles(Number(lat), Number(lng), r.geometry.location.lat, r.geometry.location.lng) : null,
          tags: [],
          url: r.place_id ? `https://www.google.com/maps/place/?q=place_id:${r.place_id}` : undefined
        }));
      }
    };

    const tryYelp = async () => {
      const key = process.env.YELP_API_KEY;
      if (!key) return;
      const u = new URL('https://api.yelp.com/v3/businesses/search');
      u.searchParams.set('latitude', lat);
      u.searchParams.set('longitude', lng);
      u.searchParams.set('radius', String(Math.min(radius, 40000))); // max 40km
      u.searchParams.set('categories', 'bars,restaurants');
      u.searchParams.set('limit', '50');
      const resp = await fetch(u, { headers: { 'Authorization': `Bearer ${key}` } });
      if (!resp.ok) return;
      const data = await resp.json();
      (data.businesses || []).forEach(b => add({
        id: `y_${b.id}`,
        source: 'yelp',
        name: b.name,
        venueName: b.name,
        address: [b.location?.address1, b.location?.city].filter(Boolean).join(', '),
        lat: b.coordinates?.latitude,
        lng: b.coordinates?.longitude,
        distance_mi: b.distance != null ? (Number(b.distance) / 1609.344) : null,
        tags: [],
        url: b.url
      }));
    };

    await Promise.all([tryFoursquare(), tryGoogle(), tryYelp()]);
    const items = uniqueByKey(out, it => `${(it.name||'').toLowerCase()}|${it.lat?it.lat.toFixed(3):''}|${it.lng?it.lng.toFixed(3):''}`)
      .slice(0, MAX_PLACES);
    res.json({ items });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Events (Eventbrite + optional Meetup)
app.get('/api/events', async (req, res) => {
  try {
    const { lat, lng } = req.query;
    const radiusMi = Number(req.query.radiusMi || metersToMiles(DEFAULT_RADIUS)).toFixed(1);
    if (!lat || !lng) return res.status(400).json({ error: 'lat,lng required' });

    const EB = process.env.EVENTBRITE_API_TOKEN;
    const MU = process.env.MEETUP_TOKEN;
    const queries = ['trivia', '"trivia night"', '"happy hour"', '"theme night"'];

    let results = [];

    if (EB) {
      for (const q of queries) {
        const url = new URL('https://www.eventbriteapi.com/v3/events/search/');
        url.searchParams.set('q', q);
        url.searchParams.set('location.latitude', lat);
        url.searchParams.set('location.longitude', lng);
        url.searchParams.set('location.within', `${radiusMi}mi`);
        url.searchParams.set('expand', 'venue');
        url.searchParams.set('sort_by', 'date');
        url.searchParams.set('page', '1');
        const resp = await fetch(url, { headers: { 'Authorization': `Bearer ${EB}` } });
        if (resp.ok) {
          const data = await resp.json();
          const items = (data.events || []).map(ev => {
            const v = ev.venue || {};
            const evLat = Number(v.latitude || 0);
            const evLng = Number(v.longitude || 0);
            return {
              id: `eb_${ev.id}`,
              source: 'eventbrite',
              name: ev.name?.text,
              venueName: v.name || ev.organizer_id || 'Venue',
              address: [v.address?.address_1, v.address?.city].filter(Boolean).join(', '),
              lat: evLat,
              lng: evLng,
              distance_mi: evLat && evLng ? haversineMiles(Number(lat), Number(lng), evLat, evLng) : null,
              start: ev.start?.local,
              end: ev.end?.local,
              tags: tagEvent(ev.name?.text, ev.description?.text),
              url: ev.url
            };
          });
          results.push(...items);
        }
      }
    }

    if (MU) {
      for (const q of queries) {
        const url = new URL('https://api.meetup.com/find/upcoming_events');
        url.searchParams.set('text', q);
        url.searchParams.set('lat', lat);
        url.searchParams.set('lon', lng);
        url.searchParams.set('radius', radiusMi);
        url.searchParams.set('page', '50');
        const resp = await fetch(url, { headers: { 'Authorization': `Bearer ${MU}` } });
        if (resp.ok) {
          const data = await resp.json();
          const items = (data.events || []).map(ev => ({
            id: `mu_${ev.id}`,
            source: 'meetup',
            name: ev.name,
            venueName: ev.venue?.name || ev.group?.name || 'Venue',
            address: [ev.venue?.address_1, ev.venue?.city].filter(Boolean).join(', '),
            lat: ev.venue?.lat,
            lng: ev.venue?.lon,
            distance_mi: ev.venue?.lat && ev.venue?.lon
              ? haversineMiles(Number(lat), Number(lng), ev.venue.lat, ev.venue.lon) : null,
            start: ev.local_date ? `${ev.local_date} ${ev.local_time || ''}`.trim() : null,
            tags: tagEvent(ev.name, ev.description || ''),
            url: ev.link
          }));
          results.push(...items);
        }
      }
    }

    // de-dupe by id
    const seen = new Set();
    results = results.filter(r => (seen.has(r.id) ? false : (seen.add(r.id), true))).slice(0, MAX_EVENTS);
    res.json({ items: results });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Optional: naive AI/regex extraction from a venue page (NOT used by default)
app.get('/api/aiExtract', async (req, res) => {
  try {
    const { url } = req.query;
    if (!url) return res.status(400).json({ error: 'url required' });
    const htmlResp = await fetch(url, { headers: { 'User-Agent': 'local-events-finder/0.2' } });
    const html = await htmlResp.text();
    const out = { happy_hours: [], trivia_nights: [], themed_nights: [] };
    const hhRegex = /(happy\s*hour)[^\n]{0,120}?((mon|tue|wed|thu|fri|sat|sun)[^\n]{0,40}?\d{1,2}\s*[:.]?\d{0,2}\s*(am|pm)?\s*[-–—]\s*\d{1,2}\s*[:.]?\d{0,2}\s*(am|pm)?)/ig;
    let m;
    while ((m = hhRegex.exec(html)) !== null) out.happy_hours.push({ raw: m[0] });
    res.json(out);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Serve built client if present
app.use(express.static(path.join(__dirname, '..', 'client', 'dist')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'client', 'dist', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`API server running on http://localhost:${PORT}`);
});
