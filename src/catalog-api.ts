import type { PartnerDemo, Slot, VenueProfile, MenuItem } from './partner/demo';

export type Workspace = Omit<PartnerDemo, 'bookings'> & { revision: number };
export type PublishedSlot = Slot & { remaining: number };
export type PublishedVenue = Omit<VenueProfile, 'phone'> & {
  id: string;
  menu: Omit<MenuItem, 'available'>[];
  slots: PublishedSlot[];
};

const workspacePath = '/api/v1/partners/venue';

export async function readWorkspace(): Promise<Workspace | null> {
  const response = await fetch(workspacePath, { cache: 'no-store' });
  if (!response.ok) throw new Error('Не удалось загрузить заведение.');
  return response.json();
}

export async function saveWorkspace(workspace: Workspace): Promise<Workspace> {
  const response = await fetch(workspacePath, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Earlyvo-Request': '1' },
    body: JSON.stringify(workspace),
  });
  if (response.status === 409) {
    const failure = await response.json().catch(() => undefined);
    if (failure?.detail === 'slot_has_bookings') throw new Error('У слота есть брони. Обновите список и проверьте время и количество столов.');
    throw new Error('Данные изменились в другой вкладке. Обновите страницу перед сохранением.');
  }
  if (response.status === 422) throw new Error('Проверьте заполненные поля, время слота и срок окончания ранней брони.');
  if (!response.ok) throw new Error('Не удалось сохранить изменения.');
  return response.json();
}

export async function readVenues(signal: AbortSignal): Promise<{ venues: PublishedVenue[]; tracksActivity: boolean }> {
  const response = await fetch('/api/v1/venues', { cache: 'no-store', signal });
  if (!response.ok) throw new Error('Unable to load venues.');
  return { venues: await response.json(), tracksActivity: response.headers.get('X-Earlyvo-Activity') === '1' };
}

export type Recommendations = { cold_start: boolean; items: { venue_id: string; discount: number; impression_id?: string }[] };

export async function readRecommendations(signal: AbortSignal, track: boolean): Promise<Recommendations> {
  const response = await fetch(track ? '/api/v1/recommendations/serve' : '/api/v1/recommendations', {
    cache: 'no-store', signal,
    method: track ? 'POST' : 'GET',
    headers: track ? { 'X-Earlyvo-Request': '1' } : undefined,
  });
  if (!response.ok) throw new Error('Unable to load recommendations.');
  return response.json();
}

export function recordImpression(id: string) {
  return fetch(`/api/v1/recommendations/impressions/${encodeURIComponent(id)}/shown`, {
    method: 'POST', headers: { 'X-Earlyvo-Request': '1' }, keepalive: true,
  });
}

export function trackVenueActivity(venueId: string, event: { kind: 'menu_view' } | { kind: 'time_select'; slotId: string }) {
  void fetch(`/api/v1/recommendations/activity/${encodeURIComponent(venueId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Earlyvo-Request': '1' },
    body: JSON.stringify(event),
    keepalive: true,
  }).catch(() => {});
}

export function trackVenueClick(id: string) {
  void fetch(`/api/v1/recommendations/clicks/${encodeURIComponent(id)}`, {
    method: 'POST',
    headers: { 'X-Earlyvo-Request': '1' },
    keepalive: true,
  }).catch(() => {});
}
