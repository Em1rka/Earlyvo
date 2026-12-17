import { LanguagePicker, PreferencesProvider, usePreferences } from './preferences';
import { ArrowLeft, ArrowRight, CalendarDays, Check, CircleUserRound, Clock3, Coffee, Croissant, House, MapPin, Search, Users, Utensils } from 'lucide-react';
import { StrictMode, useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import logo from '../design/лого и слоган.png';
import promotion from '../design/Flower Shop-Campaign/Early booking promotion.png';
import cafeDetails from '../design/Flower Shop-Campaign/03- Cafe Details.png';
import cafeCatalog from '../design/Flower Shop-Campaign/02- Cafe Catalog.png';
import homeScreen from '../design/Flower Shop-Campaign/01- Home Screen.png';
import cafePhotos from '../design/cafe-photos.jpg';
import { AccountForm, Profile, type GuestAccount } from './account';
import { PublishedCatalog } from './catalog';
import { guestApi, usesGuestApi, type AuthIdentity } from './auth-api';
import { guestBookingsApi } from './booking-api';
import { BookingCalendar, BookingFacts } from './booking-calendar';
import { bookingDates, bookingStatusLabels, bookingVenue, canCancel, categories, discountTerms, slotsFor, venues, type Booking, type Category, type Venue } from './booking';
import { isValidPhone, readSession, writeSession, type ProfileDetails } from './demo-session';
import './styles.css';

const photos = { juniper: cafeDetails, crumb: cafeCatalog, sierra: homeScreen };
const categoryIcons = { Coffee, Desserts: Croissant, Brunch: Utensils };
const popularVenues = venues.slice(0, 6);
const bookingStorageKey = 'earlyvo-demo-bookings';
const introKey = 'earlyvo-intro-seen';
const accountsKey = usesGuestApi ? 'earlyvo-guest-profiles' : 'earlyvo-demo-accounts';
const signInKey = 'earlyvo-demo-sign-in';
const footerPages = [
  { id: 'privacy', title: 'Privacy policy' },
  { id: 'terms', title: 'Terms of use' },
  { id: 'help', title: 'Help' },
];

function VenuePhoto({ venue }: { venue: Venue }) {
  if (typeof venue.image === 'number') {
    const position = `${(venue.image % 3) * 50}% ${venue.image < 3 ? 0 : 100}%`;
    return <div className="venue-photo" aria-hidden="true"><div className={venue.image >= 4 ? 'venue-tile tabletop' : 'venue-tile'} style={{ backgroundImage: `url(${cafePhotos})`, backgroundPosition: position }} /></div>;
  }
  return <div className={`venue-photo ${venue.image}`} aria-hidden="true"><img src={photos[venue.image]} alt="" /></div>;
}

function VenueCard({ venue }: { venue: Venue }) {
  const { t } = usePreferences();
  return (
    <article className="venue-card">
      <a className="card-link" href={`#/cafe/${venue.id}`} aria-label={t('View {name}', { name: venue.name })}>
        <div className="card-image"><VenuePhoto venue={venue} /><span className="discount-pill">{t('Up to {discount}% off', { discount: venue.discount })}</span></div>
        <div className="card-body">
          <div><p className="venue-meta">{t(venue.category)} · {t(venue.area)}</p><h3>{venue.name}</h3></div>
          <span className="card-arrow"><ArrowRight size={20} /></span>
        </div>
      </a>
    </article>
  );
}

function VenueGrid({ items }: { items: readonly Venue[] }) {
  return <div className="card-grid">{items.map((venue) => <VenueCard key={venue.id} venue={venue} />)}</div>;
}

function Home({ live = false, account }: { live?: boolean; account?: GuestAccount }) {
  const { t } = usePreferences();
  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <h1>{t('Book early,')}<br /><em>{t('pay less.')}</em></h1>
          <p>{t('Book a table in advance and save at cafés and restaurants around Bishkek.')}</p>
          <a className="button primary" href="#/explore">{t('Explore cafés') + ' '}<ArrowRight size={18} aria-hidden="true" /></a>
        </div>
        <div className="hero-art" aria-hidden="true"><img src={promotion} width={358} height={156} alt="" /></div>
      </section>
      {live ? <PublishedCatalog page="" account={account} /> : <section className="catalog" aria-labelledby="catalog-title">
        <div className="catalog-heading">
          <h2 id="catalog-title">{t('Popular cafés')}</h2>
          <a className="catalog-link" href="#/explore">{t('See all cafés') + ' '}<ArrowRight size={17} aria-hidden="true" /></a>
        </div>
        <VenueGrid items={popularVenues} />
      </section>}
    </>
  );
}

function SearchCatalog() {
  const { t } = usePreferences();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category>();
  const terms = query.trim().toLowerCase();
  const visible = venues.filter((venue) => (!category || venue.category === category) && `${venue.name} ${venue.category} ${venue.area} ${t(venue.category)} ${t(venue.area)}`.toLowerCase().includes(terms));

  return (
    <section className="catalog" aria-labelledby="catalog-title">
      <div className="catalog-heading">
        <h1 id="catalog-title">{t('Explore cafés')}</h1>
        <label className="search"><Search size={19} aria-hidden="true" /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('Search cafés…')} aria-label={t('Search cafés')} /></label>
      </div>
      <div className="filters" role="group" aria-label={t('Café categories')}>
        <button className="filter" aria-pressed={!category} onClick={() => setCategory(undefined)}>{t('All cafés')}</button>
        {categories.map((item) => {
          const Icon = categoryIcons[item];
          return <button key={item} className="filter" aria-pressed={category === item} onClick={() => setCategory(category === item ? undefined : item)}><Icon size={18} aria-hidden="true" />{t(item)}</button>;
        })}
      </div>
      {visible.length ? <VenueGrid items={visible} /> : <p role="status" className="empty">{t('No cafés found. Try a different search or category.')}</p>}
    </section>
  );
}

function VenueDetails({ venue, bookings }: { venue: Venue; bookings: Booking[] }) {
  const { t, formatDate, countLabel } = usePreferences();
  const dates = bookingDates();
  const [date, setDate] = useState(dates[0]);
  const [time, setTime] = useState('');
  const slots = slotsFor(venue, date, bookings);
  const selected = slots.find((slot) => slot.time === time && slot.remaining) ?? slots.find((slot) => slot.remaining);

  return (
    <section className="inner">
      <a className="back" href="#/explore"><ArrowLeft size={18} />{' ' + t('Explore cafés')}</a>
      <div className="venue-layout">
        <div className="details-image"><VenuePhoto venue={venue} /></div>
        <div className="venue-copy">
          <p className="venue-meta">{t(venue.category)} · {t(venue.area)}</p>
          <h1>{venue.name}</h1>
          <p>{t(venue.description)}</p>
          <ul className="facts"><li><MapPin size={18} />{t(venue.address)}{t(', Bishkek')}</li><li><Clock3 size={18} />{venue.hours}</li></ul>
          <h2>{t('Early booking offers')}</h2>
          <label className="field offer-date">{t('Visit date')}<select value={date} onChange={(event) => setDate(event.target.value)}>{dates.map((day) => <option value={day} key={day}>{formatDate(day, { weekday: 'short', day: 'numeric', month: 'long' })}</option>)}</select></label>
          <div className="choices offer-times" role="group" aria-label={t('Available times')}>
            {slots.map((slot) => <button type="button" className="choice" key={slot.time} disabled={!slot.remaining} aria-pressed={selected?.time === slot.time} onClick={() => setTime(slot.time)}><strong>{slot.time}</strong><span>{t('{discount}% off', { discount: slot.discount })}</span><small>{slot.remaining ? countLabel(slot.remaining, 'tablesLeft') : t('Sold out')}</small></button>)}
          </div>
          <p className="terms">{t(discountTerms)}</p>
          {selected ? <a className="button primary book-table" href={`#/book/${venue.id}/${selected.time}/${date}`}>{t('Book a table') + ' '}<ArrowRight size={18} /></a> : <p className="terms" role="status">{t('No tables left for this date. Choose another date.')}</p>}
        </div>
      </div>
      <div className="menu"><h2>{t('Menu highlights')}</h2><ul>{venue.menu.map((item) => <li key={item}>{t(item)}</li>)}</ul></div>
    </section>
  );
}

function BookingForm({ venue, initialTime, initialDate, account, bookings, onBook }: { venue: Venue; initialTime?: string; initialDate?: string; account: GuestAccount; bookings: Booking[]; onBook: (booking: Booking) => string | undefined }) {
  const { t, formatDate, countLabel } = usePreferences();
  const dates = bookingDates();
  const [date, setDate] = useState(initialDate && dates.includes(initialDate) ? initialDate : dates[0]);
  const slots = slotsFor(venue, date, bookings);
  const [time, setTime] = useState(slots.find((slot) => slot.time === initialTime)?.time ?? slots[0].time);
  const [guests, setGuests] = useState(2);
  const [error, setError] = useState('');
  const selected = slots.find((slot) => slot.time === time) ?? slots[0];
  const discount = selected.discount;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (!String(data.get('name')).trim() || !isValidPhone(String(data.get('phone')))) {
      setError('Enter your name and a phone number with 7 to 15 digits.');
      return;
    }
    const id = Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
    const bookingError = onBook({ id, accountEmail: account.email, venueId: venue.id, date, time, guests, discount, status: 'confirmed' });
    if (bookingError) setError(bookingError);
  }

  return (
    <section className="inner">
      <a className="back" href={`#/cafe/${venue.id}`}><ArrowLeft size={18} /> {venue.name}</a>
      <h1>{t('Book a table')}</h1>
      <form className="booking-layout" onSubmit={submit} onChange={() => setError('')}>
        <div className="booking-fields">
          <fieldset>
            <legend>{t('Select a date')}</legend>
            <div className="choices dates">{dates.slice(0, 5).map((day) => <button type="button" className="choice" key={day} aria-pressed={day === date} aria-label={formatDate(day, { weekday: 'long', day: 'numeric', month: 'long' })} onClick={() => { setDate(day); setError(''); }}><span>{formatDate(day, { weekday: 'short' })}</span><strong>{formatDate(day, { day: 'numeric' })}</strong><span>{formatDate(day, { month: 'short' })}</span></button>)}</div>
            <label className="field booking-date-field">{t('Choose another date')}<input type="date" value={date} min={dates[0]} max={dates[dates.length - 1]} onChange={(event) => { if (dates.includes(event.target.value)) setDate(event.target.value); }} required /></label>
          </fieldset>
          <fieldset><legend>{t('Select a time')}</legend><div className="choices">{slots.map((slot) => <button type="button" className="choice" key={slot.time} disabled={!slot.remaining} aria-pressed={slot.time === time} onClick={() => { setTime(slot.time); setError(''); }}><strong>{slot.time}</strong><span>{t('{discount}% off', { discount: slot.discount })}</span>{!slot.remaining && <small>{t('Sold out')}</small>}</button>)}</div></fieldset>
          <label className="field guest-count">{t('Number of guests')}<select value={guests} onChange={(event) => setGuests(Number(event.target.value))}>{[1, 2, 3, 4, 5, 6].map((count) => <option key={count} value={count}>{countLabel(count, 'guest')}</option>)}</select></label>
          <div className="contact-fields">
            <label className="field">{t('Your name')}<input name="name" autoComplete="name" defaultValue={[account.name, account.lastName].filter(Boolean).join(' ')} maxLength={161} required /></label>
            <label className="field">{t('Phone number')}<input name="phone" type="tel" autoComplete="tel" maxLength={30} defaultValue={account.phone} placeholder="+996" required /></label>
          </div>
        </div>
        <aside className="booking-summary" aria-label={t('Booking summary')}>
          <h2>{venue.name}</h2><ul className="facts"><li><MapPin size={18} />{t(venue.address)}{t(', Bishkek')}</li><li><CalendarDays size={18} />{formatDate(date, { weekday: 'short', day: 'numeric', month: 'long' })} · {time}</li><li><Users size={18} />{countLabel(guests, 'guest')}</li></ul>
          <div className="your-discount"><span>{t('Your discount')}</span><strong>{t('{discount}% off', { discount })}</strong></div>
          <p className="terms">{t(discountTerms)}</p>
          <p className="terms">{t('Demo booking. Your contact details stay on this form.')}</p>
          {!selected.remaining && <p className="error" role="status">{t('No tables left at this time. Choose another slot.')}</p>}
          {error && <p className="error" role="alert">{t(error)}</p>}
          <button className="button primary" type="submit" disabled={!selected.remaining}>{t('Confirm booking') + ' '}<ArrowRight size={18} /></button>
        </aside>
      </form>
    </section>
  );
}

function Confirmation({ booking }: { booking: Booking }) {
  const { t } = usePreferences();
  const venue = bookingVenue(booking);
  return (
    <section className="confirmation">
      <span className="confirmation-icon"><Check size={36} /></span>
      <h1>{booking.status === 'confirmed' ? t('Booking confirmed!') : t('Booking · {status}', { status: t(bookingStatusLabels[booking.status]) })}</h1>
      <p>{venue?.name} · {venue?.address && (booking.venueName ? venue.address : t(venue.address))}{t(', Bishkek')}</p>
      <p className="venue-meta">{t('Booking reference') + ' '}{booking.id}</p>
      <BookingFacts booking={booking} />
      {booking.status === 'confirmed' && <p className="terms">{booking.terms ? `${booking.terms} ${t('Pay at the venue.')}` : t(discountTerms)}</p>}
      <a className="button primary" href={`#/bookings/${booking.id}`}>{t('View my bookings') + ' '}<ArrowRight size={18} /></a>
    </section>
  );
}

function SiteFooter({ signedIn }: { signedIn: boolean }) {
  const { t } = usePreferences();
  return (
    <footer className="footer">
      <div className="shell footer-grid">
        <div className="footer-brand">
          <a className="wordmark" href="#/" aria-label={t('Earlyvo home')}><img src={logo} alt="Earlyvo" /></a>
          <p>{t('Book early, pay less.')}</p>
          <span><MapPin size={16} />{t('Bishkek, Kyrgyzstan')}</span>
        </div>
        <nav aria-label={t('Explore Earlyvo')}>
          <h2>{t('Explore')}</h2>
          <a href="#/">{t('Home')}</a>
          <a href="#/explore">{t('Search cafés')}</a>
          {signedIn && <a href="#/bookings">{t('My bookings')}</a>}
          <a href="#/profile">{t('Profile')}</a>
        </nav>
        <nav aria-label={t('Earlyvo information')}>
          <h2>{t('Information')}</h2>
          {footerPages.map(({ id, title }) => <a key={id} href={`#/${id}`}>{t(title)}</a>)}
          <a href="https://partner.earlyvo.org/">{t('Partner portal')}</a>
        </nav>
      </div>
      <div className="shell footer-bottom">© {new Date().getFullYear()} Earlyvo</div>
    </footer>
  );
}

function App() {
  const { t } = usePreferences();
  const [route, setRoute] = useState(location.hash);
  const [intro, setIntro] = useState(() => !readSession(introKey, false));
  const [bookings, setBookings] = useState(() => usesGuestApi ? [] : readSession<Booking[]>(bookingStorageKey, []));
  const [accounts, setAccounts] = useState(() => readSession<GuestAccount[]>(accountsKey, []));
  const [email, setEmail] = useState(() => usesGuestApi ? '' : readSession(signInKey, ''));
  const [guest, setGuest] = useState<AuthIdentity | null>(null);
  const [checking, setChecking] = useState(usesGuestApi);
  const [checkError, setCheckError] = useState('');
  const [checkingAttempt, setCheckingAttempt] = useState(0);
  const [bookingResult, setBookingResult] = useState<{ scope: string; rows?: Booking[]; error?: string }>();
  const [bookingAttempt, setBookingAttempt] = useState(0);
  const [, page, id, time, date] = route.split('/');
  const impression = page === 'cafe' ? time : date;
  const impressionId = impression && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(impression) ? impression : undefined;
  const venue = venues.find((item) => item.id === id);
  const account: GuestAccount | undefined = usesGuestApi
    ? guest ? accounts.find((item) => 'id' in item && item.id === guest.id) ?? guest : undefined
    : accounts.find((item) => item.email === email);
  const needsBookings = Boolean(usesGuestApi && guest && (page === 'bookings' || page === 'confirmed'));
  const bookingScope = guest ? `${guest.id}:${route}:${bookingAttempt}` : '';
  const bookingPage = bookingResult?.scope === bookingScope ? bookingResult : undefined;
  const ownsBooking = (booking: Booking) => Boolean(account && booking.accountEmail === account.email);
  const myBookings = usesGuestApi ? bookingPage?.rows ?? [] : bookings.filter(ownsBooking);
  const booking = myBookings.find((item) => item.id === id);
  const footerPage = footerPages.find((item) => item.id === page);
  const active = page === 'bookings' || page === 'confirmed' ? (account ? 'bookings' : 'profile') : page === 'profile' || page === 'login' || page === 'register' ? 'profile' : page && !footerPage ? 'explore' : page;

  useEffect(() => {
    const navigate = () => {
      setRoute(location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);

  useEffect(() => {
    if (!intro) document.getElementById('main-content')?.focus({ preventScroll: true });
  }, [route, intro, email, guest?.id, checking]);

  useEffect(() => {
    if (!intro) return;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => {
      writeSession(introKey, true);
      setIntro(false);
    }, reducedMotion ? 200 : 1450);
    return () => window.clearTimeout(timer);
  }, [intro]);

  useEffect(() => { if (!usesGuestApi) writeSession(bookingStorageKey, bookings); }, [bookings]);
  useEffect(() => {
    if (!needsBookings) return;
    let active = true;
    guestBookingsApi.list().then((rows) => {
      if (active) setBookingResult({ scope: bookingScope, rows });
    }).catch((error: Error) => {
      if (active) setBookingResult({ scope: bookingScope, error: error.message });
    });
    return () => { active = false; };
  }, [needsBookings, bookingScope]);
  useEffect(() => writeSession(accountsKey, accounts), [accounts]);
  useEffect(() => { if (!usesGuestApi) writeSession(signInKey, email); }, [email]);
  useEffect(() => {
    if (!usesGuestApi) return;
    let active = true;
    guestApi.me().then((identity) => {
      if (!active) return;
      setGuest(identity);
      setChecking(false);
    }).catch((error: Error) => {
      if (!active) return;
      setCheckError(error.message);
      setChecking(false);
    });
    return () => { active = false; };
  }, [checkingAttempt]);

  function signIn(next: GuestAccount) {
    if ('id' in next) {
      setGuest(next);
    } else {
      if (location.hash !== route) return;
      setAccounts((items) => items.some((item) => item.email === next.email) ? items : [...items, next]);
      setBookings((items) => items.map((item) => item.accountEmail ? item : { ...item, accountEmail: next.email }));
      setEmail(next.email);
    }
    if (location.hash === '#/login' || location.hash === '#/register') location.hash = '/profile';
  }

  async function signOut() {
    if (usesGuestApi) await guestApi.logout();
    setGuest(null);
    setBookingResult(undefined);
    setEmail('');
  }

  function book(next: Booking) {
    if (!account || !venue) return 'Sign in to confirm your booking.';
    if (myBookings.some((item) => item.status === 'confirmed' && item.venueId === next.venueId && item.date === next.date && item.time === next.time)) return 'You already booked this time at this café. Choose a different time or cancel the existing booking.';
    if (!bookingDates().includes(next.date) || !slotsFor(venue, next.date, bookings).some((slot) => slot.time === next.time && slot.remaining)) return 'This time is no longer available. Choose another slot.';
    setBookings([{ ...next, accountEmail: next.accountEmail, createdAt: new Date().toISOString() }, ...bookings]);
    location.hash = `/confirmed/${next.id}`;
  }

  function saveProfile(details: ProfileDetails) {
    if (guest) {
      setAccounts((items) => [...items.filter((item) => !('id' in item && item.id === guest.id)), { ...guest, ...details }]);
    } else {
      setAccounts((items) => items.map((item) => item.email === account?.email ? { ...item, ...details } : item));
    }
  }

  async function cancelBooking(id: string) {
    if (usesGuestApi) {
      const saved = await guestBookingsApi.cancel(id);
      setBookingResult((previous) => previous?.scope === bookingScope && previous.rows
        ? { ...previous, rows: previous.rows.map((item) => item.id === id ? saved : item) } : previous);
      return;
    }
    setBookings((items) => items.map((item) => item.id === id && ownsBooking(item) && canCancel(item) ? { ...item, status: 'cancelled' } : item));
  }

  let screen;
  if (!page) screen = <Home live={usesGuestApi} account={account} />;
  else if (usesGuestApi && (page === 'explore' || page === 'cafe')) screen = <PublishedCatalog key={route} page={page} venueId={id} account={account} impressionId={impressionId} />;
  else if (page === 'explore') screen = <SearchCatalog />;
  else if (page === 'cafe' && venue) screen = <VenueDetails key={venue.id} venue={venue} bookings={bookings} />;
  else if ((checking || checkError) && ['profile', 'login', 'register', 'book', 'bookings', 'confirmed'].includes(page)) screen = <section className="account-panel">
    <h1>{t('My account')}</h1>
    {checking ? <p role="status">{t('Checking your session…')}</p> : <>
      <p className="error" role="alert">{t(checkError)}</p>
      <button type="button" className="button primary" onClick={() => { setCheckError(''); setChecking(true); setCheckingAttempt((value) => value + 1); }}>{t('Try again')}</button>
    </>}
  </section>;
  else if (page === 'profile' || ((page === 'login' || page === 'register') && account)) screen = <Profile account={account} onSave={saveProfile} onSignOut={signOut} />;
  else if (page === 'login' || page === 'register') screen = <AccountForm key={route} accounts={accounts} initialMode={page} onSignIn={signIn} />;
  else if (usesGuestApi && page === 'book') screen = account
    ? <PublishedCatalog key={route} page={page} venueId={id} slotPath={time} account={account} impressionId={impressionId} />
    : <AccountForm key={route} accounts={accounts} initialMode="register" context={t('Sign in or create an account to book this table.')} onSignIn={signIn} />;
  else if (!usesGuestApi && page === 'book' && venue) screen = account
    ? <BookingForm key={route} venue={venue} initialTime={time} initialDate={date} account={account} bookings={bookings} onBook={book} />
    : <AccountForm key={route} accounts={accounts} initialMode="register" context={t('Continue to your table at {venue}{time}.', { venue: venue.name, time: time ? t(' at {time}', { time }) : '' })} onSignIn={signIn} />;
  else if (!account && (page === 'bookings' || page === 'confirmed')) screen = <AccountForm key={route} accounts={accounts} initialMode="login" context={t('Sign in to see your bookings.')} onSignIn={signIn} />;
  else if (needsBookings && !bookingPage?.rows) screen = <section className="inner">
    <h1>{t('My bookings')}</h1>
    {bookingPage?.error ? <><p role="alert">{t(bookingPage.error)}</p><button type="button" className="button secondary" onClick={() => setBookingAttempt((value) => value + 1)}>{t('Try again')}</button></> : <p role="status">{t('Loading bookings…')}</p>}
  </section>;
  else if (page === 'confirmed' && booking) screen = <Confirmation booking={booking} />;
  else if (page === 'bookings') screen = <BookingCalendar key={route} bookings={myBookings} initialBooking={booking} onCancel={cancelBooking} />;
  else if (footerPage) screen = <section className="inner information-page"><a className="back" href="#/"><ArrowLeft size={18} />{t('Home')}</a><h1>{t(footerPage.title)}</h1><p className="terms">{t('This page is being prepared for the Earlyvo launch.')}</p></section>;
  else screen = <section className="inner"><h1>{t('Page not found')}</h1><a className="button primary" href="#/explore">{t('Explore cafés') + ' '}<ArrowRight size={18} /></a></section>;

  return (
    <>
      {intro && <div className="splash" aria-hidden="true"><div className="splash-brand"><img src={logo} alt="" /></div><p>{t('Book early, pay less.')}</p></div>}
      <div className="site-frame" inert={intro}>
        <a className="skip-link" href="#main-content" onClick={(event) => {
          event.preventDefault();
          document.getElementById('main-content')?.focus();
        }}>{t('Skip to content')}</a>
        <header className="site-header">
          <div className="shell header-content">
            <a className="wordmark" href="#/" aria-label={t('Earlyvo home')}><img src={logo} alt="Earlyvo" /></a>
            <nav className="nav" aria-label={t('Main navigation')}>
              <a aria-current={!active ? 'page' : undefined} href="#/"><House size={18} />{t('Home')}</a>
              <a aria-current={active === 'explore' ? 'page' : undefined} href="#/explore"><Search size={18} /><span className="desktop-nav-label">{t('Explore')}</span><span className="touch-nav-label">{t('Search')}</span></a>
              {account && <a aria-current={active === 'bookings' ? 'page' : undefined} href="#/bookings"><CalendarDays size={18} /><span className="desktop-nav-label">{t('My bookings')}</span><span className="touch-nav-label">{t('Bookings')}</span></a>}
              <a aria-current={active === 'profile' ? 'page' : undefined} href="#/profile"><CircleUserRound size={18} />{t('Profile')}</a>
            </nav>
            <div className="header-tools"><span className="location"><MapPin size={16} />{t('Bishkek, Kyrgyzstan')}</span><LanguagePicker /></div>
          </div>
        </header>
        <main className="shell" id="main-content" tabIndex={-1}>{screen}</main>
        <SiteFooter signedIn={Boolean(account)} />
      </div>
    </>
  );
}

export function mountGuest() {
  createRoot(document.getElementById('root')!).render(<StrictMode><PreferencesProvider><App /></PreferencesProvider></StrictMode>);
}
