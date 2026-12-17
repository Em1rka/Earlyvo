import { LanguagePicker, PreferencesProvider, usePreferences } from '../preferences';
import { CalendarDays, Clock3, LayoutGrid, LogOut, Store, Utensils } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import logo from '../../design/лого и слоган.png';
import { readSession, writeSession } from '../demo-session';
import '../styles.css';
import { AccessLayout, PartnerAccess, type PartnerAccount } from './access';
import { partnerApi, usesPartnerApi } from '../auth-api';
import { partnerBookingsApi } from '../booking-api';
import { readWorkspace, saveWorkspace, type Workspace } from '../catalog-api';
import { allowedStatuses, type BookingStatus, type MenuItem, type PartnerDemo, type Slot, type VenueBooking, type VenueProfile } from './demo';
import { Bookings, Menu, Overview, Slots, VenueEditor, VenueForm } from './views';
import './partner.css';

const sessionKey = usesPartnerApi ? 'earlyvo-partner-workspaces' : 'earlyvo-partner-session';
type PartnerSession = { accounts: PartnerAccount[]; activeEmail: string };
const emptyVenue: VenueProfile = { name: '', address: '', hours: '', phone: '', description: '' };
const identity = (account: PartnerAccount) => 'id' in account ? account.id : account.email;
const navigation = [
  { id: 'overview', label: 'Обзор', icon: LayoutGrid },
  { id: 'bookings', label: 'Брони', icon: CalendarDays },
  { id: 'slots', label: 'Слоты', icon: Clock3 },
  { id: 'venue', label: 'Заведение', icon: Store },
  { id: 'menu', label: 'Меню', icon: Utensils },
];

function App() {
  const { t } = usePreferences();
  const [route, setRoute] = useState(location.hash);
  const [session, setSession] = useState(() => {
    const stored = readSession<PartnerSession>(sessionKey, { accounts: [], activeEmail: '' });
    return usesPartnerApi ? { ...stored, activeEmail: '' } : stored;
  });
  const [checking, setChecking] = useState(usesPartnerApi);
  const [checkError, setCheckError] = useState('');
  const [checkingAttempt, setCheckingAttempt] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const [, page, selectedId] = route.split('/');
  const targetPage = navigation.find((item) => item.id === page)?.id;
  const current = targetPage ?? 'overview';
  const account = session.accounts.find((item) => identity(item) === session.activeEmail);
  const accountId = account ? identity(account) : '';
  const [remote, setRemote] = useState<{ owner: string; workspace: Workspace | null }>();
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [bookingResult, setBookingResult] = useState<{ scope: string; rows?: VenueBooking[]; error?: string }>();
  const [bookingAttempt, setBookingAttempt] = useState(0);
  const saving = useRef(false);
  const workspace = remote?.owner === accountId ? remote?.workspace : undefined;
  const needsBookings = Boolean(usesPartnerApi && workspace && ['overview', 'bookings', 'slots'].includes(current));
  const bookingScope = `${accountId}:${current}:${bookingAttempt}`;
  const bookingPage = bookingResult?.scope === bookingScope ? bookingResult : undefined;
  const data = usesPartnerApi ? (workspace ? { ...workspace, bookings: bookingPage?.rows ?? [] } : undefined) : account?.workspace;
  const ready = Boolean(data);

  useEffect(() => {
    function navigate() { setRoute(location.hash); }
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  useEffect(() => writeSession(sessionKey, usesPartnerApi ? { ...session, activeEmail: '' } : session), [session]);
  useEffect(() => {
    if (!usesPartnerApi || !accountId) return;
    let active = true;
    readWorkspace().then((next) => {
      if (active) setRemote({ owner: accountId, workspace: next });
    }).catch(() => {
      if (active) setLoadError('Не удалось загрузить заведение.');
    });
    return () => { active = false; };
  }, [accountId, loadAttempt]);
  useEffect(() => {
    if (!needsBookings) return;
    let active = true;
    partnerBookingsApi.list().then((rows) => {
      if (active) setBookingResult({ scope: bookingScope, rows });
    }).catch((error: Error) => {
      if (active) setBookingResult({ scope: bookingScope, error: error.message });
    });
    return () => { active = false; };
  }, [needsBookings, bookingScope]);
  useEffect(() => {
    if (!usesPartnerApi) return;
    let active = true;
    partnerApi.me().then((account) => {
      if (!active) return;
      if (account) remember(account);
      setChecking(false);
    }).catch((error: Error) => {
      if (!active) return;
      setCheckError(error.message);
      setChecking(false);
    });
    return () => { active = false; };
  }, [checkingAttempt]);
  useEffect(() => {
    const details = ready && selectedId && current === 'bookings' && matchMedia('(max-width: 900px)').matches;
    const target = document.getElementById(details ? 'partner-booking-detail' : 'partner-content');
    target?.focus({ preventScroll: true });
    if (details) target?.scrollIntoView({ block: 'nearest' });
    else window.scrollTo(0, 0);
  }, [current, selectedId, page, account?.email, ready, bookingPage?.rows === undefined]);

  function remember(next: PartnerAccount) {
    const key = identity(next);
    setSession((previous) => ({
      accounts: previous.accounts.some((item) => identity(item) === key)
        ? previous.accounts.map((item) => identity(item) === key ? { ...item, ...next } : item)
        : [...previous.accounts, next],
      activeEmail: key,
    }));
  }

  function access(next: PartnerAccount) {
    if (!usesPartnerApi && location.hash !== route) return;
    const workspace = session.accounts.find((item) => identity(item) === identity(next))?.workspace ?? next.workspace;
    remember(next);
    if (usesPartnerApi) return;
    if (!workspace) location.hash = '/setup';
    else if (!targetPage) location.hash = '/overview';
  }

  async function signOut() {
    if (signingOut || saving.current) return;
    setSignOutError('');
    if (usesPartnerApi) {
      setSigningOut(true);
      try {
        await partnerApi.logout();
      } catch (error) {
        setSignOutError(error instanceof Error ? error.message : 'Не удалось выйти из кабинета.');
        return;
      } finally {
        setSigningOut(false);
      }
    }
    setSession((previous) => ({ ...previous, activeEmail: '' }));
    setRemote(undefined);
    setBookingResult(undefined);
    setLoadError('');
    setSaveError('');
    location.hash = '/login';
  }

  async function persist(next: PartnerDemo, revision: number) {
    if (saving.current || signingOut) return false;
    saving.current = true;
    setSaveError('');
    try {
      const { profile, menu, slots } = next;
      const saved = await saveWorkspace({ profile, menu, slots, revision });
      setRemote({ owner: accountId, workspace: saved });
      return true;
    } catch (error) {
      setSaveError(error instanceof TypeError ? 'Не удалось связаться с сервером. Попробуйте ещё раз.' : (error as Error).message);
      return false;
    } finally {
      saving.current = false;
    }
  }

  async function updateWorkspace(change: (previous: PartnerDemo) => PartnerDemo) {
    if (usesPartnerApi) return workspace && data ? persist(change(data), workspace.revision) : false;
    setSession((previous) => ({ ...previous, accounts: previous.accounts.map((item) => identity(item) === previous.activeEmail && item.workspace ? { ...item, workspace: change(item.workspace) } : item) }));
    return true;
  }

  async function createVenue(profile: VenueProfile) {
    const next = { profile, menu: [], slots: [], bookings: [] };
    if (usesPartnerApi) {
      if (!await persist(next, 0)) return false;
    } else {
      setSession((previous) => ({ ...previous, accounts: previous.accounts.map((item) => identity(item) === previous.activeEmail && !item.workspace ? { ...item, workspace: next } : item) }));
    }
    location.hash = '/overview';
    return true;
  }

  async function updateBooking(id: string, status: BookingStatus, reason: string) {
    if (usesPartnerApi) {
      const saved = await partnerBookingsApi.update(id, status, reason);
      setBookingResult((previous) => previous?.scope === bookingScope && previous.rows
        ? { ...previous, rows: previous.rows.map((booking) => booking.id === id ? saved : booking) } : previous);
      return;
    }
    await updateWorkspace((previous) => ({ ...previous, bookings: previous.bookings.map((booking) => booking.id === id && allowedStatuses(booking).includes(status) && (status !== 'cancelled' || reason.trim()) ? { ...booking, status, cancellationReason: status === 'cancelled' ? reason.trim() : undefined } : booking) }));
  }

  function saveItem(item: MenuItem) {
    return updateWorkspace((previous) => ({ ...previous, menu: previous.menu.some((entry) => entry.id === item.id) ? previous.menu.map((entry) => entry.id === item.id ? item : entry) : [...previous.menu, item] }));
  }

  function saveSlot(slot: Slot) {
    return updateWorkspace((previous) => ({ ...previous, slots: previous.slots.some((entry) => entry.id === slot.id) ? previous.slots.map((entry) => entry.id === slot.id ? slot : entry) : [...previous.slots, slot] }));
  }

  if (checking || checkError) return <AccessLayout>
    <h1>{t('Кабинет партнёра')}</h1>
    {checking ? <p role="status">{t('Проверяем сессию…')}</p> : <>
      <p className="error" role="alert">{t(checkError)}</p>
      <button type="button" className="button primary" onClick={() => { setCheckError(''); setChecking(true); setCheckingAttempt((value) => value + 1); }}>{t('Повторить')}</button>
    </>}
  </AccessLayout>;
  if (!account) return <PartnerAccess key={page === 'register' ? 'register' : 'login'} registering={page === 'register'} accounts={session.accounts} onAccess={access} />;
  if (usesPartnerApi && workspace === undefined) return <AccessLayout>
    <h1>{t('Кабинет партнёра')}</h1>
    {loadError ? <><p className="error" role="alert">{t(loadError)}</p><button type="button" className="button primary" onClick={() => { setLoadError(''); setLoadAttempt((value) => value + 1); }}>{t('Повторить')}</button></> : <p role="status">{t('Загружаем заведение…')}</p>}
  </AccessLayout>;
  if (!data) return <AccessLayout>
    <h1>{t('Добавьте заведение')}</h1>
    <p>{t('Заполните карточку кафе или ресторана, чтобы открыть кабинет и настроить ранние брони.')}</p>
    <div className="partner-onboarding"><VenueForm profile={emptyVenue} onSave={createVenue} submitLabel="Сохранить и открыть кабинет" /></div>
    {saveError && <p className="error" role="alert">{t(saveError)}</p>}
    <button type="button" className="button secondary partner-exit" disabled={signingOut} onClick={signOut}><LogOut size={18} aria-hidden="true" />{' ' + t('Выйти')}</button>
    {signOutError && <p className="error" role="alert">{t(signOutError)}</p>}
  </AccessLayout>;

  return <div className="partner partner-shell">
    <aside className="partner-sidebar">
      <div className="partner-brand"><a className="wordmark" href="#/overview" aria-label={t('Earlyvo — обзор')}><img src={logo} alt="Earlyvo" /></a><span>{t('Кабинет заведения')}</span></div>
      <div className="partner-venue"><span className="partner-venue-icon"><Store size={19} aria-hidden="true" /></span><div><strong>{data.profile.name}</strong><small>{t('Бишкек')}</small></div></div>
      <nav aria-label={t('Разделы кабинета')}>{navigation.map(({ id, label, icon: Icon }) => <a key={id} href={`#/${id}`} aria-current={current === id ? 'page' : undefined}><Icon size={20} aria-hidden="true" />{t(label)}</a>)}</nav>
      <div className="partner-sidebar-bottom"><LanguagePicker /><button type="button" disabled={signingOut} onClick={signOut}><LogOut size={18} aria-hidden="true" />{' ' + t('Выйти')}</button></div>
    </aside>
    <main id="partner-content" className="partner-content" tabIndex={-1}>
      <div className="partner-context"><span>{data.profile.name}</span><span>{account.name}</span></div>
      {signOutError && <p className="error" role="alert">{t(signOutError)}</p>}
      {saveError && <p className="error" role="alert">{t(saveError)}</p>}
      {needsBookings && !bookingPage?.rows ? <section className="partner-panel">
        {bookingPage?.error ? <><p className="error" role="alert">{t(bookingPage.error)}</p><button type="button" className="button secondary" onClick={() => setBookingAttempt((value) => value + 1)}>{t('Повторить')}</button></> : <p role="status">{t('Загружаем брони…')}</p>}
      </section> : <>
        {current === 'overview' && <Overview data={data} />}
        {current === 'bookings' && <Bookings bookings={data.bookings} selectedId={selectedId} onUpdate={updateBooking} onRefresh={usesPartnerApi ? () => setBookingAttempt((value) => value + 1) : undefined} />}
        {current === 'slots' && <Slots data={data} onSave={saveSlot} />}
      </>}
      {current === 'venue' && <VenueEditor profile={data.profile} onSave={(profile) => updateWorkspace((previous) => ({ ...previous, profile }))} />}
      {current === 'menu' && <Menu items={data.menu} onSave={saveItem} onAvailability={(id) => updateWorkspace((previous) => ({ ...previous, menu: previous.menu.map((item) => item.id === id ? { ...item, available: !item.available } : item) }))} />}
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<PreferencesProvider partner><App /></PreferencesProvider>);
