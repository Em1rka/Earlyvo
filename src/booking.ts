import { formatKyrgyzDate } from './translations/kyrgyz-date';

export const categories = ['Coffee', 'Desserts', 'Brunch'] as const;
export type Category = (typeof categories)[number];

export const venues = [
  { id: 'juniper', name: 'Juniper Coffee', category: 'Coffee', area: 'City Center', address: '128 Chui Avenue', hours: '08:00–22:00', discount: 20, image: 'juniper', description: 'Specialty coffee, slow breakfasts and a sunny corner in the heart of Bishkek.', menu: ['Flat white', 'Avocado toast', 'Cinnamon roll'] },
  { id: 'crumb', name: 'Crumb & Cream', category: 'Desserts', area: 'Asanbay', address: '2 Asanbay', hours: '08:00–20:00', discount: 30, image: 'crumb', description: 'Flaky pastries, fresh bread and something sweet to share.', menu: ['Butter croissant', 'Pain au chocolat', 'Cappuccino'] },
  { id: 'sierra', name: 'Sierra Coffee', category: 'Brunch', area: 'City Center', address: '57 Manas Avenue', hours: '09:00–21:00', discount: 15, image: 'sierra', description: 'An easy spot for a long brunch, a good cup of coffee and time with friends.', menu: ['Eggs Benedict', 'Banana pancakes', 'Americano'] },
  { id: 'bublik', name: 'Bublik Café', category: 'Desserts', area: 'South Gate', address: '14 Aaly Tokombaev Street', hours: '08:00–19:00', discount: 25, image: 0, description: 'A neighborhood bakery with warm sesame bagels and pastries from the oven.', menu: ['Sesame bagel', 'Almond croissant', 'Café au lait'] },
  { id: 'mokka', name: 'Mokka House', category: 'Coffee', area: 'City Center', address: '92 Kiev Street', hours: '08:00–21:00', discount: 20, image: 1, description: 'An espresso bar with a quiet window seat and a rotating selection of beans.', menu: ['Espresso', 'Filter coffee', 'Honey cake'] },
  { id: 'olive', name: 'Olive Café', category: 'Brunch', area: 'Asanbay', address: '23 Asanbay', hours: '09:00–20:00', discount: 25, image: 2, description: 'Seasonal brunch plates, sourdough toast and coffee in a light-filled dining room.', menu: ['Herb omelette', 'Tomato and ricotta toast', 'Iced latte'] },
  { id: 'atelier', name: 'Atelier 9', category: 'Desserts', area: 'City Center', address: '9 Erkindik Boulevard', hours: '09:00–20:00', discount: 20, image: 3, description: 'A pastry shop known for its fruit tarts, layered cakes and afternoon tea.', menu: ['Berry tart', 'Chocolate layer cake', 'Earl Grey tea'] },
  { id: 'cedar', name: 'Cedar Coffee', category: 'Coffee', area: 'West Bishkek', address: '63 Mira Avenue', hours: '08:30–21:00', discount: 15, image: 4, description: 'A small coffeehouse with exposed brick, leafy corners and house-baked cookies.', menu: ['Cappuccino', 'Cold brew', 'Chocolate chip cookie'] },
  { id: 'garden', name: 'The Garden', category: 'Brunch', area: 'South Gate', address: '32 Aaly Tokombaev Street', hours: '09:00–21:00', discount: 30, image: 5, description: 'An open-air terrace for breakfast plates, fresh juice and sunny weekends.', menu: ['Berry pancakes', 'Breakfast bowl', 'Orange juice'] },
] as const;

export type Venue = (typeof venues)[number];
export type Booking = {
  id: string;
  accountId?: string;
  accountEmail?: string;
  venueId: string;
  date: string;
  time: string;
  guests: number;
  discount: number;
  status: 'confirmed' | 'cancelled' | 'arrived' | 'noShow';
  createdAt?: string;
  venueName?: string;
  address?: string;
  terms?: string;
  cancellationReason?: string | null;
};

export const bookingStatusLabels = { confirmed: 'Confirmed', cancelled: 'Cancelled', arrived: 'Arrived', noShow: 'No show' } as const;

export function bookingVenue(booking: Booking) {
  if (booking.venueName) return { id: booking.venueId, name: booking.venueName, address: booking.address };
  return venues.find((venue) => venue.id === booking.venueId);
}

export const discountTerms = 'Applies to food and non-alcoholic drinks on the regular menu. Pay at the venue.';
const localDate = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Bishkek', year: 'numeric', month: 'numeric', day: 'numeric' });
const localTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bishkek', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const supportsKyrgyzDates = Intl.DateTimeFormat.supportedLocalesOf('ky').length > 0;

export function bishkekDate(instant = new Date()) {
  const parts = localDate.formatToParts(instant);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, Number(value)]));
  return new Date(Date.UTC(values.year, values.month - 1, values.day)).toISOString().slice(0, 10);
}

export function bookingDates() {
  const today = Date.parse(`${bishkekDate()}T00:00:00Z`);
  return Array.from({ length: 29 }, (_, index) => new Date(today + (index + 2) * 86_400_000).toISOString().slice(0, 10));
}

export function canCancel(booking: Booking, instant = new Date()) {
  return booking.status === 'confirmed' && `${booking.date} ${booking.time}` > `${bishkekDate(instant)} ${localTime.format(instant)}`;
}

export function formatDate(date: string, options: Intl.DateTimeFormatOptions, language = 'en') {
  const value = new Date(`${date}T00:00:00Z`);
  if (language === 'ky' && !supportsKyrgyzDates) return formatKyrgyzDate(value, options);
  return new Intl.DateTimeFormat(language, { ...options, timeZone: 'UTC' }).format(value);
}

export function slotsFor(venue: Venue, date: string, bookings: Booking[]) {
  return ['09:30', '10:30', '11:00'].map((time, index) => {
    const reserved = bookings.filter((booking) => booking.venueId === venue.id && booking.date === date && booking.time === time && booking.status === 'confirmed').length;
    return { time, discount: venue.discount - index * 5, remaining: Math.max(0, 3 - index - reserved) };
  });
}
