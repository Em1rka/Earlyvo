import { ArrowLeft, ArrowRight, Clock3, MapPin, Search, Store } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatDate } from './booking';
import { readVenues, type PublishedVenue } from './catalog-api';

const money = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });

function PublishedDetails({ venue }: { venue: PublishedVenue }) {
  const slots = [...venue.slots].sort((left, right) => `${left.date} ${left.time}`.localeCompare(`${right.date} ${right.time}`));
  const dates = [...new Set(slots.map((slot) => slot.date))];
  const [selected, setSelected] = useState('');
  const date = dates.includes(selected) ? selected : dates[0];
  const categories = [...new Set(venue.menu.map((item) => item.category))];

  return <section className="inner live-venue">
    <a className="back" href="#/explore"><ArrowLeft size={18} aria-hidden="true" />Explore cafés</a>
    <h1>{venue.name}</h1>
    <p className="live-fact"><MapPin size={16} aria-hidden="true" />{venue.address}</p>
    <p className="live-fact"><Clock3 size={16} aria-hidden="true" />{venue.hours}</p>
    <p>{venue.description}</p>
    <div className="live-details">
      <section aria-labelledby="live-offers">
        <h2 id="live-offers">Early booking offers</h2>
        {date ? <>
          <label className="field">Visit date<select value={date} onChange={(event) => setSelected(event.target.value)}>
            {dates.map((value) => <option key={value} value={value}>{formatDate(value, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</option>)}
          </select></label>
          <ul className="live-list">{slots.filter((slot) => slot.date === date).map((slot) => <li key={slot.id}>
            <strong>{slot.time} · {slot.discount}% off</strong>
            <span>{slot.tables} tables · {slot.minGuests}–{slot.maxGuests} guests · {slot.duration} min</span>
            <span>{slot.terms}</span>
            <span>Offer closes {slot.deadlineHours} hours before the visit.</span>
          </li>)}</ul>
          <p>Online booking is coming soon.</p>
        </> : <p>No open offers right now.</p>}
      </section>
      <section aria-labelledby="live-menu">
        <h2 id="live-menu">Menu</h2>
        {categories.length ? categories.map((category) => <section key={category}>
          <h3>{category}</h3>
          <ul className="live-list">{venue.menu.filter((item) => item.category === category).map((item) => <li key={item.id}><strong>{item.name}</strong><span>{money.format(item.price)} som</span></li>)}</ul>
        </section>) : <p>The menu is coming soon.</p>}
      </section>
    </div>
  </section>;
}

export function PublishedCatalog({ page, venueId }: { page: string; venueId?: string }) {
  const [query, setQuery] = useState('');
  const [venues, setVenues] = useState<PublishedVenue[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    readVenues(request.signal).then(setVenues).catch(() => { if (!request.signal.aborted) setFailed(true); });
    return () => request.abort();
  }, [attempt]);

  if (failed) return <section className="catalog">
    <p role="alert">Unable to load venues.</p>
    <button type="button" className="button secondary" onClick={() => { setFailed(false); setAttempt((value) => value + 1); }}>Try again</button>
  </section>;
  if (!venues) return <p className="catalog" role="status">Loading venues…</p>;

  if (page === 'cafe') {
    const venue = venues.find((item) => item.id === venueId);
    return venue ? <PublishedDetails venue={venue} /> : <section className="inner"><h1>Venue not found</h1><a className="back" href="#/explore">Explore cafés</a></section>;
  }
  const matching = page ? venues.filter((venue) =>
    [venue.name, venue.address, ...venue.menu.map((item) => `${item.name} ${item.category}`)]
      .some((value) => value.toLowerCase().includes(query.trim().toLowerCase()))) : venues.slice(0, 6);

  return <section className="catalog" aria-labelledby="live-catalog">
    <div className="catalog-heading">
      {page ? <><h1 id="live-catalog">Explore cafés</h1><label className="search"><Search size={19} aria-hidden="true" /><input type="search" aria-label="Search cafés" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search cafés…" /></label></>
        : <><h2 id="live-catalog">Cafés and restaurants</h2><a className="catalog-link" href="#/explore">See all cafés <ArrowRight size={17} aria-hidden="true" /></a></>}
    </div>
    {matching.length ? <div className="card-grid">{matching.map((venue) => {
      const discount = Math.max(0, ...venue.slots.map((slot) => slot.discount));
      return <article className="venue-card" key={venue.id}><a className="card-link" href={`#/cafe/${venue.id}`} aria-label={`View ${venue.name}`}>
        <div className="card-image"><div className="live-venue-cover" aria-hidden="true"><Store size={44} /></div>{discount > 0 && <span className="discount-pill">Up to {discount}% off</span>}</div>
        <div className="card-body"><div><p className="venue-meta">{venue.address}</p><h3>{venue.name}</h3></div><span className="card-arrow"><ArrowRight size={20} aria-hidden="true" /></span></div>
      </a></article>;
    })}</div> : <p className="empty" role="status">{query.trim() ? 'No cafés found. Try a different search.' : 'There are no venues in the catalogue yet.'}</p>}
  </section>;
}
