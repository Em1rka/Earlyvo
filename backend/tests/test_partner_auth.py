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
        assert public['slots'] == [offer]
        assert register(visitor, 'another@example.com').status_code == 201
        assert visitor.get(path).json() is None
        assert visitor.put(path, headers=HEADERS, json=saved.json()).status_code == 409
        assert partner.get(path).json() == saved.json()
        assert partner.put(path, headers=HEADERS, json={**saved.json(), 'slots': [{**offer, 'published': False}]}).status_code == 200
        assert visitor.get(public_path).json()[0]['slots'] == []
