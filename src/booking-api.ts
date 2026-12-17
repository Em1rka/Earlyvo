import type { Booking } from './booking';
import type { BookingStatus, Slot, VenueBooking } from './partner/demo';

type Offer = Pick<Slot, 'date' | 'time' | 'duration' | 'discount' | 'terms'>;
export type Reservation = { venueId: string; slotId: string; requestId: string; name: string; phone: string; guests: number; offer: Offer; impressionId?: string };

const guestPath = '/api/v1/guests/bookings';
const partnerPath = '/api/v1/partners/bookings';
const guestErrors: Record<string, string> = {
  already_booked: 'You already booked this slot. See My bookings for details.',
  party_size_outside_offer: 'Choose a party size within the offer’s limits.',
  slot_not_found: 'This slot is no longer available. Return to the venue to choose another.',
  slot_closed: 'This offer has closed. Return to the venue to choose another.',
  slot_full: 'All tables are booked for this slot. Return to the venue to choose another.',
  slot_changed: 'The offer changed. Return to the venue to review the latest details.',
  booking_status_conflict: 'This booking can no longer be cancelled. Refresh to see its current status.',
  booking_request_conflict: 'This request was already used. Check My bookings before trying again.',
};

async function request<T>(path: string, fallback: string, method = 'GET', data?: object, errors: Record<string, string> = {}): Promise<T> {
  const response = await fetch(path, {
    method,
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
    headers: method !== 'GET' ? { 'Content-Type': 'application/json', 'X-Earlyvo-Request': '1' } : undefined,
    body: data ? JSON.stringify(data) : undefined,
  }).catch(() => { throw new Error(fallback); });
  if (!response.ok) {
    const failure = await response.json().catch(() => undefined);
    throw new Error(errors[failure?.detail] ?? fallback);
  }
  return response.json();
}

export const guestBookingsApi = {
  list: () => request<Booking[]>(guestPath, 'Unable to load your bookings.'),
  create: (data: Reservation) => request<Booking>(guestPath, 'Could not confirm your booking. Check My bookings or try again.', 'POST', data, guestErrors),
  cancel: (id: string) => request<Booking>(`${guestPath}/${id}/cancel`, 'Could not cancel the booking. Try again.', 'POST', undefined, guestErrors),
};

export const partnerBookingsApi = {
  list: () => request<VenueBooking[]>(partnerPath, 'Не удалось загрузить брони.'),
  update: (id: string, status: BookingStatus, reason: string) => request<VenueBooking>(
    `${partnerPath}/${id}`, 'Не удалось обновить статус брони.', 'PATCH', { status, reason },
    { booking_status_conflict: 'Статус брони изменился или действие больше недоступно. Обновите список.' },
  ),
};
