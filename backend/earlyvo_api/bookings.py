from datetime import date, datetime, time, timedelta
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import Field, StringConstraints, field_validator

from .catalog import BISHKEK, Fields, Phone, ShortText, Slot, check_phone
from .recommendation_model import ATTRIBUTION_HOURS


class Offer(Fields):
    date: date
    time: Annotated[str, StringConstraints(pattern=r'^(?:[01]\d|2[0-3]):[0-5]\d$')]
    duration: int = Field(ge=15, le=360)
    discount: int = Field(ge=1, le=100)
    terms: Annotated[str, StringConstraints(min_length=1, max_length=240)]


class Reservation(Fields):
    venueId: UUID
    slotId: ShortText
    requestId: UUID
    name: ShortText
    phone: Phone
    guests: int = Field(ge=1, le=50, strict=True)
    offer: Offer
    impressionId: UUID | None = None
    validate_phone = field_validator('phone')(check_phone)


class StatusChange(Fields):
    status: Literal['cancelled', 'arrived', 'noShow']
    reason: Annotated[str, StringConstraints(strip_whitespace=True, max_length=240)] = ''


def booking_offer(row):
    return Offer(
        date=row['visit_date'], time=row['visit_time'].strftime('%H:%M'),
        duration=row['duration'], discount=row['discount'], terms=row['terms'],
    )


def guest_booking(row):
    return {
        **booking_offer(row).model_dump(), 'id': row['id'], 'venueId': row['venue_id'],
        'venueName': row['venue_name'], 'address': row['address'], 'guests': row['guests'],
        'status': row['status'], 'createdAt': row['created_at'], 'cancellationReason': row['cancellation_reason'],
    }


def partner_booking(row):
    return {
        **booking_offer(row).model_dump(), 'id': row['id'], 'slotId': row['slot_id'], 'guest': row['guest_name'],
        'phone': row['phone'], 'party': row['guests'], 'status': row['status'],
        'cancellationReason': row['cancellation_reason'],
    }


def replay_booking(row, data: Reservation):
    if (
        row['venue_id'], row['slot_id'], row['guest_name'], row['phone'], row['guests'], booking_offer(row),
    ) != (data.venueId, data.slotId, data.name, data.phone, data.guests, data.offer):
        raise HTTPException(409, 'booking_request_conflict')
    return guest_booking(row)


def update_status(connection, row, status: str, reason: str = ''):
    if row['status'] == status:
        return row
    now = datetime.now(BISHKEK)
    visit = datetime.combine(row['visit_date'], row['visit_time'], BISHKEK)
    if row['status'] != 'confirmed' or (
        (status == 'cancelled' and now >= visit)
        or (status == 'arrived' and now < visit)
        or (status == 'noShow' and now < visit + timedelta(minutes=row['duration']))
    ):
        raise HTTPException(409, 'booking_status_conflict')
    return connection.execute('''
        UPDATE bookings SET status = %s, cancellation_reason = %s, status_changed_at = now() WHERE id = %s RETURNING *
    ''', (status, reason or None, row['id'])).fetchone()


def bookings_router(guest_identity, partner_identity, request_guard) -> APIRouter:
    router = APIRouter(prefix='/api/v1', tags=['Bookings'])
    mutations = [Depends(request_guard)]

    @router.get('/guests/bookings')
    def guest_bookings(request: Request, response: Response, guest_id: UUID = Depends(guest_identity)):
        response.headers['Cache-Control'] = 'no-store'
        with request.app.state.pool.connection() as connection:
            rows = connection.execute('''
                SELECT * FROM bookings WHERE guest_id = %s ORDER BY visit_date, visit_time, id
            ''', (guest_id,)).fetchall()
        return [guest_booking(row) for row in rows]

    @router.post('/guests/bookings', status_code=201, dependencies=mutations)
    def create_booking(data: Reservation, request: Request, response: Response, guest_id: UUID = Depends(guest_identity)):
        response.headers['Cache-Control'] = 'no-store'
        with request.app.state.pool.connection() as connection:
            # Workspace updates and booking writes share this lock.
            venue = connection.execute('SELECT profile, slots FROM venues WHERE id = %s FOR UPDATE', (data.venueId,)).fetchone()
            existing = connection.execute('''
                SELECT * FROM bookings WHERE guest_id = %s AND request_id = %s
            ''', (guest_id, data.requestId)).fetchone()
            if existing:
                return replay_booking(existing, data)
            raw_slot = next((item for item in venue['slots'] if item['id'] == data.slotId), None) if venue else None
            if not raw_slot:
                raise HTTPException(404, 'slot_not_found')
            slot = Slot.model_validate(raw_slot)
            if not slot.published or slot.cutoff <= datetime.now(BISHKEK):
                raise HTTPException(409, 'slot_closed')
            if data.offer != Offer(**slot.model_dump(include={'date', 'time', 'duration', 'discount', 'terms'})):
                raise HTTPException(409, 'slot_changed')
            if not slot.minGuests <= data.guests <= slot.maxGuests:
                raise HTTPException(422, 'party_size_outside_offer')
            reserved = connection.execute('''
                SELECT count(*) AS tables, bool_or(guest_id = %s) AS already_booked
                FROM bookings WHERE venue_id = %s AND slot_id = %s AND status <> 'cancelled'
            ''', (guest_id, data.venueId, data.slotId)).fetchone()
            if reserved['already_booked']:
                raise HTTPException(409, 'already_booked')
            if reserved['tables'] >= slot.tables:
                raise HTTPException(409, 'slot_full')
            saved = connection.execute('''
                WITH attributed AS (
                    UPDATE recommendation_impressions SET shown_at = COALESCE(shown_at, now())
                    WHERE id = %s AND guest_id = %s AND venue_id = %s
                    AND COALESCE(shown_at, served_at) BETWEEN now() - make_interval(hours => %s) AND now()
                    RETURNING id
                )
                INSERT INTO bookings (id, guest_id, venue_id, request_id, slot_id, visit_date, visit_time,
                                      duration, venue_name, address, guest_name, phone, guests, discount, terms, recommendation_impression_id)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                        (SELECT id FROM attributed))
                ON CONFLICT (guest_id, request_id) DO NOTHING RETURNING *
            ''', (data.impressionId, guest_id, data.venueId, ATTRIBUTION_HOURS,
                  uuid4(), guest_id, data.venueId, data.requestId, data.slotId, slot.date,
                  time.fromisoformat(slot.time), slot.duration, venue['profile']['name'], venue['profile']['address'],
                  data.name, data.phone, data.guests, slot.discount, slot.terms)).fetchone()
            if saved is None:
                existing = connection.execute('''
                    SELECT * FROM bookings WHERE guest_id = %s AND request_id = %s
                ''', (guest_id, data.requestId)).fetchone()
                return replay_booking(existing, data)
        return guest_booking(saved)

    @router.post('/guests/bookings/{booking_id}/cancel', dependencies=mutations)
    def cancel_guest_booking(booking_id: UUID, request: Request, response: Response, guest_id: UUID = Depends(guest_identity)):
        response.headers['Cache-Control'] = 'no-store'
        with request.app.state.pool.connection() as connection:
            venue = connection.execute('''
                SELECT v.id FROM venues v JOIN bookings b ON b.venue_id = v.id
                WHERE b.id = %s AND b.guest_id = %s FOR UPDATE OF v
            ''', (booking_id, guest_id)).fetchone()
            if not venue:
                raise HTTPException(404, 'booking_not_found')
            row = connection.execute('SELECT * FROM bookings WHERE id = %s', (booking_id,)).fetchone()
            return guest_booking(update_status(connection, row, 'cancelled'))

    @router.get('/partners/bookings')
    def partner_bookings(request: Request, response: Response, partner_id: UUID = Depends(partner_identity)):
        response.headers['Cache-Control'] = 'no-store'
        with request.app.state.pool.connection() as connection:
            rows = connection.execute('''
                SELECT b.* FROM bookings b JOIN venues v ON v.id = b.venue_id
                WHERE v.partner_id = %s ORDER BY b.visit_date, b.visit_time, b.id
            ''', (partner_id,)).fetchall()
        return [partner_booking(row) for row in rows]

    @router.patch('/partners/bookings/{booking_id}', dependencies=mutations)
    def change_partner_booking(booking_id: UUID, data: StatusChange, request: Request, response: Response,
                               partner_id: UUID = Depends(partner_identity)):
        response.headers['Cache-Control'] = 'no-store'
        if data.status == 'cancelled' and not data.reason:
            raise HTTPException(422, 'cancellation_reason_required')
        with request.app.state.pool.connection() as connection:
            venue = connection.execute('''
                SELECT v.id FROM venues v JOIN bookings b ON b.venue_id = v.id
                WHERE b.id = %s AND v.partner_id = %s FOR UPDATE OF v
            ''', (booking_id, partner_id)).fetchone()
            if not venue:
                raise HTTPException(404, 'booking_not_found')
            row = connection.execute('SELECT * FROM bookings WHERE id = %s', (booking_id,)).fetchone()
            return partner_booking(update_status(connection, row, data.status, data.reason if data.status == 'cancelled' else ''))

    return router
