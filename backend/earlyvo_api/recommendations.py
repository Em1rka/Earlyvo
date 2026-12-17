from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import model_validator

from .catalog import BISHKEK, Fields, ShortText, Slot, catalog_rows, open_slots
from .recommendation_model import ATTRIBUTION_HOURS, BASELINE_WEIGHTS, load_model

HISTORY_DAYS = 90
HALF_LIFE_DAYS = 7
MENU_WEIGHT = 4
TIME_WEIGHT = 6


class RecommendationActivity(Fields):
    kind: Literal['menu_view', 'time_select']
    slotId: ShortText | None = None

    @model_validator(mode='after')
    def validate_slot(self):
        if (self.kind == 'time_select') != (self.slotId is not None):
            raise ValueError('Only time selections require a slot')
        return self


def time_period(hour):
    if 6 <= hour < 12:
        return 'morning'
    if 12 <= hour < 17:
        return 'afternoon'
    if 17 <= hour < 23:
        return 'evening'
    return 'night'


def decay(now, occurred_at):
    age_days = max(0, (now - occurred_at).total_seconds() / 86400)
    return 0.5 ** (age_days / HALF_LIFE_DAYS)


def rank_venues(rows, signals, popularity, booked_slots, now, limit, model=None, preferred_periods=None):
    interests = Counter()
    for category, occurred_at, weight in signals:
        interests[category] += weight * decay(now, occurred_at)
    preferred_periods = preferred_periods or {}
    top_period = max(TIME_WEIGHT, max(preferred_periods.values(), default=0))
    top_interest = max(interests.values(), default=1)
    candidates = []
    for row in rows:
        offers = [
            slot for slot, remaining in open_slots(row, now)
            if remaining > 0 and (row['id'], slot.id) not in booked_slots
        ]
        if offers:
            candidates.append((row, offers))

    top_popularity = max((popularity.get(row['id'], 0) for row, _ in candidates), default=0) or 1
    scores = []
    for row, offers in candidates:
        category = row['profile'].get('category') or 'restaurant'
        affinity = interests[category] / top_interest
        default_offer = max(offers, key=lambda slot: (slot.discount, -slot.cutoff.timestamp()))
        alternatives = [slot for slot in offers if slot is not default_offer and time_period(slot.start.hour) in preferred_periods]
        venue_scores = []
        for offer in [default_offer, *alternatives]:
            hours_left = (offer.cutoff - now).total_seconds() / 3600
            urgency = 1.0 - min(hours_left / 48, 1.0)
            features = (affinity, offer.discount / 100, popularity.get(row['id'], 0) / top_popularity, urgency)
            score = model.score(features) if model else sum(weight * value for weight, value in zip(BASELINE_WEIGHTS, features))
            time_bonus = 0.15 * preferred_periods.get(time_period(offer.start.hour), 0) / top_period
            venue_scores.append((row['id'], category, score + time_bonus, offer.discount, features))
        scores.append(max(venue_scores, key=lambda item: item[2]))

    seen = Counter()
    items = []
    while scores and len(items) < limit:
        index = max(range(len(scores)), key=lambda i: scores[i][2] * 0.75 ** seen[scores[i][1]])
        venue_id, category, _, discount, features = scores.pop(index)
        seen[category] += 1
        items.append({'venue_id': venue_id, 'discount': discount, 'features': features})
    return {'cold_start': not interests, 'items': items}


def recommendations_router(optional_guest, guest_identity, request_guard):
    router = APIRouter(prefix='/api/v1', tags=['Recommendations'])
    model = load_model()

    def feed(request, response, guest_id, limit, track=False):
        response.headers['Cache-Control'] = 'private, no-store'
        now = datetime.now(timezone.utc)
        since = now - timedelta(days=HISTORY_DAYS)
        signals = []
        preferred_periods = Counter()
        booked_slots = set()
        with request.app.state.pool.connection() as connection:
            if guest_id:
                activity = connection.execute('''
                    SELECT COALESCE(profile->>'category', 'restaurant') AS category,
                           clicked_on, NULL::timestamptz AS booked_at, 3 AS weight
                    FROM recommendation_clicks JOIN venues ON venues.id = venue_id
                    WHERE guest_id = %s AND clicked_on >= %s
                    UNION ALL
                    SELECT COALESCE(profile->>'category', 'restaurant'), NULL, created_at, 10
                    FROM bookings JOIN venues ON venues.id = venue_id
                    WHERE guest_id = %s AND created_at >= %s AND status IN ('confirmed', 'arrived')
                ''', (guest_id, since.astimezone(BISHKEK).date(), guest_id, since)).fetchall()
                signals = [
                    (row['category'], row['booked_at'] or datetime.combine(row['clicked_on'], datetime.min.time(), BISHKEK), row['weight'])
                    for row in activity
                ]
                for event in connection.execute('''
                    SELECT kind, period, recorded_at, COALESCE(profile->>'category', 'restaurant') AS category
                    FROM recommendation_activity JOIN venues ON venues.id = venue_id
                    WHERE guest_id = %s AND event_day >= %s AND recorded_at >= %s
                ''', (guest_id, since.astimezone(BISHKEK).date(), since)).fetchall():
                    weight = MENU_WEIGHT if event['kind'] == 'menu_view' else TIME_WEIGHT
                    signals.append((event['category'], event['recorded_at'], weight))
                    if event['kind'] == 'time_select':
                        preferred_periods[event['period']] += weight * decay(now, event['recorded_at'])
                booked_slots = {
                    (row['venue_id'], row['slot_id']) for row in connection.execute('''
                        SELECT venue_id, slot_id FROM bookings
                        WHERE guest_id = %s AND visit_date >= %s AND status <> 'cancelled'
                    ''', (guest_id, now.astimezone(BISHKEK).date())).fetchall()
                }
            popularity = {
                row['venue_id']: row['total'] for row in connection.execute('''
                    SELECT venue_id, count(*) AS total FROM bookings
                    WHERE created_at >= %s AND status IN ('confirmed', 'arrived') GROUP BY venue_id
                ''', (since,)).fetchall()
            }
            rows = catalog_rows(connection)
            result = rank_venues(rows, signals, popularity, booked_slots, now, limit, model, preferred_periods)
            for position, item in enumerate(result['items'], start=1):
                features = item.pop('features')
                if track:
                    impression_id = uuid4()
                    connection.execute('''
                        INSERT INTO recommendation_impressions (id, guest_id, venue_id, position, features, model_version)
                        VALUES (%s, %s, %s, %s, %s, %s)
                    ''', (impression_id, guest_id, item['venue_id'], position, list(features),
                          f"{model.version if model else 'rules-v1'}+activity-v1"))
                    item['impression_id'] = impression_id
        return result

    @router.get('/recommendations')
    def recommendations(request: Request, response: Response, guest_id: Annotated[UUID | None, Depends(optional_guest)],
                        limit: Annotated[int, Query(ge=1, le=20)] = 6):
        return feed(request, response, guest_id, limit)

    @router.post('/recommendations/serve', dependencies=[Depends(request_guard)])
    def serve(request: Request, response: Response, guest_id: Annotated[UUID, Depends(guest_identity)]):
        return feed(request, response, guest_id, 6, track=True)

    @router.post('/recommendations/impressions/{impression_id}/shown', status_code=204, dependencies=[Depends(request_guard)])
    def record_shown(impression_id: UUID, request: Request, guest_id: Annotated[UUID, Depends(guest_identity)]):
        with request.app.state.pool.connection() as connection:
            updated = connection.execute('''
                UPDATE recommendation_impressions SET shown_at = COALESCE(shown_at, now())
                WHERE id = %s AND guest_id = %s AND served_at >= now() - make_interval(hours => %s)
            ''', (impression_id, guest_id, ATTRIBUTION_HOURS))
            if updated.rowcount == 0:
                raise HTTPException(404, 'impression_not_found')

    @router.post('/recommendations/clicks/{venue_id}', status_code=204, dependencies=[Depends(request_guard)])
    def click(venue_id: UUID, request: Request, guest_id: Annotated[UUID, Depends(guest_identity)]):
        with request.app.state.pool.connection() as connection:
            if not connection.execute('SELECT 1 FROM venues WHERE id = %s', (venue_id,)).fetchone():
                raise HTTPException(404, 'venue_not_found')
            connection.execute('''
                INSERT INTO recommendation_clicks (guest_id, venue_id, clicked_on)
                VALUES (%s, %s, %s) ON CONFLICT DO NOTHING
            ''', (guest_id, venue_id, datetime.now(BISHKEK).date()))

    @router.post('/recommendations/activity/{venue_id}', status_code=204, dependencies=[Depends(request_guard)])
    def record_activity(venue_id: UUID, event: RecommendationActivity, request: Request,
                        guest_id: Annotated[UUID, Depends(guest_identity)]):
        now = datetime.now(BISHKEK)
        with request.app.state.pool.connection() as connection:
            venue = connection.execute('SELECT menu, slots FROM venues WHERE id = %s', (venue_id,)).fetchone()
            if not venue:
                raise HTTPException(404, 'venue_not_found')
            period = 'none'
            if event.kind == 'menu_view':
                if not any(item['available'] for item in venue['menu']):
                    raise HTTPException(404, 'menu_not_available')
            else:
                raw = next((item for item in venue['slots'] if item['id'] == event.slotId), None)
                if not raw or not raw['published']:
                    raise HTTPException(404, 'slot_not_available')
                slot = Slot.model_validate(raw)
                occupied = connection.execute('''
                    SELECT count(*) AS total, COALESCE(bool_or(guest_id = %s), false) AS already_booked
                    FROM bookings WHERE venue_id = %s AND slot_id = %s AND status <> 'cancelled'
                ''', (guest_id, venue_id, slot.id)).fetchone()
                if slot.cutoff <= now or occupied['total'] >= slot.tables or occupied['already_booked']:
                    raise HTTPException(404, 'slot_not_available')
                period = time_period(slot.start.hour)
            connection.execute('''
                INSERT INTO recommendation_activity (guest_id, venue_id, kind, period, event_day)
                VALUES (%s, %s, %s, %s, %s) ON CONFLICT DO NOTHING
            ''', (guest_id, venue_id, event.kind, period, now.date()))

    return router
