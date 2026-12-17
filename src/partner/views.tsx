import { ArrowRight, CalendarDays, Clock3, MapPin, Phone, Plus, Tag, Users } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { isValidPhone } from '../demo-session';
import { allowedStatuses, blankSlot, dateLabel, reservedTables, slotProblem, slotStatus, som, statusLabel, venueCategories, visitDate, type BookingStatus, type MenuItem, type PartnerDemo, type Slot, type VenueBooking, type VenueProfile } from './demo';

function Status({ status }: { status: BookingStatus }) {
  return <span className={`partner-status ${status}`}>{statusLabel[status]}</span>;
}

export function Overview({ data }: { data: PartnerDemo }) {
  const today = visitDate();
  const todayBookings = data.bookings.filter((booking) => booking.date === today && (booking.status === 'confirmed' || booking.status === 'arrived'));
  const upcoming = data.bookings.filter((booking) => allowedStatuses(booking).includes('cancelled')).sort((left, right) => `${left.date} ${left.time}`.localeCompare(`${right.date} ${right.time}`));
  return <>
    <div className="partner-welcome"><div><p>{dateLabel(today)} · Бишкек</p><h1>Обзор заведения</h1><p>Брони на сегодня и доступные предложения.</p></div></div>
    <div className="partner-metrics">
      <div className="partner-panel"><CalendarDays aria-hidden="true" /><span>Брони сегодня</span><strong>{todayBookings.length}</strong></div>
      <div className="partner-panel"><Users aria-hidden="true" /><span>Гостей сегодня</span><strong>{todayBookings.reduce((sum, booking) => sum + booking.party, 0)}</strong></div>
      <div className="partner-panel"><Tag aria-hidden="true" /><span>Слоты с открытым приёмом</span><strong>{data.slots.filter((slot) => slotStatus(slot) === 'Приём открыт').length}</strong></div>
    </div>
    <div className="partner-panel">
      <div className="partner-section-title"><h2>Ближайшие брони</h2><a className="partner-link" href="#/bookings">Все брони <ArrowRight size={17} aria-hidden="true" /></a></div>
      {upcoming.length ? <div className="partner-list">{upcoming.slice(0, 4).map((booking) => <a className="partner-row" href={`#/bookings/${booking.id}`} key={booking.id}>
        <span className="partner-row-main"><strong>{booking.guest}</strong><small>{booking.id}</small></span>
        <span>{dateLabel(booking.date)}, {booking.time}</span><span>{booking.party} чел.</span><Status status={booking.status} />
      </a>)}</div> : <p className="partner-muted">Подтверждённых визитов на ближайшие даты пока нет.</p>}
    </div>
  </>;
}

type UpdateBooking = (id: string, status: BookingStatus, reason: string) => Promise<void>;

function BookingDetails({ booking, onUpdate }: { booking: VenueBooking; onUpdate: UpdateBooking }) {
  const [action, setAction] = useState<BookingStatus>();
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const actions = allowedStatuses(booking);
  return <section className="partner-panel partner-details" aria-labelledby="partner-booking-detail">
    <div className="partner-section-title"><h2 id="partner-booking-detail" tabIndex={-1}>Бронь {booking.id}</h2><Status status={booking.status} /></div>
    <h3>{booking.guest}</h3>
    <dl className="partner-facts"><div><dt>Визит</dt><dd>{dateLabel(booking.date)}, {booking.time}</dd></div><div><dt>Размер компании</dt><dd>{booking.party} чел.</dd></div><div><dt>Телефон гостя</dt><dd><a href={`tel:${booking.phone.replace(/[^+0-9]/g, '')}`}><Phone size={15} aria-hidden="true" />{booking.phone}</a></dd></div><div><dt>Скидка</dt><dd>{booking.discount}%</dd></div></dl>
    <p className="partner-muted">{booking.terms}</p>
    {booking.cancellationReason && <p className="partner-message">Причина отмены: {booking.cancellationReason}</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {action && actions.includes(action) ? <form className="partner-form" onSubmit={async (event) => {
      event.preventDefault();
      if (pending || (action === 'cancelled' && !reason.trim())) return;
      setPending(true);
      setError('');
      try {
        await onUpdate(booking.id, action, reason.trim());
        setAction(undefined);
      } catch (failure) {
        setError((failure as Error).message);
      } finally {
        setPending(false);
      }
    }}>
      {action === 'cancelled' ? <><p className="partner-muted">Свяжитесь с гостем перед отменой.</p><label className="field">Причина отмены<textarea name="reason" maxLength={240} value={reason} onChange={(event) => setReason(event.target.value)} required /></label></> : <p>Подтвердить статус «{statusLabel[action]}»?</p>}
      <div className="partner-actions"><button type="submit" disabled={pending || (action === 'cancelled' && !reason.trim())} className={`button ${action === 'cancelled' ? 'cancel' : 'primary'}`}>{action === 'cancelled' ? 'Подтвердить отмену' : 'Подтвердить статус'}</button><button className="button secondary" type="button" disabled={pending} onClick={() => { setAction(undefined); setError(''); }}>Назад</button></div>
    </form> : <div className="partner-actions">{actions.map((status) => <button className={`button ${status === 'cancelled' ? 'cancel' : 'secondary'}`} type="button" key={status} onClick={() => setAction(status)}>{status === 'cancelled' ? 'Отменить бронь' : `Отметить: ${statusLabel[status].toLowerCase()}`}</button>)}</div>}
  </section>;
}

export function Bookings({ bookings, selectedId, onUpdate, onRefresh }: { bookings: VenueBooking[]; selectedId?: string; onUpdate: UpdateBooking; onRefresh?: () => void }) {
  const selected = bookings.find((booking) => booking.id === selectedId);
  const [date, setDate] = useState(selected?.date ?? '');
  const [status, setStatus] = useState('');
  const rows = bookings.filter((booking) => (!date || booking.date === date) && (!status || booking.status === status)).sort((left, right) => `${left.date} ${left.time}`.localeCompare(`${right.date} ${right.time}`));
  return <><div className="partner-page-title"><h1>Брони</h1><p>Ищите визиты по дате и обновляйте их статус.</p>{onRefresh && <button type="button" className="button secondary" onClick={onRefresh}>Обновить список</button>}</div><div className="partner-columns">
    <section className="partner-panel" aria-label="Список броней">
      <div className="partner-filters"><label className="field">Дата визита<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label><label className="field">Статус<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">Все статусы</option>{Object.entries(statusLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>
      <div className="partner-list">{rows.map((booking) => <a className="partner-row" aria-current={selectedId === booking.id ? 'true' : undefined} href={`#/bookings/${booking.id}`} key={booking.id}>
        <span className="partner-row-main"><strong>{booking.guest}</strong><small>{booking.id} · {booking.party} чел.</small></span><span>{dateLabel(booking.date)}, {booking.time}</span><Status status={booking.status} />
      </a>)}</div>
      {!rows.length && <p className="partner-muted partner-empty" role="status">По выбранным фильтрам броней нет.</p>}
    </section>
    {selected ? <BookingDetails key={selected.id} booking={selected} onUpdate={onUpdate} /> : <aside className="partner-panel partner-empty"><CalendarDays aria-hidden="true" /><h2>Детали брони</h2><p className="partner-muted">Выберите бронь, чтобы увидеть контакты гостя и условия скидки.</p></aside>}
  </div></>;
}

export function VenueForm({ profile, onSave, submitLabel = 'Сохранить карточку' }: { profile: VenueProfile; onSave: (next: VenueProfile) => Promise<boolean>; submitLabel?: string }) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const category = Object.keys(venueCategories).find((key) => key === fields.get('venue-category')) as VenueProfile['category'];
    const next: VenueProfile = { name: String(fields.get('name')).trim(), address: String(fields.get('address')).trim(), hours: String(fields.get('hours')).trim(), phone: String(fields.get('phone')).trim(), description: String(fields.get('description')).trim(), category };
    if (!next.name || !next.address || !next.hours || !next.description || !isValidPhone(next.phone)) {
      setError('Заполните поля и укажите телефон с 7–15 цифрами.');
      return;
    }
    if (await onSave(next)) setMessage('Карточка сохранена.');
  }

  return <form className="partner-panel partner-form" onSubmit={submit} onChange={() => { setError(''); setMessage(''); }}>
      <label className="field">Название<input name="name" defaultValue={profile.name} maxLength={100} required /></label>
      <label className="field">Категория заведения<select name="venue-category" defaultValue={profile.category ?? 'restaurant'}>
        {Object.entries(venueCategories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label className="field">Адрес<input name="address" defaultValue={profile.address} maxLength={160} required /></label>
      <div className="partner-form-pair"><label className="field">Часы работы<input name="hours" defaultValue={profile.hours} maxLength={80} required /></label><label className="field">Телефон<input name="phone" type="tel" defaultValue={profile.phone} maxLength={30} required /></label></div>
      <label className="field">Описание<textarea name="description" defaultValue={profile.description} maxLength={600} required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="partner-actions"><button type="submit" className="button primary">{submitLabel}</button><span className="partner-muted" role="status">{message}</span></div>
    </form>;
}

export function VenueEditor({ profile, onSave }: { profile: VenueProfile; onSave: (next: VenueProfile) => Promise<boolean> }) {
  return <><div className="partner-page-title"><h1>Заведение</h1><p>Информация для карточки кафе или ресторана.</p></div><div className="partner-columns">
    <VenueForm profile={profile} onSave={onSave} />
    <section className="partner-panel partner-preview"><div className="partner-venue-photo" /><h2>{profile.name}</h2><p><MapPin size={17} aria-hidden="true" />{profile.address}</p><p><Clock3 size={17} aria-hidden="true" />{profile.hours}</p><p>{profile.description}</p></section>
  </div></>;
}

const newMenuItem: MenuItem = { id: '', name: '', category: '', price: 0, available: true };

export function Menu({ items, onSave, onAvailability }: { items: MenuItem[]; onSave: (item: MenuItem) => Promise<boolean>; onAvailability: (id: string) => Promise<boolean> }) {
  const [editing, setEditing] = useState<MenuItem>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { document.getElementById('partner-menu-editor')?.focus(); }, [editing?.id]);
  function edit(item: MenuItem) { setEditing({ ...item }); setMessage(''); setError(''); }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get('name')).trim();
    const category = String(fields.get('category')).trim();
    if (!name || !category || !editing) { setError('Укажите название и категорию.'); return; }
    if (!await onSave({ ...editing, id: editing.id || crypto.randomUUID(), name, category, price: Number(fields.get('price')) })) return;
    setEditing((current) => current === editing ? undefined : current);
    setMessage('Позиция сохранена.');
  }

  return <><div className="partner-page-title"><h1>Меню</h1><p>Добавляйте позиции, обновляйте цены и скрывайте то, что закончилось.</p></div>
    <div className="partner-columns"><section className="partner-panel" aria-label="Позиции меню">
      <div className="partner-section-title"><h2>Позиции меню</h2><button type="button" className="button primary" onClick={() => edit(newMenuItem)}><Plus size={18} aria-hidden="true" />Добавить</button></div>
      <span className="partner-muted" role="status">{message}</span>
      {[...new Set(items.map((item) => item.category))].map((category) => <section className="partner-menu-group" key={category}><h3>{category}</h3><div className="partner-list">{items.filter((item) => item.category === category).map((item) => <div className="partner-row" key={item.id}>
        <span className="partner-row-main"><strong>{item.name}</strong><small>{item.available ? 'В меню' : 'Скрыта'}</small></span><span>{som.format(item.price)}</span><div className="partner-actions"><button type="button" className="button secondary" aria-label={`Изменить: ${item.name}`} onClick={() => edit(item)}>Изменить</button><button type="button" className="button secondary" aria-label={`${item.available ? 'Скрыть' : 'Показать'}: ${item.name}`} onClick={async () => { if (await onAvailability(item.id)) setEditing((current) => current?.id === item.id ? { ...current, available: !item.available } : current); }}>{item.available ? 'Скрыть' : 'Показать'}</button></div>
      </div>)}</div></section>)}
    </section>
    {editing && <form key={editing.id} className="partner-panel partner-form" onSubmit={submit} onChange={() => setError('')}>
      <h2 id="partner-menu-editor" tabIndex={-1}>{editing.id ? 'Изменить позицию' : 'Новая позиция'}</h2>
      <label className="field">Название позиции<input name="name" defaultValue={editing.name} maxLength={100} required /></label>
      <label className="field">Категория<input name="category" defaultValue={editing.category} list="partner-menu-categories" maxLength={60} required /></label>
      <datalist id="partner-menu-categories">{[...new Set(items.map((item) => item.category))].map((name) => <option key={name} value={name} />)}</datalist>
      <label className="field">Цена, сом<input name="price" type="number" min="1" max="1000000" defaultValue={editing.price || ''} required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="partner-actions"><button className="button primary" type="submit">Сохранить позицию</button><button className="button secondary" type="button" onClick={() => setEditing(undefined)}>Отмена</button></div>
    </form>}
  </div></>;
}

export function Slots({ data, onSave }: { data: PartnerDemo; onSave: (slot: Slot) => Promise<boolean> }) {
  const [editing, setEditing] = useState<Slot>();
  const [date, setDate] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { document.getElementById('partner-slot-editor')?.focus(); }, [editing?.id]);
  const rows = data.slots.filter((slot) => !date || slot.date === date).sort((left, right) => `${right.date} ${right.time}`.localeCompare(`${left.date} ${left.time}`));
  function edit(slot: Slot) { setEditing({ ...slot }); setError(''); setMessage(''); }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const fields = new FormData(event.currentTarget);
    const next: Slot = {
      ...editing, id: editing.id || crypto.randomUUID(), date: String(fields.get('date') ?? editing.date), time: String(fields.get('time') ?? editing.time),
      duration: Number(fields.get('duration') ?? editing.duration), tables: Number(fields.get('tables')), minGuests: Number(fields.get('minGuests')), maxGuests: Number(fields.get('maxGuests')),
      deadlineHours: Number(fields.get('deadlineHours')), discount: Number(fields.get('discount')), terms: String(fields.get('terms')).trim(), published: fields.has('published'),
    };
    const problem = slotProblem(next, data);
    if (problem) { setError(problem); return; }
    if (!await onSave(next)) return;
    setDate('');
    setEditing((current) => current === editing ? undefined : current);
    setMessage('Слот сохранён.');
  }

  const hasBookings = editing ? data.bookings.some((booking) => booking.slotId === editing.id && booking.status !== 'cancelled') : false;
  return <><div className="partner-page-title"><h1>Слоты и скидки</h1><p>Управляйте временем визита и количеством столов для ранней брони.</p></div><div className="partner-columns">
    <section className="partner-panel" aria-label="Список слотов">
      <div className="partner-section-title"><h2>Доступность</h2><button type="button" className="button primary" onClick={() => edit(blankSlot())}><Plus size={18} aria-hidden="true" />Создать слот</button></div>
      <div className="partner-filters"><label className="field">Дата слота<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label></div>
      <span className="partner-muted" role="status">{message}</span>
      <div className="partner-list">{rows.map((slot) => <div className="partner-row" key={slot.id}>
        <span className="partner-row-main"><strong>{dateLabel(slot.date)}, {slot.time}</strong><small>{reservedTables(slot.id, data.bookings)} из {slot.tables} столов · скидка {slot.discount}%</small></span>
        <span className={`partner-status ${slotStatus(slot) === 'Приём открыт' ? 'confirmed' : ''}`}>{slotStatus(slot)}</span>
        <div className="partner-actions"><button type="button" className="button secondary" aria-label={`Изменить слот: ${dateLabel(slot.date)}, ${slot.time}`} onClick={() => edit(slot)}>Изменить</button>{slot.published && <button type="button" className="button secondary" aria-label={`Закрыть слот: ${dateLabel(slot.date)}, ${slot.time}`} onClick={async () => { if (!await onSave({ ...slot, published: false })) return; setEditing((current) => current?.id === slot.id ? undefined : current); setMessage('Слот закрыт. Существующие брони действуют.'); }}>Закрыть</button>}</div>
      </div>)}</div>
      {!rows.length && <p className="partner-muted partner-empty" role="status">На эту дату слотов нет.</p>}
    </section>
    {editing && <form key={editing.id} className="partner-panel partner-form" onSubmit={submit} onChange={() => setError('')}>
      <h2 id="partner-slot-editor" tabIndex={-1}>{editing.id ? 'Изменить слот' : 'Новый слот'}</h2>
      <div className="partner-form-pair"><label className="field">Дата<input name="date" type="date" defaultValue={editing.date} min={editing.id ? undefined : visitDate()} disabled={hasBookings} required /></label><label className="field">Время начала<input name="time" type="time" defaultValue={editing.time} disabled={hasBookings} required /></label></div>
      <div className="partner-form-pair"><label className="field">Длительность, мин<input name="duration" type="number" min="15" max="360" defaultValue={editing.duration} disabled={hasBookings} required /></label><label className="field">Столов<input name="tables" type="number" min="1" max="100" defaultValue={editing.tables} required /></label></div>
      {hasBookings && <p className="partner-muted">Дата и время закреплены за существующими бронями.</p>}
      <div className="partner-form-pair"><label className="field">Гостей от<input name="minGuests" type="number" min="1" max="50" defaultValue={editing.minGuests} required /></label><label className="field">Гостей до<input name="maxGuests" type="number" min="1" max="50" defaultValue={editing.maxGuests} required /></label></div>
      <div className="partner-form-pair"><label className="field">Приём до визита, ч<input name="deadlineHours" type="number" min="1" max="336" defaultValue={editing.deadlineHours} required /></label><label className="field">Скидка, %<input name="discount" type="number" min="1" max="100" defaultValue={editing.discount} required /></label></div>
      <label className="field">Условия скидки<textarea name="terms" defaultValue={editing.terms} maxLength={240} required /></label>
      <label className="partner-checkbox"><input type="checkbox" name="published" defaultChecked={editing.published} />Опубликовать слот</label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="partner-actions"><button type="submit" className="button primary">Сохранить слот</button><button type="button" className="button secondary" onClick={() => setEditing(undefined)}>Отмена</button></div>
    </form>}
  </div></>;
}
