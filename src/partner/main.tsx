import { ArrowLeft, ArrowRight, CalendarDays, Clock3, LayoutGrid, LogOut, Store, Utensils } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import logo from '../../design/лого и слоган.png';
import { readSession, writeSession } from '../demo-session';
import '../styles.css';
import { allowedStatuses, makeDemo, type BookingStatus, type MenuItem, type PartnerDemo, type Slot } from './demo';
import { Bookings, Menu, Overview, Slots, VenueEditor } from './views';
import './partner.css';

const dataKey = 'earlyvo-partner-demo';
const accessKey = 'earlyvo-partner-access';
const navigation = [
  { id: 'overview', label: 'Обзор', icon: LayoutGrid },
  { id: 'bookings', label: 'Брони', icon: CalendarDays },
  { id: 'slots', label: 'Слоты', icon: Clock3 },
  { id: 'venue', label: 'Заведение', icon: Store },
  { id: 'menu', label: 'Меню', icon: Utensils },
];

function App() {
  const [route, setRoute] = useState(location.hash);
  const [signedIn, setSignedIn] = useState(() => readSession(accessKey, false));
  const [data, setData] = useState(() => readSession<PartnerDemo | null>(dataKey, null) ?? makeDemo());
  const [, page, selectedId] = route.split('/');
  const current = navigation.find((item) => item.id === page)?.id ?? 'overview';

  useEffect(() => {
    function navigate() { setRoute(location.hash); }
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  useEffect(() => writeSession(dataKey, data), [data]);
  useEffect(() => writeSession(accessKey, signedIn), [signedIn]);
  useEffect(() => {
    const details = selectedId && current === 'bookings' && matchMedia('(max-width: 900px)').matches;
    const target = document.getElementById(details ? 'partner-booking-detail' : 'partner-content');
    target?.focus({ preventScroll: true });
    if (details) target?.scrollIntoView({ block: 'nearest' });
    else window.scrollTo(0, 0);
  }, [current, selectedId, signedIn]);

  function updateBooking(id: string, status: BookingStatus, reason: string) {
    setData((previous) => ({ ...previous, bookings: previous.bookings.map((booking) => booking.id === id && allowedStatuses(booking).includes(status) && (status !== 'cancelled' || reason.trim()) ? { ...booking, status, cancellationReason: status === 'cancelled' ? reason.trim() : undefined } : booking) }));
  }

  function saveItem(item: MenuItem) {
    setData((previous) => ({ ...previous, menu: previous.menu.some((entry) => entry.id === item.id) ? previous.menu.map((entry) => entry.id === item.id ? item : entry) : [...previous.menu, item] }));
  }

  function saveSlot(slot: Slot) {
    setData((previous) => ({ ...previous, slots: previous.slots.some((entry) => entry.id === slot.id) ? previous.slots.map((entry) => entry.id === slot.id ? slot : entry) : [...previous.slots, slot] }));
  }

  if (!signedIn) return <main id="partner-content" tabIndex={-1} className="partner partner-entry">
    <section className="partner-entry-card">
      <a className="wordmark" href="/" aria-label="На гостевой сайт Earlyvo"><img src={logo} alt="Earlyvo" /></a>
      <h1>Кабинет заведения</h1>
      <p>Управляйте бронями, меню и предложениями раннего бронирования.</p>
      <button type="button" className="button primary" onClick={() => setSignedIn(true)}>Открыть демо <ArrowRight size={19} aria-hidden="true" /></button>
      <a className="partner-link" href="/"><ArrowLeft size={17} aria-hidden="true" /> На гостевой сайт</a>
    </section>
    <div className="partner-entry-photo" aria-hidden="true" />
  </main>;

  return <div className="partner partner-shell">
    <aside className="partner-sidebar">
      <div className="partner-brand"><a className="wordmark" href="#/overview" aria-label="Earlyvo — обзор"><img src={logo} alt="Earlyvo" /></a><span>Кабинет заведения</span></div>
      <div className="partner-venue"><span className="partner-venue-icon"><Store size={19} aria-hidden="true" /></span><div><strong>{data.profile.name}</strong><small>Бишкек</small></div></div>
      <nav aria-label="Разделы кабинета">{navigation.map(({ id, label, icon: Icon }) => <a key={id} href={`#/${id}`} aria-current={current === id ? 'page' : undefined}><Icon size={20} aria-hidden="true" />{label}</a>)}</nav>
      <div className="partner-sidebar-bottom"><a href="/"><ArrowLeft size={18} aria-hidden="true" /> Гостевой сайт</a><button type="button" onClick={() => setSignedIn(false)}><LogOut size={18} aria-hidden="true" /> Выйти</button></div>
    </aside>
    <main id="partner-content" className="partner-content" tabIndex={-1}>
      <div className="partner-context"><span>{data.profile.name}</span><span className="partner-demo-tag">Деморежим</span></div>
      {current === 'overview' && <Overview data={data} />}
      {current === 'bookings' && <Bookings bookings={data.bookings} selectedId={selectedId} onUpdate={updateBooking} />}
      {current === 'slots' && <Slots data={data} onSave={saveSlot} />}
      {current === 'venue' && <VenueEditor profile={data.profile} onSave={(profile) => setData((previous) => ({ ...previous, profile }))} />}
      {current === 'menu' && <Menu items={data.menu} onSave={saveItem} onAvailability={(id) => setData((previous) => ({ ...previous, menu: previous.menu.map((item) => item.id === id ? { ...item, available: !item.available } : item) }))} />}
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<App />);
