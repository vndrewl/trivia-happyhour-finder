import React, { useMemo, useState } from 'react'

const API = (path) => {
  const base = import.meta.env.MODE === 'development' ? 'http://localhost:3001' : '';
  return `${base}${path}`;
};

function useSearch() {
  const [coords, setCoords] = useState(null);
  const [address, setAddress] = useState('');
  const [radiusMi, setRadiusMi] = useState(3);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [places, setPlaces] = useState([]);
  const [events, setEvents] = useState([]);
  const [filters, setFilters] = useState({ trivia: true, happy_hour: true, themed: true });

  const canSearch = useMemo(() => !!coords || !!address.trim(), [coords, address]);
  const toggle = (key) => setFilters(f => ({ ...f, [key]: !f[key] }));

  const geolocate = () => {
    if (!navigator.geolocation) { setError('Geolocation not supported'); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => { setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude }); setError(''); },
      (err) => setError(err.message || 'Geolocation failed'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const resolveAddress = async () => {
    const res = await fetch(API(`/api/geocode?q=${encodeURIComponent(address)}`));
    if (!res.ok) throw new Error('Could not geocode address');
    return await res.json();
  };

  const run = async () => {
    try {
      setLoading(true); setError('');
      let latLng = coords || await resolveAddress();
      const { lat, lng } = latLng;
      const [evRes, plRes] = await Promise.all([
        fetch(API(`/api/events?lat=${lat}&lng=${lng}&radiusMi=${radiusMi.toFixed(1)}`)),
        fetch(API(`/api/places?lat=${lat}&lng=${lng}&radius=${(radiusMi*1609.344).toFixed(0)}`)),
      ]);
      let evJson = { items: [] }, plJson = { items: [] };
      try { evJson = await evRes.json(); } catch {}
      try { plJson = await plRes.json(); } catch {}
      setEvents(Array.isArray(evJson.items) ? evJson.items : []);
      setPlaces(Array.isArray(plJson.items) ? plJson.items : []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  return { coords, setCoords, address, setAddress, radiusMi, setRadiusMi,
           loading, error, places, events, filters, toggle, geolocate, run, canSearch };
}

function Section({ title, items }) {
  if (!items.length) return null;
  return (
    <div>
      <div className="section-title">{title}</div>
      <div className="results">
        {items.map(item => (
          <div key={item.id} className="result-card">
            <div className="row-cols">
              <div>
                <div style={{fontWeight:700}}>{item.name || item.venueName}</div>
                {item.venueName && item.venueName !== item.name && (
                  <div className="muted">{item.venueName}</div>
                )}
              </div>
              <div className="muted">{item.distance_mi ? `${item.distance_mi.toFixed(1)} mi` : ''}</div>
            </div>
            {item.address && <div className="muted">{item.address}</div>}
            {(item.start) && <div className="muted">Starts: {new Date(item.start).toLocaleString()}</div>}
            <div className="muted">Source: {item.source}</div>
            {item.url && <a href={item.url} target="_blank" rel="noreferrer">Details ↗</a>}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  const s = useSearch();
  const filteredEvents = useMemo(() => {
    return s.events.filter(ev => {
      const t = new Set(ev.tags || []);
      if (s.filters.trivia && t.has('trivia')) return true;
      if (s.filters.happy_hour && t.has('happy_hour')) return true;
      if (s.filters.themed && t.has('themed')) return true;
      return false;
    });
  }, [s.events, s.filters]);

  const trivia = filteredEvents.filter(e => (e.tags||[]).includes('trivia'));
  const happy = filteredEvents.filter(e => (e.tags||[]).includes('happy_hour'));
  const themed = filteredEvents.filter(e => (e.tags||[]).includes('themed'));

  return (
    <div className="container">
      <div className="title">Find Trivia, Happy Hours & Themed Nights</div>
      <div className="subtitle">Enter a location or use your current position. Add API keys in <code>server/.env</code> to unlock providers.</div>

      <div className="card" style={{marginTop: 16}}>
        <div className="grid">
          <div className="grid">
            <label>Location</label>
            <input className="input" placeholder="e.g., South Beach Miami, FL" value={s.address} onChange={e => s.setAddress(e.target.value)} />
            <div className="row">
              <button className="btn secondary" onClick={s.geolocate}>Use my location</button>
              <div style={{display:'flex', alignItems:'center', gap:8}}>
                <label>Radius</label>
                <select value={s.radiusMi} onChange={e => s.setRadiusMi(Number(e.target.value))}>
                  {[1,2,3,5,7,10,15].map(mi => <option key={mi} value={mi}>{mi} mi</option>)}
                </select>
                <button className="btn" onClick={s.run} disabled={!s.canSearch || s.loading}>
                  {s.loading ? 'Searching…' : 'Search'}
                </button>
              </div>
            </div>
          </div>

          <div className="filters">
            <label className="chip"><input type="checkbox" checked={s.filters.trivia} onChange={() => s.toggle('trivia')} />Trivia</label>
            <label className="chip"><input type="checkbox" checked={s.filters.happy_hour} onChange={() => s.toggle('happy_hour')} />Happy Hour</label>
            <label className="chip"><input type="checkbox" checked={s.filters.themed} onChange={() => s.toggle('themed')} />Themed</label>
          </div>
        </div>
      </div>

      {s.error && <div style={{marginTop: 12, color:'#ff8686'}}>Error: {s.error}</div>}

      <div className="grid" style={{marginTop: 18}}>
        <Section title="Trivia" items={trivia} />
        <Section title="Happy Hours" items={happy} />
        <Section title="Themed Nights" items={themed} />
      </div>

      <div className="section-title" style={{marginTop: 22}}>Nearby Bars & Restaurants</div>
      <div className="results">
        {s.places.map(p => (
          <div key={p.id} className="result-card">
            <div className="row-cols">
              <div style={{fontWeight:700}}>{p.name}</div>
              <div className="muted">{p.distance_mi ? `${p.distance_mi.toFixed(1)} mi` : ''}</div>
            </div>
            {p.address && <div className="muted">{p.address}</div>}
            {p.url && <a href={p.url} target="_blank" rel="noreferrer">Website ↗</a>}
            <div className="muted">Source: {p.source}</div>
          </div>
        ))}
      </div>

      <div className="footer">
        Providers used (if keys set): Foursquare, Google Places, Yelp • Events: Eventbrite (Meetup optional).
      </div>
    </div>
  );
}
