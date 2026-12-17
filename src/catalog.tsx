import { usePreferences } from './preferences';
import { ArrowLeft, ArrowRight, Clock3, MapPin, Search, Store } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { GuestAccount } from './account';
import { guestBookingsApi } from './booking-api';
import { readRecommendations, readVenues, recordImpression, trackVenueActivity, trackVenueClick, type PublishedSlot, type PublishedVenue, type Recommendations } from './catalog-api';
import { isValidPhone } from './demo-session';

function PublishedDetails({ venue, impressionId, track }: { venue: PublishedVenue; impressionId?: string; track: boolean }) {
  const { t, language, formatDate, countLabel } = usePreferences();
  const money = new Intl.NumberFormat(language === 'ky' ? 'ru' : language, { maximumFractionDigits: 0 });
  const slots = [...venue.slots].sort((left, right) => `${left.date} ${left.time}`.localeCompare(`${right.date} ${right.time}`));
  const dates = [...new Set(slots.map((slot) => slot.date))];
  const [selected, setSelected] = useState('');
  const date = dates.includes(selected) ? selected : dates[0];
  const categories = [...new Set(venue.menu.map((item) => item.category))];
  const menuItem = useRef<HTMLLIElement>(null);
  const firstItem = venue.menu[0]?.id;
  useEffect(() => {
    const item = menuItem.current;
    if (!track || !item || !('IntersectionObserver' in window)) return;
    let recorded = false;
    const observer = new IntersectionObserver(([entry]) => {
      if (!recorded && entry?.intersectionRatio >= 0.5 && document.visibilityState === 'visible') {
        recorded = true;
        trackVenueActivity(venue.id, { kind: 'menu_view' });
        observer.disconnect();
      }
    }, { threshold: 0.5 });
    const checkVisibleMenu = () => {
      if (!recorded && document.visibilityState === 'visible') {
        observer.unobserve(item);
        observer.observe(item);
      }
    };
    observer.observe(item);
    document.addEventListener('visibilitychange', checkVisibleMenu);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', checkVisibleMenu);
    };
  }, [track, venue.id, firstItem]);

  return <section className="inner live-venue">
    <a className="back" href="#/explore"><ArrowLeft size={18} aria-hidden="true" />{t('Explore cafés')}</a>
    <h1>{venue.name}</h1>
    <p className="live-fact"><MapPin size={16} aria-hidden="true" />{venue.address}</p>
    <p className="live-fact"><Clock3 size={16} aria-hidden="true" />{venue.hours}</p>
    <p>{venue.description}</p>
    <div className="live-details">
      <section aria-labelledby="live-offers">
        <h2 id="live-offers">{t('Early booking offers')}</h2>
        {date ? <>
          <label className="field">{t('Visit date')}<select value={date} onChange={(event) => setSelected(event.target.value)}>
            {dates.map((value) => <option key={value} value={value}>{formatDate(value, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</option>)}
          </select></label>
          <ul className="live-list">{slots.filter((slot) => slot.date === date).map((slot) => <li key={slot.id}>
            <strong>{slot.time} · {t('{discount}% off', { discount: slot.discount })}</strong>
            <span>{countLabel(slot.remaining, 'tablesAvailable')} · {t('{min}–{max} guests · {minutes} min', { min: slot.minGuests, max: slot.maxGuests, minutes: slot.duration })}</span>
            <span>{slot.terms}</span>
            <span>{t('Offer closes {hours} hours before the visit.', { hours: slot.deadlineHours })}</span>
            {slot.remaining > 0 ? <a className="button primary" href={`#/book/${venue.id}/${encodeURIComponent(slot.id)}${impressionId ? `/${impressionId}` : ''}`} onClick={track ? () => trackVenueActivity(venue.id, { kind: 'time_select', slotId: slot.id }) : undefined}>{t('Book a table')}</a> : <span>{t('Fully booked')}</span>}
          </li>)}</ul>
        </> : <p>{t('No open offers right now.')}</p>}
      </section>
      <section aria-labelledby="live-menu">
        <h2 id="live-menu">{t('Menu')}</h2>
        {categories.length ? categories.map((category) => <section key={category}>
          <h3>{category}</h3>
          <ul className="live-list">{venue.menu.filter((item) => item.category === category).map((item) => <li key={item.id} ref={item.id === firstItem ? menuItem : undefined}><strong>{item.name}</strong><span>{money.format(item.price)}{' ' + t('som')}</span></li>)}</ul>
        </section>) : <p>{t('The menu is coming soon.')}</p>}
      </section>
    </div>
  </section>;
}

function LiveBookingForm({ venue, slot, account, impressionId }: { venue: PublishedVenue; slot: PublishedSlot; account: GuestAccount; impressionId?: string }) {
  const { t, formatDate } = usePreferences();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const attempt = useRef<{ fingerprint: string; id: string }>(undefined);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get('name')).trim();
    const phone = String(fields.get('phone')).trim();
    if (!name || !isValidPhone(phone)) {
      setError('Enter your name and a phone number with 7 to 15 digits.');
      return;
    }
    const guests = Number(fields.get('guests'));
    const { date, time, duration, discount, terms } = slot;
    const data = { venueId: venue.id, slotId: slot.id, name, phone, guests, impressionId, offer: { date, time, duration, discount, terms } };
    const fingerprint = JSON.stringify(data);
    if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, id: crypto.randomUUID() };
    const route = location.hash;
    setPending(true);
    setError('');
    try {
      const booking = await guestBookingsApi.create({ ...data, requestId: attempt.current.id });
      if (location.hash === route) location.hash = `/confirmed/${booking.id}`;
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setPending(false);
    }
  }

  return <section className="account-panel">
    <a className="back" href={`#/cafe/${venue.id}${impressionId ? `/${impressionId}` : ''}`}><ArrowLeft size={18} aria-hidden="true" />{t('Back to {name}', { name: venue.name })}</a>
    <h1>{t('Book a table')}</h1>
    <p>{venue.name} · {formatDate(slot.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} · {slot.time} · {t('{discount}% off', { discount: slot.discount })}</p>
    <p className="terms">{slot.terms}{' ' + t('Pay at the venue.')}</p>
    {slot.remaining > 0 ? <form className="account-form" onSubmit={submit}>
      <fieldset disabled={pending}>
        <label className="field">{t('Your name')}<input name="name" autoComplete="name" defaultValue={[account.name, account.lastName].filter(Boolean).join(' ')} maxLength={100} required /></label>
        <label className="field">{t('Phone number')}<input name="phone" type="tel" autoComplete="tel" defaultValue={account.phone} maxLength={30} required /></label>
        <label className="field">{t('Guests')}<input name="guests" type="number" min={slot.minGuests} max={slot.maxGuests} defaultValue={slot.minGuests} required /></label>
      </fieldset>
      {error && <p className="error" role="alert">{t(error)}</p>}
      <button type="submit" className="button primary" disabled={pending}>{pending ? t('Confirming…') : t('Confirm booking')}</button>
    </form> : <p>{t('This slot is fully booked.')}</p>}
  </section>;
}

export function PublishedCatalog({ page, venueId, slotPath, account, impressionId }: { page: string; venueId?: string; slotPath?: string; account?: GuestAccount; impressionId?: string }) {
  const { t } = usePreferences();
  const [query, setQuery] = useState('');
  const [catalog, setCatalog] = useState<{ venues: PublishedVenue[]; tracksActivity: boolean }>();
  const venues = catalog?.venues;
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const guestId = account && 'id' in account ? account.id : '';
  const [recommendations, setRecommendations] = useState<Recommendations & { guestId: string }>();
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const request = new AbortController();
    readVenues(request.signal).then(setCatalog).catch(() => { if (!request.signal.aborted) setFailed(true); });
    return () => request.abort();
  }, [attempt]);
  useEffect(() => {
    if (page) return;
    const request = new AbortController();
    readRecommendations(request.signal, Boolean(guestId)).then((result) => {
      if (!request.signal.aborted) setRecommendations({ guestId, ...result });
    }).catch(() => {});
    return () => request.abort();
  }, [page, attempt, guestId]);
  useEffect(() => {
    if (page || !guestId || recommendations?.guestId !== guestId || !grid.current || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const id = (entry.target as HTMLElement).dataset.impressionId;
        if (id && entry.isIntersecting && entry.intersectionRatio >= 0.5 && document.visibilityState === 'visible') {
          observer.unobserve(entry.target);
          void recordImpression(id).catch(() => {});
        }
      }
    }, { threshold: 0.5 });
    grid.current.querySelectorAll('[data-impression-id]').forEach((card) => observer.observe(card));
    return () => observer.disconnect();
  }, [page, guestId, recommendations, venues]);
  const openedVenue = page === 'cafe' && guestId ? venues?.find((venue) => venue.id === venueId)?.id : undefined;
  useEffect(() => {
    if (openedVenue) trackVenueClick(openedVenue);
  }, [guestId, openedVenue]);

  if (failed) return <section className="catalog">
    <p role="alert">{t('Unable to load venues.')}</p>
    <button type="button" className="button secondary" onClick={() => { setFailed(false); setAttempt((value) => value + 1); }}>{t('Try again')}</button>
  </section>;
  if (!venues) return <p className="catalog" role="status">{t('Loading venues…')}</p>;

  if (page === 'cafe' || page === 'book') {
    const venue = venues.find((item) => item.id === venueId);
    if (!venue) return <section className="inner"><h1>{t('Venue not found')}</h1><a className="back" href="#/explore">{t('Explore cafés')}</a></section>;
    if (page === 'cafe') return <PublishedDetails venue={venue} impressionId={impressionId} track={Boolean(guestId && catalog?.tracksActivity)} />;
    const slot = venue.slots.find((item) => encodeURIComponent(item.id) === slotPath);
    return slot && account ? <LiveBookingForm venue={venue} slot={slot} account={account} impressionId={impressionId} /> : <section className="inner"><h1>{t('Slot unavailable')}</h1><a className="back" href={`#/cafe/${venue.id}`}>{t('Back to {name}', { name: venue.name })}</a></section>;
  }
  const ranked = recommendations?.guestId === guestId ? recommendations : undefined;
  const recommendedDiscounts = new Map(ranked?.items.map((item) => [item.venue_id, item.discount]));
  const recommended = ranked?.items.flatMap(({ venue_id }) => {
    const venue = venues.find((item) => item.id === venue_id);
    return venue && venue.slots.some((slot) => slot.remaining > 0) ? [venue] : [];
  }) ?? [];
  const matching = page ? venues.filter((venue) =>
    [venue.name, venue.address, ...venue.menu.map((item) => `${item.name} ${item.category}`)]
      .some((value) => value.toLowerCase().includes(query.trim().toLowerCase()))) : recommended.length ? recommended : venues.slice(0, 6);
  const heading = recommended.length
    ? ranked?.cold_start ? 'Featured offers' : 'Recommended for you'
    : 'Cafés and restaurants';

  return <section className="catalog" aria-labelledby="live-catalog">
    <div className="catalog-heading">
      {page ? <><h1 id="live-catalog">{t('Explore cafés')}</h1><label className="search"><Search size={19} aria-hidden="true" /><input type="search" aria-label={t('Search cafés')} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('Search cafés…')} /></label></>
        : <><h2 id="live-catalog">{t(heading)}</h2><a className="catalog-link" href="#/explore">{t('See all cafés') + ' '}<ArrowRight size={17} aria-hidden="true" /></a></>}
    </div>
    {matching.length ? <div className="card-grid" ref={grid}>{matching.map((venue) => {
      const discount = recommendedDiscounts.get(venue.id) ?? Math.max(0, ...venue.slots.filter((slot) => slot.remaining > 0).map((slot) => slot.discount));
      const shownId = ranked?.items.find((item) => item.venue_id === venue.id)?.impression_id;
      return <article className="venue-card" key={venue.id} data-impression-id={shownId}><a className="card-link" href={`#/cafe/${venue.id}${shownId ? `/${shownId}` : ''}`} onClick={shownId ? () => { void recordImpression(shownId).catch(() => {}); } : undefined} aria-label={t('View {name}', { name: venue.name })}>
        <div className="card-image"><div className="live-venue-cover" aria-hidden="true"><Store size={44} /></div>{discount > 0 && <span className="discount-pill">{t('Up to {discount}% off', { discount })}</span>}</div>
        <div className="card-body"><div><p className="venue-meta">{venue.address}</p><h3>{venue.name}</h3></div><span className="card-arrow"><ArrowRight size={20} aria-hidden="true" /></span></div>
      </a></article>;
    })}</div> : <p className="empty" role="status">{query.trim() ? t('No cafés found. Try a different search.') : t('There are no venues in the catalogue yet.')}</p>}
  </section>;
}
