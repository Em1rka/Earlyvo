import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from hashlib import sha256
from pathlib import Path
from secrets import token_urlsafe
from uuid import uuid4

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg import sql
from psycopg.conninfo import make_conninfo

from earlyvo_api.main import create_app, password_hash
from earlyvo_api.catalog import BISHKEK
from earlyvo_api.migrate import migrate
from earlyvo_api.train_recommendations import real_examples


AUTH = '/api/v1/partners/auth'
HEADERS = {'X-Earlyvo-Request': '1'}
PASSWORD = 'local-partner-test-41'


@pytest.fixture
def empty_database():
    dsn = os.environ.get('TEST_DATABASE_URL')
    if not dsn:
        pytest.skip('Set TEST_DATABASE_URL to a disposable PostgreSQL database')
    schema = f'earlyvo_test_{uuid4().hex}'
    with psycopg.connect(dsn, autocommit=True) as connection:
        connection.execute(sql.SQL('CREATE SCHEMA {}').format(sql.Identifier(schema)))
        try:
            yield make_conninfo(dsn, options=f'-csearch_path={schema}')
        finally:
            connection.execute(sql.SQL('DROP SCHEMA {} CASCADE').format(sql.Identifier(schema)))


@pytest.fixture
def database(empty_database):
    migrate(empty_database)
    migrate(empty_database)
    return empty_database


def register(client, email='partner@example.com'):
    return client.post(f'{AUTH}/register', headers=HEADERS, json={'name': ' Partner ', 'email': email, 'password': PASSWORD})


def test_registration_persists_password_hash_and_reusable_session(database):
    app = create_app(database, secure_cookies=True)
    with TestClient(app, base_url='https://partner.example.com') as client:
        assert client.get('/api/health').json() == {'status': 'ok'}
        assert client.get(f'{AUTH}/me').status_code == 401
        created = register(client, ' PARTNER@EXAMPLE.COM ')
        assert created.status_code == 201
        account = created.json()
        assert account == {'id': account['id'], 'email': 'partner@example.com', 'name': 'Partner'}
        assert created.headers['cache-control'] == 'no-store'
        cookie = created.headers['set-cookie'].lower()
        assert cookie.startswith('__host-earlyvo_partner=')
        assert all(flag in cookie for flag in ('httponly', 'secure', 'samesite=lax', 'path=/'))
        token = client.cookies.get('__Host-earlyvo_partner')
        assert client.get(f'{AUTH}/me').json() == account
        assert register(client).status_code == 409
        with psycopg.connect(database) as connection:
            row = connection.execute('SELECT password_hash, role FROM accounts').fetchone()
            assert row[0].startswith('$argon2id$') and PASSWORD not in row[0]
            assert row[1] == 'partner'
            assert connection.execute('SELECT token_hash FROM auth_sessions').fetchone()[0] == sha256(token.encode()).digest()

    with TestClient(create_app(database), base_url='https://partner.example.com') as restarted:
        restarted.cookies.set('__Host-earlyvo_partner', token)
        assert restarted.get(f'{AUTH}/me').json() == account
        logged_in = restarted.post(f'{AUTH}/login', headers=HEADERS, json={'email': account['email'], 'password': PASSWORD})
        assert logged_in.status_code == 200
        new_token = logged_in.cookies.get('__Host-earlyvo_partner')
        assert new_token != token
        assert restarted.post(f'{AUTH}/logout', headers=HEADERS).status_code == 204
        assert restarted.get(f'{AUTH}/me').status_code == 401
        for revoked in (token, new_token):
            restarted.cookies.set('__Host-earlyvo_partner', revoked)
            assert restarted.get(f'{AUTH}/me').status_code == 401


def test_rejects_forged_requests_failed_login_and_expired_sessions(database):
    with TestClient(create_app(database, secure_cookies=False)) as client:
        assert client.post(f'{AUTH}/register', json={'name': 'Partner', 'email': 'partner@example.com', 'password': PASSWORD}).status_code == 403
        invalid = client.post(f'{AUTH}/register', headers=HEADERS, json={'name': ' ', 'email': 'bad', 'password': 'Secret'})
        assert invalid.status_code == 422 and invalid.json() == {'detail': 'invalid_input'}
        assert register(client).status_code == 201
        assert client.post(f'{AUTH}/logout').status_code == 403
        for email in ('partner@example.com', 'absent@example.com'):
            wrong = client.post(f'{AUTH}/login', headers=HEADERS, json={'email': email, 'password': 'invalid-password'})
            assert wrong.status_code == 401 and wrong.json() == {'detail': 'invalid_credentials'}
            assert 'set-cookie' not in wrong.headers
        with psycopg.connect(database) as connection:
            connection.execute("UPDATE auth_sessions SET expires_at = now() - interval '1 second'")
        assert client.get(f'{AUTH}/me').status_code == 401


def test_production_auth_limit_is_shared_across_roles(database, monkeypatch):
    monkeypatch.setenv('EARLYVO_AUTH_THROTTLE', 'true')
    clock = 120
    monkeypatch.setattr('earlyvo_api.main.monotonic', lambda: clock)
    with TestClient(create_app(database)) as client:
        for _ in range(20):
            assert client.post(f'{AUTH}/login', headers=HEADERS, json={}).status_code == 422
        blocked = client.post('/api/v1/guests/auth/register', headers=HEADERS, json={})
        assert blocked.status_code == 429
        assert blocked.headers['retry-after'] == '60'
        assert client.get('/api/health').status_code == 200
        clock += 60
        assert client.post(f'{AUTH}/login', headers=HEADERS, json={}).status_code == 422


def test_duplicate_registration_is_atomic(database):
    with TestClient(create_app(database, secure_cookies=False)) as client:
        with ThreadPoolExecutor(max_workers=2) as workers:
            statuses = list(workers.map(lambda _: register(client).status_code, range(2)))
        assert sorted(statuses) == [201, 409]
        with psycopg.connect(database) as connection:
            assert connection.execute('SELECT count(*) FROM accounts').fetchone()[0] == 1
            assert connection.execute('SELECT count(*) FROM auth_sessions').fetchone()[0] == 1


def test_guest_account_and_session_cannot_open_partner_access(database):
    guest_id = uuid4()
    guest_token = token_urlsafe(32)
    with psycopg.connect(database) as connection:
        connection.execute('''
            INSERT INTO accounts (id, email, name, password_hash, role) VALUES (%s, %s, %s, %s, 'guest')
        ''', (guest_id, 'guest@example.com', 'Guest', password_hash.hash(PASSWORD)))
        connection.execute('''
            INSERT INTO auth_sessions (token_hash, account_id, expires_at) VALUES (%s, %s, now() + interval '1 hour')
        ''', (sha256(guest_token.encode()).digest(), guest_id))
    with TestClient(create_app(database, secure_cookies=False)) as client:
        client.cookies.set('earlyvo_partner', guest_token)
        assert client.get(f'{AUTH}/me').status_code == 401
        result = client.post(f'{AUTH}/login', headers=HEADERS, json={'email': 'guest@example.com', 'password': PASSWORD})
        assert result.status_code == 401


def test_guest_and_partner_can_share_email_without_sharing_access(database):
    guest_auth = '/api/v1/guests/auth'
    guest_password = 'local-guest-test-42'
    with TestClient(create_app(database, secure_cookies=False)) as client:
        partner = register(client).json()
        guest = client.post(f'{guest_auth}/register', headers=HEADERS, json={
            'email': partner['email'], 'password': guest_password, 'name': 'Guest',
        })
        assert guest.status_code == 201
        assert guest.json()['id'] != partner['id']
        assert client.get(f'{guest_auth}/me').json() == guest.json()
        assert client.get(f'{AUTH}/me').json() == partner
        assert client.post(f'{guest_auth}/login', headers=HEADERS, json={
            'email': partner['email'], 'password': PASSWORD,
        }).status_code == 401
        assert client.post(f'{guest_auth}/logout', headers=HEADERS).status_code == 204
        assert client.get(f'{guest_auth}/me').status_code == 401
        assert client.get(f'{AUTH}/me').json() == partner
        assert client.post(f'{guest_auth}/login', headers=HEADERS, json={
            'email': partner['email'], 'password': guest_password,
        }).json() == guest.json()


def test_upgrade_preserves_existing_partner_session(empty_database):
    account_id = uuid4()
    token = token_urlsafe(32)
    original = Path(__file__).resolve().parents[1] / 'migrations' / '001_accounts.sql'
    with psycopg.connect(empty_database) as connection:
        connection.execute(original.read_text(encoding='utf-8'))
        connection.execute('CREATE TABLE schema_migrations (version text PRIMARY KEY)')
        connection.execute('INSERT INTO schema_migrations (version) VALUES (%s)', (original.name,))
        connection.execute('''
            INSERT INTO accounts (id, email, name, password_hash, role) VALUES (%s, %s, %s, %s, 'partner')
        ''', (account_id, 'partner@example.com', 'Partner', password_hash.hash(PASSWORD)))
        connection.execute('''
            INSERT INTO auth_sessions (token_hash, account_id, expires_at) VALUES (%s, %s, now() + interval '1 hour')
        ''', (sha256(token.encode()).digest(), account_id))
    migrate(empty_database)
    with TestClient(create_app(empty_database, secure_cookies=False)) as client:
        client.cookies.set('earlyvo_partner', token)
        assert client.get(f'{AUTH}/me').json() == {'id': str(account_id), 'email': 'partner@example.com', 'name': 'Partner'}


def test_workspace_is_private_and_catalog_filters_offers(database):
    path = '/api/v1/partners/venue'
    public_path = '/api/v1/venues'
    tomorrow = (datetime.now(BISHKEK).date() + timedelta(days=2)).isoformat()
    offer = {
        'id': 'early', 'date': tomorrow, 'time': '14:00', 'duration': 90, 'minGuests': 1,
        'maxGuests': 6, 'tables': 4, 'deadlineHours': 12, 'discount': 20,
        'terms': 'Food menu only', 'published': True,
    }
    workspace = {
        'profile': {'name': 'Bishkek Café', 'address': 'Chuy Avenue', 'hours': '09:00–21:00',
                    'phone': '+996 555 123 456', 'description': 'Coffee and lunch'},
        'menu': [{'id': 'coffee', 'name': 'Coffee', 'category': 'Drinks', 'price': 180, 'available': True},
                 {'id': 'tea', 'name': 'Tea', 'category': 'Drinks', 'price': 120, 'available': False}],
        'slots': [offer, {**offer, 'id': 'private', 'time': '16:00', 'published': False}],
        'revision': 0,
    }
    with TestClient(create_app(database, secure_cookies=False)) as partner, TestClient(create_app(database, secure_cookies=False)) as visitor:
        assert visitor.get(public_path).json() == []
        assert visitor.get(path).status_code == 401
        assert visitor.put(path, headers=HEADERS, json=workspace).status_code == 401
        assert register(partner).status_code == 201
        assert partner.get(path).json() is None
        assert partner.put(path, json=workspace).status_code == 403
        invalid_phone = {**workspace, 'profile': {**workspace['profile'], 'phone': '-------'}}
        assert partner.put(path, headers=HEADERS, json=invalid_phone).status_code == 422
        assert partner.put(path, headers=HEADERS, json={**workspace, 'slots': [offer, {**offer, 'id': 'overlap'}]}).status_code == 422
        assert partner.put(path, headers=HEADERS, json={**workspace, 'slots': [{**offer, 'date': '2020-01-01'}]}).status_code == 422
        saved = partner.put(path, headers=HEADERS, json=workspace)
        assert saved.status_code == 200, saved.json()
        assert saved.json() == {**workspace, 'revision': 1}
        assert partner.put(path, headers=HEADERS, json=workspace).status_code == 409
        public, = visitor.get(public_path).json()
        assert set(public) == {'id', 'name', 'address', 'hours', 'description', 'menu', 'slots'}
        assert public['menu'] == [{'id': 'coffee', 'name': 'Coffee', 'category': 'Drinks', 'price': 180}]
        assert public['slots'] == [{**offer, 'remaining': offer['tables']}]
        assert register(visitor, 'another@example.com').status_code == 201
        assert visitor.get(path).json() is None
        assert visitor.put(path, headers=HEADERS, json=saved.json()).status_code == 409
        assert partner.get(path).json() == saved.json()
        assert partner.put(path, headers=HEADERS, json={**saved.json(), 'slots': [{**offer, 'published': False}]}).status_code == 200
        assert visitor.get(public_path).json()[0]['slots'] == []


def test_booking_capacity_retries_ownership_and_cancellation(database):
    guest_path = '/api/v1/guests/bookings'
    partner_path = '/api/v1/partners/bookings'
    venue_path = '/api/v1/partners/venue'
    public_path = '/api/v1/venues'
    offer = {'date': (datetime.now(BISHKEK).date() + timedelta(days=2)).isoformat(), 'time': '17:00',
             'duration': 90, 'discount': 25, 'terms': 'Food menu only'}
    slot = {**offer, 'id': 'last-table', 'minGuests': 1, 'maxGuests': 6, 'tables': 1,
            'deadlineHours': 12, 'published': True}
    workspace = {
        'profile': {'name': 'Bishkek Café', 'address': 'Chuy Avenue', 'hours': '09:00–21:00',
                    'phone': '+996 555 123 456', 'description': 'Coffee and lunch'},
        'menu': [], 'slots': [slot], 'revision': 0,
    }
    with (
        TestClient(create_app(database, secure_cookies=False)) as owner,
        TestClient(create_app(database, secure_cookies=False)) as other,
        TestClient(create_app(database, secure_cookies=False)) as first,
        TestClient(create_app(database, secure_cookies=False)) as second,
    ):
        assert register(owner).status_code == 201
        assert register(other, 'other@example.com').status_code == 201
        saved = owner.put(venue_path, headers=HEADERS, json=workspace).json()
        venue, = owner.get(public_path).json()
        for index, guest in enumerate((first, second)):
            assert guest.post('/api/v1/guests/auth/register', headers=HEADERS, json={
                'email': f'guest{index}@example.com', 'password': PASSWORD, 'name': f'Guest {index}',
            }).status_code == 201
        request = {'venueId': venue['id'], 'slotId': slot['id'], 'requestId': str(uuid4()),
                   'name': 'Guest', 'phone': '+996 700 222 333', 'guests': 2, 'offer': offer}
        assert first.post(guest_path, json=request).status_code == 403
        assert owner.post(guest_path, headers=HEADERS, json=request).status_code == 401
        assert first.get(partner_path).status_code == 401
        assert first.post(guest_path, headers=HEADERS, json={**request, 'offer': {**offer, 'discount': 20}}).json() == {'detail': 'slot_changed'}
        with ThreadPoolExecutor(max_workers=2) as workers:
            results = list(workers.map(lambda client: client.post(guest_path, headers=HEADERS, json=request), (first, second)))
        assert sorted(result.status_code for result in results) == [201, 409]
        winner, loser, confirmation = (first, second, results[0]) if results[0].status_code == 201 else (second, first, results[1])
        assert next(result for result in results if result.status_code == 409).json() == {'detail': 'slot_full'}
        booking_id = confirmation.json()['id']
        assert winner.get('/api/v1/recommendations').json() == {'cold_start': False, 'items': []}
        assert winner.post(guest_path, headers=HEADERS, json=request).json() == confirmation.json()
        assert winner.post(guest_path, headers=HEADERS, json={**request, 'guests': 3}).json() == {'detail': 'booking_request_conflict'}
        assert winner.post(guest_path, headers=HEADERS, json={**request, 'requestId': str(uuid4())}).json() == {'detail': 'already_booked'}
        assert loser.get(guest_path).json() == []
        assert other.get(partner_path).json() == []
        owned, = owner.get(partner_path).json()
        assert owned['id'] == booking_id and owned['phone'] == request['phone'] and owned['party'] == 2
        assert 'phone' not in confirmation.json()
        assert owner.get(public_path).json()[0]['slots'][0]['remaining'] == 0
        expanded = owner.put(venue_path, headers=HEADERS, json={**saved, 'slots': [{**slot, 'tables': 2}]})
        assert expanded.status_code == 200
        assert owner.get(public_path).json()[0]['slots'][0]['remaining'] == 1
        assert winner.get('/api/v1/recommendations').json()['items'] == []
        assert loser.get('/api/v1/recommendations').json()['items'] == [{'venue_id': venue['id'], 'discount': 25}]
        alternate = {**slot, 'id': 'alternate', 'time': '20:00', 'discount': 15}
        added = owner.put(venue_path, headers=HEADERS, json={**expanded.json(), 'slots': [{**slot, 'tables': 2}, alternate]})
        assert added.status_code == 200
        assert winner.get('/api/v1/recommendations').json()['items'] == [{'venue_id': venue['id'], 'discount': 15}]
        saved = owner.put(venue_path, headers=HEADERS, json={**added.json(), 'slots': [slot]}).json()
        assert owner.put(venue_path, headers=HEADERS, json={**saved, 'slots': [{**slot, 'time': '18:00'}]}).json() == {'detail': 'slot_has_bookings'}
        assert owner.put(venue_path, headers=HEADERS, json={**saved, 'slots': []}).json() == {'detail': 'slot_has_bookings'}
        closed = owner.put(venue_path, headers=HEADERS, json={**saved, 'slots': [{**slot, 'published': False}]})
        assert closed.status_code == 200
        assert loser.post(guest_path, headers=HEADERS, json=request).json() == {'detail': 'slot_closed'}
        assert winner.post(guest_path, headers=HEADERS, json=request).json() == confirmation.json()
        assert owner.put(venue_path, headers=HEADERS, json={**closed.json(), 'slots': [slot]}).status_code == 200
        assert loser.post(f'{guest_path}/{booking_id}/cancel', headers=HEADERS).status_code == 404
        assert other.patch(f'{partner_path}/{booking_id}', headers=HEADERS, json={'status': 'arrived'}).status_code == 404
        assert owner.patch(f'{partner_path}/{booking_id}', headers=HEADERS, json={'status': 'arrived'}).status_code == 409
        partner_cancel = owner.patch(f'{partner_path}/{booking_id}', headers=HEADERS, json={'status': 'cancelled', 'reason': 'Schedule change'})
        assert partner_cancel.status_code == 200
        cancelled, = winner.get(guest_path).json()
        assert cancelled['status'] == 'cancelled' and cancelled['cancellationReason'] == 'Schedule change'
        assert winner.post(guest_path, headers=HEADERS, json=request).json()['status'] == 'cancelled'
        assert owner.get(public_path).json()[0]['slots'][0]['remaining'] == 1
        replacement = loser.post(guest_path, headers=HEADERS, json=request)
        assert replacement.status_code == 201
        replaced_id = replacement.json()['id']
        assert loser.post(f'{guest_path}/{replaced_id}/cancel', headers=HEADERS).json()['status'] == 'cancelled'
        assert owner.get(public_path).json()[0]['slots'][0]['remaining'] == 1

        current = owner.get(venue_path).json()
        with ThreadPoolExecutor(max_workers=2) as workers:
            removing = workers.submit(owner.put, venue_path, headers=HEADERS, json={**current, 'slots': []})
            booking = workers.submit(loser.post, guest_path, headers=HEADERS, json={**request, 'requestId': str(uuid4())})
            assert (removing.result().status_code, booking.result().status_code) in {(200, 404), (409, 201)}


def test_recommendations_rank_available_venues_and_isolate_clicks(database):
    recommendations = '/api/v1/recommendations'
    profile = {'name': 'Café', 'address': 'Chuy Avenue', 'hours': '09:00–21:00',
               'phone': '+996 555 123 456', 'description': 'Coffee and lunch'}
    date = (datetime.now(BISHKEK).date() + timedelta(days=3)).isoformat()
    slot = {'id': 'first', 'date': date, 'time': '14:00', 'duration': 60, 'minGuests': 1,
            'maxGuests': 4, 'tables': 2, 'deadlineHours': 12, 'discount': 10,
            'terms': 'Food menu only', 'published': True}
    with (
        TestClient(create_app(database, secure_cookies=False)) as owner,
        TestClient(create_app(database, secure_cookies=False)) as guest,
        TestClient(create_app(database, secure_cookies=False)) as visitor,
    ):
        for index, (category, discount, published) in enumerate([
            ('coffee', 10, True), ('restaurant', 50, True), ('coffee', 90, False),
        ]):
            assert register(owner, f'owner{index}@example.com').status_code == 201
            workspace = {'profile': {**profile, 'name': f'Venue {index}', 'category': category},
                         'slots': [{**slot, 'discount': discount, 'published': published}], 'menu': [], 'revision': 0}
            assert owner.put('/api/v1/partners/venue', headers=HEADERS, json=workspace).status_code == 200
            assert owner.post(f'{AUTH}/logout', headers=HEADERS).status_code == 204
        coffee, restaurant, _ = [venue['id'] for venue in visitor.get('/api/v1/venues').json()]
        coffee_offer = {'venue_id': coffee, 'discount': 10}
        restaurant_offer = {'venue_id': restaurant, 'discount': 50}
        cold = {'cold_start': True, 'items': [restaurant_offer, coffee_offer]}
        assert visitor.get(recommendations).json() == cold
        assert visitor.get(f'{recommendations}?limit=1').json()['items'] == [restaurant_offer]
        assert visitor.post(f'{recommendations}/clicks/{coffee}', headers=HEADERS).status_code == 401
        assert guest.post('/api/v1/guests/auth/register', headers=HEADERS,
                          json={'name': 'Guest', 'email': 'guest@example.com', 'password': PASSWORD}).status_code == 201
        assert guest.post(f'{recommendations}/clicks/{coffee}').status_code == 403
        for _ in range(2):
            assert guest.post(f'{recommendations}/clicks/{coffee}', headers=HEADERS).status_code == 204
        with psycopg.connect(database) as connection:
            assert connection.execute('SELECT count(*) FROM recommendation_clicks').fetchone()[0] == 1
        response = guest.get(recommendations)
        assert response.headers['cache-control'] == 'private, no-store'
        assert response.json() == {'cold_start': False, 'items': [coffee_offer, restaurant_offer]}
        assert visitor.get(recommendations).json() == cold
        served = guest.post(f'{recommendations}/serve', headers=HEADERS)
        assert served.status_code == 200
        impression = served.json()['items'][0]['impression_id']
        shown_path = f'{recommendations}/impressions/{impression}/shown'
        assert visitor.post(shown_path, headers=HEADERS).status_code == 401
        assert visitor.post('/api/v1/guests/auth/register', headers=HEADERS,
                            json={'name': 'Another guest', 'email': 'another@example.com', 'password': PASSWORD}).status_code == 201
        assert visitor.post(shown_path, headers=HEADERS).status_code == 404
        reservation = {'venueId': coffee, 'slotId': slot['id'], 'requestId': str(uuid4()),
                       'name': 'Guest', 'phone': '+996 700 222 333', 'guests': 2, 'impressionId': impression,
                       'offer': {key: slot[key] for key in ('date', 'time', 'duration', 'discount', 'terms')}}
        assert visitor.post('/api/v1/guests/bookings', headers=HEADERS, json=reservation).status_code == 201
        reservation['requestId'] = str(uuid4())
        assert guest.post('/api/v1/guests/bookings', headers=HEADERS, json=reservation).status_code == 201
        with psycopg.connect(database) as connection:
            shown_at = connection.execute('SELECT shown_at FROM recommendation_impressions WHERE id = %s', (impression,)).fetchone()[0]
            assert shown_at is not None
        for _ in range(2):
            assert guest.post(shown_path, headers=HEADERS).status_code == 204
        with psycopg.connect(database) as connection:
            assert connection.execute('SELECT shown_at FROM recommendation_impressions WHERE id = %s', (impression,)).fetchone()[0] == shown_at
            assert connection.execute('SELECT count(*) FROM bookings WHERE recommendation_impression_id = %s', (impression,)).fetchone()[0] == 1
            connection.execute('''
                UPDATE recommendation_impressions
                SET served_at = now() - interval '10 days',
                    shown_at = CASE WHEN id = %s THEN now() - interval '10 days' END
            ''', (impression,))
            connection.execute('''
                UPDATE bookings SET created_at = now() - interval '10 days' + interval '15 minutes', visit_date = current_date - 8
                WHERE recommendation_impression_id = %s
            ''', (impression,))
        _, validation = real_examples(database)
        assert len(validation) == 1 and validation[0][1] == 1


def test_recommendations_use_menu_and_selected_time(database):
    path = '/api/v1/recommendations'
    venue_path = '/api/v1/partners/venue'
    date = (datetime.now(BISHKEK).date() + timedelta(days=4)).isoformat()
    profile = {'address': 'Chuy Avenue', 'hours': '08:00–22:00',
               'phone': '+996 555 123 456', 'description': 'Coffee and lunch'}
    slot = {'id': 'offer', 'date': date, 'duration': 60, 'minGuests': 1,
            'maxGuests': 4, 'tables': 2, 'deadlineHours': 12, 'terms': 'Menu offer', 'published': True}
    with (
        TestClient(create_app(database, secure_cookies=False)) as owner,
        TestClient(create_app(database, secure_cookies=False)) as guest,
        TestClient(create_app(database, secure_cookies=False)) as visitor,
    ):
        for index, (category, time, discount) in enumerate([
            ('coffee', '10:00', 10), ('coffee', '19:00', 35), ('restaurant', '18:00', 60),
        ]):
            assert register(owner, f'activity-owner{index}@example.com').status_code == 201
            workspace = {
                'profile': {**profile, 'name': f'Activity Venue {index}', 'category': category},
                'slots': [{**slot, 'time': time, 'discount': discount}],
                'menu': [{'id': 'coffee', 'name': 'Coffee', 'category': 'Drinks', 'price': 180, 'available': True}],
                'revision': 0,
            }
            assert owner.put(venue_path, headers=HEADERS, json=workspace).status_code == 200
            assert owner.post(f'{AUTH}/logout', headers=HEADERS).status_code == 204
        catalog = visitor.get('/api/v1/venues')
        assert catalog.headers['x-earlyvo-activity'] == '1'
        morning, evening, restaurant = [row['id'] for row in catalog.json()]
        assert visitor.get(path).json()['items'][0]['venue_id'] == restaurant
        activity = f'{path}/activity/{morning}'
        assert visitor.post(activity, headers=HEADERS, json={'kind': 'menu_view'}).status_code == 401
        assert guest.post('/api/v1/guests/auth/register', headers=HEADERS,
                          json={'name': 'Guest', 'email': 'activity-guest@example.com', 'password': PASSWORD}).status_code == 201
        assert guest.post(activity, json={'kind': 'menu_view'}).status_code == 403
        assert guest.post(activity, headers=HEADERS, json={'kind': 'time_select'}).status_code == 422
        assert guest.post(activity, headers=HEADERS, json={'kind': 'time_select', 'slotId': 'unknown'}).status_code == 404
        for _ in range(2):
            assert guest.post(activity, headers=HEADERS, json={'kind': 'menu_view'}).status_code == 204
        result = guest.get(path).json()
        assert result['cold_start'] is False
        assert result['items'][0]['venue_id'] == evening
        for _ in range(2):
            assert guest.post(activity, headers=HEADERS, json={'kind': 'time_select', 'slotId': 'offer'}).status_code == 204
        assert guest.get(path).json()['items'][0] == {'venue_id': morning, 'discount': 10}
        assert visitor.get(path).json()['items'][0]['venue_id'] == restaurant
        with psycopg.connect(database) as connection:
            assert connection.execute('SELECT kind, period FROM recommendation_activity ORDER BY kind').fetchall() == [
                ('menu_view', 'none'), ('time_select', 'morning'),
            ]
