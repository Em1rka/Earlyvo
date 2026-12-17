import { usePreferences } from './preferences';
import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight, Clock3, MapPin, TicketPercent, Users } from 'lucide-react';
import { useRef, useState } from 'react';
import { bishkekDate, bookingStatusLabels, bookingVenue, canCancel, discountTerms, type Booking } from './booking';

const weekdays = ['2024-01-01', '2024-01-02', '2024-01-03', '2024-01-04', '2024-01-05', '2024-01-06', '2024-01-07'];
const dateLabel = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } as const;

export function BookingFacts({ booking }: { booking: Booking }) {
  const { t, formatDate, countLabel } = usePreferences();
  return <ul className="facts booking-facts"><li><CalendarDays size={18} />{formatDate(booking.date, { day: 'numeric', month: 'short', year: 'numeric' })}</li><li><Clock3 size={18} />{booking.time}</li><li><Users size={18} />{countLabel(booking.guests, 'guest')}</li><li><TicketPercent size={18} />{t('{discount}% off', { discount: booking.discount })}</li></ul>;
}

export function BookingCalendar({ bookings, initialBooking, onCancel }: { bookings: Booking[]; initialBooking?: Booking; onCancel: (id: string) => Promise<void> }) {
  const { t, formatDate, countLabel } = usePreferences();
  const now = new Date();
  const today = bishkekDate(now);
  const ordered = [...bookings].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  const firstDate = initialBooking?.date ?? ordered.find((booking) => canCancel(booking, now))?.date ?? today;
  const [month, setMonth] = useState(() => firstDate.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState(firstDate);
  const [selectedId, setSelectedId] = useState(initialBooking?.id);
  const [cancelling, setCancelling] = useState('');
  const [failure, setFailure] = useState<{ id: string; message: string }>();
  const detail = useRef<HTMLElement>(null);

  const monthBookings = ordered.filter((booking) => booking.date.startsWith(`${month}-`));
  const dayBookings = monthBookings.filter((booking) => booking.date === selectedDate);
  const selected = dayBookings.find((booking) => booking.id === selectedId) ?? dayBookings[0];
  const selectedVenue = selected && bookingVenue(selected);
  const monthStart = new Date(`${month}-01T00:00:00Z`);
  const year = monthStart.getUTCFullYear();
  const monthIndex = monthStart.getUTCMonth();
  const leadingDays = (monthStart.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();

  function moveMonth(offset: number) {
    const next = new Date(Date.UTC(year, monthIndex + offset, 1)).toISOString().slice(0, 7);
    setMonth(next);
    setSelectedDate(ordered.find((booking) => booking.date.startsWith(`${next}-`))?.date ?? `${next}-01`);
    setSelectedId(undefined);
  }

  function openDay(date: string) {
    setSelectedDate(date);
    setSelectedId(undefined);
    if (matchMedia('(max-width: 820px)').matches) {
      requestAnimationFrame(() => {
        detail.current?.focus({ preventScroll: true });
        detail.current?.scrollIntoView({ block: 'nearest' });
      });
    }
  }

  async function cancel(id: string) {
    if (cancelling) return;
    setCancelling(id);
    setFailure(undefined);
    try {
      await onCancel(id);
      detail.current?.focus({ preventScroll: true });
    } catch (error) {
      setFailure({ id, message: (error as Error).message });
    } finally {
      setCancelling('');
    }
  }

  return (
    <section className="inner bookings" aria-labelledby="bookings-title">
      <h1 id="bookings-title">{t('My bookings')}</h1>
      <div className="bookings-layout">
        <section className="calendar-panel" aria-label={t('Booking calendar')}>
          <div className="calendar-toolbar">
            <h2 aria-live="polite">{formatDate(`${month}-01`, { month: 'long', year: 'numeric' })}</h2>
            <div className="calendar-controls">
              <button type="button" aria-label={t('Previous month')} onClick={() => moveMonth(-1)}><ChevronLeft size={20} aria-hidden="true" /></button>
              <button type="button" aria-label={t('Next month')} onClick={() => moveMonth(1)}><ChevronRight size={20} aria-hidden="true" /></button>
            </div>
          </div>
          <div className="calendar-grid">
            {weekdays.map((day) => <span className="calendar-weekday" key={day}>{formatDate(day, { weekday: 'short' })}</span>)}
            {Array.from({ length: leadingDays }, (_, index) => <span key={`blank-${index}`} aria-hidden="true" />)}
            {Array.from({ length: daysInMonth }, (_, index) => {
              const day = index + 1;
              const date = `${month}-${String(day).padStart(2, '0')}`;
              const entries = monthBookings.filter((booking) => booking.date === date);
              const first = entries[0];
              const venue = first && bookingVenue(first);
              if (!first) return <span key={date} className="calendar-cell calendar-empty" aria-current={date === today ? 'date' : undefined}><span className="calendar-number">{day}</span></span>;
              return <button key={date} className="calendar-cell calendar-event" type="button" aria-label={`${formatDate(date, dateLabel)}, ${countLabel(entries.length, 'booking')}, ${first.time}${venue ? t(' at {name}', { name: venue.name }) : ''}`} aria-current={date === today ? 'date' : undefined} aria-pressed={date === selectedDate} onClick={() => openDay(date)}>
                <span className="calendar-number">{day}{entries.length > 1 && <span className="calendar-count">+{entries.length - 1}</span>}</span>
                <span className="calendar-time">{first.time}</span>
                <span className="calendar-venue">{venue?.name}</span>
              </button>;
            })}
          </div>
        </section>
        <section className="booking-day" aria-label={t('Bookings for the selected day')}>
          {selected ? <>
            <h2 className="booking-day-title">{formatDate(selected.date, dateLabel)}</h2>
            {dayBookings.length > 1 && <div className="booking-day-times" role="group" aria-label={t('Bookings on this date')}>{dayBookings.map((booking) => <button type="button" key={booking.id} className="button secondary" aria-pressed={selected.id === booking.id} onClick={() => setSelectedId(booking.id)}>{booking.time} · {bookingVenue(booking)?.name}</button>)}</div>}
            <article className="booking-detail" ref={detail} tabIndex={-1} aria-labelledby="booking-detail-title">
              <p className="venue-meta" aria-live="polite">{t(bookingStatusLabels[selected.status])} · {selected.id}</p>
              <h3 id="booking-detail-title">{selectedVenue?.name}</h3>
              {selectedVenue && <p className="booking-address"><MapPin size={17} aria-hidden="true" />{selectedVenue.address && (selected.venueName ? selectedVenue.address : t(selectedVenue.address))}{t(', Bishkek')}</p>}
              <BookingFacts booking={selected} />
              {selected.status === 'confirmed' && <p className="terms">{selected.terms ?? t(discountTerms)}</p>}
              {selected.cancellationReason && <p className="terms">{t('Cancellation reason:') + ' '}{selected.cancellationReason}</p>}
              {failure?.id === selected.id && <p className="error" role="alert">{t(failure.message)}</p>}
              {selected.createdAt && <p className="terms">{t('Booked on') + ' '}{formatDate(bishkekDate(new Date(selected.createdAt)), { day: 'numeric', month: 'short', year: 'numeric' })}</p>}
              <div className="record-actions">
                {selectedVenue && <a className="button secondary" href={`#/cafe/${selectedVenue.id}`}>{t('View café')}</a>}
                {canCancel(selected, now) && <button type="button" className="button cancel" disabled={Boolean(cancelling)} onClick={() => cancel(selected.id)}>{cancelling === selected.id ? t('Cancelling…') : t('Cancel booking')}</button>}
              </div>
            </article>
          </> : <div className="booking-detail">
            <h2>{monthBookings.length ? t('Choose a date') : t('No bookings this month')}</h2>
            <p className="terms">{monthBookings.length ? t('Choose a marked day to see your visit details.') : bookings.length ? t('Use the arrows to look through your other months.') : t('Your booked tables will appear here.')}</p>
            {!bookings.length && <a className="button primary" href="#/explore">{t('Explore cafés') + ' '}<ArrowRight size={18} aria-hidden="true" /></a>}
          </div>}
        </section>
      </div>
    </section>
  );
}
