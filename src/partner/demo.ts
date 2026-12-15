import { bishkekDate } from '../booking';

export type VenueProfile = { name: string; address: string; hours: string; phone: string; description: string };
export type MenuItem = { id: string; name: string; category: string; price: number; available: boolean };
export type Slot = {
  id: string; date: string; time: string; duration: number; minGuests: number; maxGuests: number;
  tables: number; deadlineHours: number; discount: number; terms: string; published: boolean;
};
export type BookingStatus = 'confirmed' | 'arrived' | 'noShow' | 'cancelled';
export type VenueBooking = {
  id: string; slotId: string; date: string; time: string; duration: number; guest: string; phone: string;
  party: number; discount: number; terms: string; status: BookingStatus; cancellationReason?: string;
};
export type PartnerDemo = { profile: VenueProfile; menu: MenuItem[]; slots: Slot[]; bookings: VenueBooking[] };

export const statusLabel: Record<BookingStatus, string> = { confirmed: 'Подтверждена', arrived: 'Гость пришёл', noShow: 'Неявка', cancelled: 'Отменена' };
export const som = new Intl.NumberFormat('ru', { style: 'currency', currency: 'KGS', maximumFractionDigits: 0 });
const dateFormat = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

export function visitDate(offset = 0) {
  const date = new Date(`${bishkekDate()}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export const dateLabel = (date: string) => dateFormat.format(new Date(`${date}T00:00:00Z`));
const visitInstant = (date: string, time: string) => Date.parse(`${date}T${time}:00+06:00`);

export function allowedStatuses(booking: VenueBooking, now = Date.now()): BookingStatus[] {
  if (booking.status !== 'confirmed') return [];
  const start = visitInstant(booking.date, booking.time);
  if (now < start) return ['cancelled'];
  return now >= start + booking.duration * 60_000 ? ['arrived', 'noShow'] : ['arrived'];
}

export function reservedTables(slotId: string, bookings: VenueBooking[]) {
  return bookings.filter((booking) => booking.slotId === slotId && booking.status !== 'cancelled' && booking.status !== 'noShow').length;
}

export function slotStatus(slot: Slot) {
  if (!slot.published) return 'Закрыт';
  return visitInstant(slot.date, slot.time) - slot.deadlineHours * 3_600_000 > Date.now() ? 'Приём открыт' : 'Приём завершён';
}

export function slotProblem(next: Slot, data: PartnerDemo) {
  if (minutes(next.time) + next.duration > 1440) return 'Визит должен закончиться в тот же день.';
  if (next.minGuests > next.maxGuests) return 'Минимум гостей не может превышать максимум.';
  if (!next.terms.trim()) return 'Укажите, на что действует скидка.';
  if (next.tables < reservedTables(next.id, data.bookings)) return 'Количество столов меньше числа действующих броней.';
  if (data.slots.some((slot) => slot.id !== next.id && slot.date === next.date && minutes(next.time) < minutes(slot.time) + slot.duration && minutes(slot.time) < minutes(next.time) + next.duration)) return 'Это время пересекается с другим слотом.';
  if (next.published && !data.slots.find((slot) => slot.id === next.id)?.published && slotStatus(next) !== 'Приём открыт') return 'Крайний срок приёма уже прошёл. Выберите более поздний визит или уменьшите срок.';
  return '';
}

export const blankSlot = (): Slot => ({ id: '', date: visitDate(1), time: '17:00', duration: 90, minGuests: 1, maxGuests: 6, tables: 4, deadlineHours: 12, discount: 20, terms: '', published: false });

export function makeDemo(): PartnerDemo {
  const terms = 'На блюда и безалкогольные напитки по основному меню.';
  const slots = [
    { ...blankSlot(), id: 'slot-a', date: visitDate(), time: '11:00', discount: 20, terms, published: true },
    { ...blankSlot(), id: 'slot-b', date: visitDate(), time: '16:30', discount: 25, terms, published: true },
    { ...blankSlot(), id: 'slot-c', date: visitDate(2), time: '15:00', discount: 20, terms, published: true },
    { ...blankSlot(), id: 'slot-d', date: visitDate(-1), time: '14:00', discount: 15, terms, published: true },
  ];
  const names = ['Айдана Б.', 'Данияр К.', 'Алина Т.', 'Тимур А.'];
  const bookings: VenueBooking[] = slots.map(({ id, date, time, duration, discount }, index) => ({ id: `EV-${1042 + index}`, slotId: id, date, time, duration, discount, terms, guest: names[index], phone: `+996 555 000 00${index + 1}`, party: [2, 4, 3, 2][index], status: 'confirmed' }));
  bookings.push({ ...bookings[0], id: 'EV-1046', guest: 'Элина С.', phone: '+996 555 000 005', party: 2 });
  return {
    profile: { name: 'Juniper Coffee', address: 'Бишкек, проспект Чуй, 128', hours: '08:00–22:00', phone: '+996 555 000 010', description: 'Спешелти-кофе, завтраки и уютный зал в центре Бишкека.' },
    menu: [
      { id: 'm1', name: 'Флэт уайт', category: 'Кофе', price: 240, available: true },
      { id: 'm2', name: 'Тост с авокадо', category: 'Завтраки', price: 420, available: true },
      { id: 'm3', name: 'Булочка с корицей', category: 'Десерты', price: 190, available: true },
    ],
    slots,
    bookings,
  };
}
