import { ArrowLeft, CalendarDays, Clock3, LayoutGrid, LogOut, Store, Utensils } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import logo from '../../design/лого и слоган.png';
import { readSession, writeSession } from '../demo-session';
import '../styles.css';
import { AccessLayout, guestSite, PartnerAccess, type PartnerAccount } from './access';
import { allowedStatuses, type BookingStatus, type MenuItem, type PartnerDemo, type Slot, type VenueProfile } from './demo';
import { Bookings, Menu, Overview, Slots, VenueEditor, VenueForm } from './views';
import './partner.css';

const sessionKey = 'earlyvo-partner-session';
type PartnerSession = { accounts: PartnerAccount[]; activeEmail: string };
const emptyVenue: VenueProfile = { name: '', address: '', hours: '', phone: '', description: '' };
const navigation = [
  { id: 'overview', label: 'Обзор', icon: LayoutGrid },
  { id: 'bookings', label: 'Брони', icon: CalendarDays },
  { id: 'slots', label: 'Слоты', icon: Clock3 },
  { id: 'venue', label: 'Заведение', icon: Store },
  { id: 'menu', label: 'Меню', icon: Utensils },
];

function App() {
  const [route, setRoute] = useState(location.hash);
  const [session, setSession] = useState(() => readSession<PartnerSession>(sessionKey, { accounts: [], activeEmail: '' }));
  const [, page, selectedId] = route.split('/');
  const targetPage = navigation.find((item) => item.id === page)?.id;
  const current = targetPage ?? 'overview';
  const account = session.accounts.find((item) => item.email === session.activeEmail);
  const data = account?.workspace;
  const ready = Boolean(data);

  useEffect(() => {
    function navigate() { setRoute(location.hash); }
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  useEffect(() => writeSession(sessionKey, session), [session]);
  useEffect(() => {
    const details = ready && selectedId && current === 'bookings' && matchMedia('(max-width: 900px)').matches;
    const target = document.getElementById(details ? 'partner-booking-detail' : 'partner-content');
    target?.focus({ preventScroll: true });
    if (details) target?.scrollIntoView({ block: 'nearest' });
    else window.scrollTo(0, 0);
  }, [current, selectedId, page, account?.email, ready]);

  function access(next: PartnerAccount) {
    if (location.hash !== route) return;
    setSession((previous) => ({
      accounts: previous.accounts.some((item) => item.email === next.email) ? previous.accounts : [...previous.accounts, next],
      activeEmail: next.email,
    }));
    if (!next.workspace) location.hash = '/setup';
    else if (!targetPage) location.hash = '/overview';
  }

  function signOut() {
    setSession((previous) => ({ ...previous, activeEmail: '' }));
    location.hash = '/login';
  }

  function updateWorkspace(change: (previous: PartnerDemo) => PartnerDemo) {
    setSession((previous) => ({ ...previous, accounts: previous.accounts.map((item) => item.email === previous.activeEmail && item.workspace ? { ...item, workspace: change(item.workspace) } : item) }));
  }

  function createVenue(profile: VenueProfile) {
    setSession((previous) => ({ ...previous, accounts: previous.accounts.map((item) => item.email === previous.activeEmail && !item.workspace ? { ...item, workspace: { profile, menu: [], slots: [], bookings: [] } } : item) }));
    location.hash = '/overview';
  }

  function updateBooking(id: string, status: BookingStatus, reason: string) {
    updateWorkspace((previous) => ({ ...previous, bookings: previous.bookings.map((booking) => booking.id === id && allowedStatuses(booking).includes(status) && (status !== 'cancelled' || reason.trim()) ? { ...booking, status, cancellationReason: status === 'cancelled' ? reason.trim() : undefined } : booking) }));
  }

  function saveItem(item: MenuItem) {
    updateWorkspace((previous) => ({ ...previous, menu: previous.menu.some((entry) => entry.id === item.id) ? previous.menu.map((entry) => entry.id === item.id ? item : entry) : [...previous.menu, item] }));
  }

  function saveSlot(slot: Slot) {
    updateWorkspace((previous) => ({ ...previous, slots: previous.slots.some((entry) => entry.id === slot.id) ? previous.slots.map((entry) => entry.id === slot.id ? slot : entry) : [...previous.slots, slot] }));
  }

  if (!account) return <PartnerAccess key={page === 'register' ? 'register' : 'login'} registering={page === 'register'} accounts={session.accounts} onAccess={access} />;
  if (!data) return <AccessLayout>
    <h1>Добавьте заведение</h1>
    <p>Заполните карточку кафе или ресторана, чтобы открыть кабинет и настроить ранние брони.</p>
    <div className="partner-onboarding"><VenueForm profile={emptyVenue} onSave={createVenue} submitLabel="Сохранить и открыть кабинет" /></div>
    <button type="button" className="button secondary partner-exit" onClick={signOut}><LogOut size={18} aria-hidden="true" /> Выйти</button>
  </AccessLayout>;

  return <div className="partner partner-shell">
    <aside className="partner-sidebar">
      <div className="partner-brand"><a className="wordmark" href="#/overview" aria-label="Earlyvo — обзор"><img src={logo} alt="Earlyvo" /></a><span>Кабинет заведения</span></div>
      <div className="partner-venue"><span className="partner-venue-icon"><Store size={19} aria-hidden="true" /></span><div><strong>{data.profile.name}</strong><small>Бишкек</small></div></div>
      <nav aria-label="Разделы кабинета">{navigation.map(({ id, label, icon: Icon }) => <a key={id} href={`#/${id}`} aria-current={current === id ? 'page' : undefined}><Icon size={20} aria-hidden="true" />{label}</a>)}</nav>
      <div className="partner-sidebar-bottom"><a href={guestSite}><ArrowLeft size={18} aria-hidden="true" /> Гостевой сайт</a><button type="button" onClick={signOut}><LogOut size={18} aria-hidden="true" /> Выйти</button></div>
    </aside>
    <main id="partner-content" className="partner-content" tabIndex={-1}>
      <div className="partner-context"><span>{data.profile.name}</span><span>{account.name}</span></div>
      {current === 'overview' && <Overview data={data} />}
      {current === 'bookings' && <Bookings bookings={data.bookings} selectedId={selectedId} onUpdate={updateBooking} />}
      {current === 'slots' && <Slots data={data} onSave={saveSlot} />}
      {current === 'venue' && <VenueEditor profile={data.profile} onSave={(profile) => updateWorkspace((previous) => ({ ...previous, profile }))} />}
      {current === 'menu' && <Menu items={data.menu} onSave={saveItem} onAvailability={(id) => updateWorkspace((previous) => ({ ...previous, menu: previous.menu.map((item) => item.id === id ? { ...item, available: !item.available } : item) }))} />}
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<App />);
