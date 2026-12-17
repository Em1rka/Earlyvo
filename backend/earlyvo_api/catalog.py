from datetime import date as calendar_date, datetime, time, timedelta
from typing import Annotated, Literal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
BISHKEK = ZoneInfo('Asia/Bishkek')
Phone = Annotated[str, StringConstraints(strip_whitespace=True, min_length=7, max_length=30, pattern=r'^[+0-9().\s-]+$')]


def check_phone(phone: str) -> str:
    if not 7 <= sum('0' <= char <= '9' for char in phone) <= 15:
        raise ValueError('Phone must contain 7–15 digits')
    return phone


class Fields(BaseModel):
    model_config = ConfigDict(extra='forbid')


class Profile(Fields):
    name: ShortText
    address: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
    hours: ShortText
    phone: Phone
    description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=600)]
    category: Literal['coffee', 'restaurant', 'asian_food'] | None = None

    validate_phone = field_validator('phone')(check_phone)


class MenuItem(Fields):
    id: ShortText
    name: ShortText
    category: ShortText
    price: Annotated[int, Field(ge=1, le=1_000_000, strict=True)]
    available: bool


class Slot(Fields):
    id: ShortText
    date: calendar_date = Field(ge=calendar_date(2000, 1, 1), le=calendar_date(9998, 12, 31))
    time: Annotated[str, StringConstraints(pattern=r'^(?:[01]\d|2[0-3]):[0-5]\d$')]
    duration: int = Field(ge=15, le=360)
    minGuests: int = Field(ge=1, le=50)
    maxGuests: int = Field(ge=1, le=50)
    tables: int = Field(ge=1, le=100)
    deadlineHours: int = Field(ge=1, le=336)
    discount: int = Field(ge=1, le=100)
    terms: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)]
    published: bool

    @property
    def start(self) -> datetime:
        return datetime.combine(self.date, time.fromisoformat(self.time), BISHKEK)

    @property
    def cutoff(self) -> datetime:
        return self.start - timedelta(hours=self.deadlineHours)


class Workspace(Fields):
    profile: Profile
    menu: list[MenuItem] = Field(max_length=300)
    slots: list[Slot] = Field(max_length=500)
    revision: int = Field(ge=0)

    @model_validator(mode='after')
    def validate_offers(self):
        if len({slot.id for slot in self.slots}) != len(self.slots) or len({item.id for item in self.menu}) != len(self.menu):
            raise ValueError('Duplicate item IDs')
        previous_end = None
        for slot in sorted(self.slots, key=lambda item: item.start):
            end = slot.start + timedelta(minutes=slot.duration)
            if slot.minGuests > slot.maxGuests or end > datetime.combine(slot.date + timedelta(days=1), time.min, BISHKEK):
                raise ValueError('Invalid slot duration or party size')
            if previous_end and slot.start < previous_end:
                raise ValueError('Overlapping slots')
            previous_end = end
        return self


def catalog_rows(connection):
    return connection.execute('''
        SELECT venues.id, profile, menu, slots, COALESCE(availability.reserved, '{}') AS reserved
        FROM venues LEFT JOIN (
            SELECT venue_id, jsonb_object_agg(slot_id, reserved) AS reserved
            FROM (SELECT venue_id, slot_id, count(*) AS reserved FROM bookings
                  WHERE status <> 'cancelled' GROUP BY venue_id, slot_id) AS occupied
            GROUP BY venue_id
        ) AS availability ON availability.venue_id = venues.id
        ORDER BY profile->>'name', venues.id
    ''').fetchall()


def open_slots(row, now):
    for item in row['slots']:
        if item['published']:
            slot = Slot.model_validate(item)
            if slot.cutoff > now:
                yield slot, slot.tables - row['reserved'].get(slot.id, 0)


def catalog_router(partner_identity, request_guard) -> APIRouter:
    router = APIRouter(prefix='/api/v1', tags=['Venues'])

    @router.get('/partners/venue', response_model=Workspace | None, response_model_exclude_none=True)
    def get_venue(request: Request, response: Response, account_id: UUID = Depends(partner_identity)):
        response.headers['Cache-Control'] = 'no-store'
        with request.app.state.pool.connection() as connection:
            return connection.execute('SELECT profile, menu, slots, revision FROM venues WHERE partner_id = %s', (account_id,)).fetchone()

    @router.put('/partners/venue', response_model=Workspace, response_model_exclude_none=True, dependencies=[Depends(request_guard)])
    def save_venue(data: Workspace, request: Request, response: Response, account_id: UUID = Depends(partner_identity)):
        response.headers['Cache-Control'] = 'no-store'
        values = data.model_dump(mode='json', exclude_none=True)
        with request.app.state.pool.connection() as connection:
            current = connection.execute('SELECT id, profile, revision, slots FROM venues WHERE partner_id = %s FOR UPDATE', (account_id,)).fetchone()
            if (current['revision'] if current else 0) != data.revision:
                raise HTTPException(409, 'venue_conflict')
            previous_times = {
                (slot['id'], slot['date'], slot['time'], slot['deadlineHours'])
                for slot in current['slots'] if slot['published']
            } if current else set()
            now = datetime.now(BISHKEK)
            if any(
                slot.published and slot.cutoff <= now
                and (slot.id, slot.date.isoformat(), slot.time, slot.deadlineHours) not in previous_times
                for slot in data.slots
            ):
                raise HTTPException(422, 'offer_deadline_passed')
            if current and 'category' not in data.profile.model_fields_set and current['profile'].get('category'):
                values['profile']['category'] = current['profile']['category']
            profile, menu, slots = (Jsonb(values[key]) for key in ('profile', 'menu', 'slots'))
            if current:
                occupied = connection.execute('''
                    SELECT slot_id, count(*) AS reserved FROM bookings
                    WHERE venue_id = %s AND status <> 'cancelled' GROUP BY slot_id
                ''', (current['id'],)).fetchall()
                old_slots = {slot['id']: Slot.model_validate(slot) for slot in current['slots']}
                new_slots = {slot.id: slot for slot in data.slots}
                for row in occupied:
                    before = old_slots[row['slot_id']]
                    after = new_slots.get(row['slot_id'])
                    if not after or after.start != before.start or after.duration != before.duration or after.tables < row['reserved']:
                        raise HTTPException(409, 'slot_has_bookings')
                saved = connection.execute('''
                    UPDATE venues SET profile = %s, menu = %s, slots = %s, revision = revision + 1
                    WHERE partner_id = %s RETURNING profile, menu, slots, revision
                ''', (profile, menu, slots, account_id)).fetchone()
            else:
                saved = connection.execute('''
                    INSERT INTO venues (id, partner_id, profile, menu, slots) VALUES (%s, %s, %s, %s, %s)
                    ON CONFLICT (partner_id) DO NOTHING RETURNING profile, menu, slots, revision
                ''', (uuid4(), account_id, profile, menu, slots)).fetchone()
            if saved is None:
                raise HTTPException(409, 'venue_conflict')
        return saved

    @router.get('/venues')
    def list_venues(request: Request, response: Response):
        response.headers['Cache-Control'] = 'no-store'
        response.headers['X-Earlyvo-Activity'] = '1'
        with request.app.state.pool.connection() as connection:
            rows = catalog_rows(connection)
        now = datetime.now(BISHKEK)
        return [
            {
                'id': row['id'],
                **{key: row['profile'][key] for key in ('name', 'address', 'hours', 'description')},
                'menu': [
                    {key: item[key] for key in ('id', 'name', 'category', 'price')}
                    for item in row['menu'] if item['available']
                ],
                'slots': [
                    {**slot.model_dump(mode='json'), 'remaining': remaining}
                    for slot, remaining in open_slots(row, now)
                ],
            }
            for row in rows
        ]

    return router
