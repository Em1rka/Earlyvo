import os
from contextlib import asynccontextmanager
from hashlib import sha256
from secrets import token_urlsafe
from time import monotonic
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from psycopg import Connection
from psycopg.conninfo import conninfo_to_dict
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
from pwdlib import PasswordHash
from pydantic import BaseModel, EmailStr, Field, SecretStr, field_validator

from .catalog import catalog_router
from .bookings import bookings_router
from .recommendations import recommendations_router

SESSION_SECONDS = 7 * 24 * 60 * 60
password_hash = PasswordHash.recommended()
dummy_hash = password_hash.hash(token_urlsafe(32))


class Login(BaseModel):
    email: EmailStr = Field(max_length=254)
    password: SecretStr = Field(min_length=8, max_length=128)

    @field_validator('email', mode='before')
    @classmethod
    def normalize_email(cls, value):
        return value.strip().lower() if isinstance(value, str) else value


class Registration(Login):
    name: str = Field(min_length=1, max_length=80)

    @field_validator('name', mode='before')
    @classmethod
    def strip_name(cls, value):
        return value.strip() if isinstance(value, str) else value


class Account(BaseModel):
    id: UUID
    email: str
    name: str


def require_request_header(x_earlyvo_request: Annotated[str | None, Header()] = None):
    # Browser cross-origin requests cannot send this header without an allowed CORS preflight.
    if x_earlyvo_request != '1':
        raise HTTPException(403, 'request_not_allowed')


def auth_throttle(enabled: bool):
    window = -1
    requests = 0
    by_address: dict[str, int] = {}

    async def limit(request: Request):
        nonlocal window, requests
        if not enabled:
            return
        minute = int(monotonic() // 60)
        if minute != window:
            window = minute
            requests = 0
            by_address.clear()
        address = request.client.host if request.client else ''
        count = by_address.get(address, 0)
        if count >= 20 or requests >= 120:
            raise HTTPException(429, 'too_many_attempts', headers={'Retry-After': '60', 'Cache-Control': 'no-store'})
        by_address[address] = count + 1
        requests += 1

    return limit


def token_digest(token: str | None) -> bytes | None:
    if token and len(token) == 43 and token.isascii():
        return sha256(token.encode()).digest()
    return None


def session_account(request: Request, role: str, cookie_name: str) -> dict:
    digest = token_digest(request.cookies.get(cookie_name))
    if digest:
        with request.app.state.pool.connection() as connection:
            account = connection.execute('''
                SELECT a.id, a.email, a.name FROM auth_sessions s JOIN accounts a ON a.id = s.account_id
                WHERE s.token_hash = %s AND s.expires_at > now() AND a.role = %s
            ''', (digest, role)).fetchone()
        if account:
            return account
    raise HTTPException(401, 'not_authenticated', headers={'Cache-Control': 'no-store'})


def auth_router(role: Literal['partner', 'guest'], secure: bool, limit) -> APIRouter:
    cookie_name = f'{"__Host-" if secure else ""}earlyvo_{role}'
    auth = APIRouter(prefix=f'/api/v1/{role}s/auth', tags=[f'{role.title()} auth'])
    mutations = [Depends(require_request_header)]

    def revoke_session(connection: Connection, digest: bytes) -> None:
        connection.execute('''
            DELETE FROM auth_sessions s USING accounts a
            WHERE s.account_id = a.id AND s.token_hash = %s AND a.role = %s
        ''', (digest, role))

    def start_session(connection: Connection, account_id: UUID, request: Request) -> str:
        previous = token_digest(request.cookies.get(cookie_name))
        if previous:
            revoke_session(connection, previous)
        token = token_urlsafe(32)
        connection.execute('''
            INSERT INTO auth_sessions (token_hash, account_id, expires_at)
            VALUES (%s, %s, now() + %s * interval '1 second')
        ''', (token_digest(token), account_id, SESSION_SECONDS))
        return token

    def set_session(response: Response, token: str) -> None:
        response.headers['Cache-Control'] = 'no-store'
        response.set_cookie(cookie_name, token, max_age=SESSION_SECONDS, path='/', httponly=True, secure=secure, samesite='lax')

    @auth.post('/register', response_model=Account, status_code=201, dependencies=[*mutations, Depends(limit)])
    def register(data: Registration, request: Request, response: Response):
        verifier = password_hash.hash(data.password.get_secret_value())
        with request.app.state.pool.connection() as connection:
            account = connection.execute('''
                INSERT INTO accounts (id, email, name, password_hash, role) VALUES (%s, %s, %s, %s, %s)
                ON CONFLICT (role, email) DO NOTHING RETURNING id, email, name
            ''', (uuid4(), data.email, data.name, verifier, role)).fetchone()
            if account is None:
                raise HTTPException(409, 'email_already_registered', headers={'Cache-Control': 'no-store'})
            token = start_session(connection, account['id'], request)
        set_session(response, token)
        return account

    @auth.post('/login', response_model=Account, dependencies=[*mutations, Depends(limit)])
    def login(data: Login, request: Request, response: Response):
        with request.app.state.pool.connection() as connection:
            account = connection.execute('''
                SELECT id, email, name, password_hash FROM accounts WHERE email = %s AND role = %s
            ''', (data.email, role)).fetchone()
        valid = password_hash.verify(data.password.get_secret_value(), account['password_hash'] if account else dummy_hash)
        if not valid or account is None:
            raise HTTPException(401, 'invalid_credentials', headers={'Cache-Control': 'no-store'})
        with request.app.state.pool.connection() as connection:
            token = start_session(connection, account['id'], request)
        set_session(response, token)
        return account

    @auth.get('/me', response_model=Account)
    def me(request: Request, response: Response):
        response.headers['Cache-Control'] = 'no-store'
        return session_account(request, role, cookie_name)

    @auth.post('/logout', status_code=204, dependencies=mutations)
    def logout(request: Request):
        digest = token_digest(request.cookies.get(cookie_name))
        if digest:
            with request.app.state.pool.connection() as connection:
                revoke_session(connection, digest)
        response = Response(status_code=204, headers={'Cache-Control': 'no-store'})
        response.delete_cookie(cookie_name, path='/', secure=secure, httponly=True, samesite='lax')
        return response

    return auth


def create_app(dsn: str | None = None, *, secure_cookies: bool | None = None) -> FastAPI:
    secure = secure_cookies if secure_cookies is not None else os.getenv('EARLYVO_SECURE_COOKIES', 'true').lower() != 'false'

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        database_url = dsn or os.environ['DATABASE_URL']
        options = conninfo_to_dict(database_url).get('options', '')
        pool = ConnectionPool(database_url, min_size=1, max_size=5, timeout=5, open=False,
                              kwargs={'row_factory': dict_row, 'connect_timeout': 5, 'options': f'{options} -c statement_timeout=5000'.strip()})
        try:
            pool.open(wait=True, timeout=10)
            app.state.pool = pool
            yield
        finally:
            pool.close()

    app = FastAPI(title='EarlyVo API', lifespan=lifespan)

    @app.exception_handler(RequestValidationError)
    async def invalid_input(_request: Request, _error: RequestValidationError):
        return JSONResponse({'detail': 'invalid_input'}, status_code=422, headers={'Cache-Control': 'no-store'})

    @app.get('/api/health')
    def health(request: Request):
        with request.app.state.pool.connection() as connection:
            connection.execute('SELECT 1 FROM bookings LIMIT 1')
            connection.execute('SELECT 1 FROM recommendation_impressions LIMIT 1')
        return {'status': 'ok'}

    def partner_identity(request: Request) -> UUID:
        return session_account(request, 'partner', '__Host-earlyvo_partner' if secure else 'earlyvo_partner')['id']

    def guest_identity(request: Request) -> UUID:
        return session_account(request, 'guest', '__Host-earlyvo_guest' if secure else 'earlyvo_guest')['id']

    def optional_guest(request: Request) -> UUID | None:
        try:
            return guest_identity(request)
        except HTTPException as error:
            if error.status_code != 401:
                raise
            return None

    limit = auth_throttle(os.getenv('EARLYVO_AUTH_THROTTLE') == 'true')
    app.include_router(auth_router('partner', secure, limit))
    app.include_router(auth_router('guest', secure, limit))
    app.include_router(catalog_router(partner_identity, require_request_header))
    app.include_router(bookings_router(guest_identity, partner_identity, require_request_header))
    app.include_router(recommendations_router(optional_guest, guest_identity, require_request_header))
    return app


app = create_app()
