from hashlib import sha256
from secrets import token_urlsafe
from typing import Annotated, Literal

from email_validator import validate_email
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from psycopg_pool import ConnectionPool
from pwdlib import PasswordHash
from pydantic import BaseModel, ConfigDict, SecretStr, StringConstraints, field_validator

router = APIRouter(prefix="/auth", tags=["Accounts"])
SESSION_COOKIE = "ticketing_session"
SESSION_TTL_SECONDS = 8 * 60 * 60
DEMO_ADMIN_EMAIL = "admin@example.test"
PASSWORD_HASHER = PasswordHash.recommended()
DUMMY_PASSWORD_HASH = PASSWORD_HASHER.hash(token_urlsafe(32))


class Credentials(BaseModel):
    """Accept an email address and a password from the account form."""

    model_config = ConfigDict(extra="forbid")

    email: Annotated[str, StringConstraints(strip_whitespace=True, max_length=254)]
    password: SecretStr

    @field_validator("email")
    @classmethod
    def normalize_email(cls, email: str) -> str:
        """Validate the address and normalize it for case-insensitive lookup."""
        return validate_email(email, test_environment=True).normalized.lower()


class Signup(Credentials):
    """Add a display name for a new customer account."""

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100, pattern=r"^[^\x00-\x1f\x7f]+$")]


class UserAccount(BaseModel):
    """Expose the signed-in user's identity and role to the app."""

    id: int
    name: str
    email: str
    role: Literal["customer", "admin"]


def seed_demo_admin(pool: ConnectionPool, password: str) -> None:
    """Create the configured local admin once and preserve existing accounts."""
    with pool.connection() as conn:
        existing = conn.execute("SELECT id FROM users WHERE lower(email) = %s", (DEMO_ADMIN_EMAIL,)).fetchone()
        if existing is None:
            conn.execute(
                """
                INSERT INTO users (name, email, role, password_hash)
                VALUES ('Demo Admin', %s, 'admin', %s)
                ON CONFLICT (lower(email)) DO NOTHING
                """,
                (DEMO_ADMIN_EMAIL, PASSWORD_HASHER.hash(password)),
            )


def session_key(token: str) -> str:
    """Derive the Redis lookup key for an opaque browser session token."""
    return f"session:{sha256(token.encode()).hexdigest()}"


def require_user(request: Request) -> UserAccount:
    """Resolve the session cookie and load the current account from PostgreSQL."""
    token = request.cookies.get(SESSION_COOKIE)
    user_id = request.app.state.redis.get(session_key(token)) if token else None
    if user_id is not None:
        with request.app.state.postgres.connection() as conn:
            user = conn.execute(
                "SELECT id, name, email, role FROM users WHERE id = %s AND password_hash IS NOT NULL",
                (int(user_id),),
            ).fetchone()
        if user is not None:
            return UserAccount.model_validate(user)
    raise HTTPException(status_code=401, detail="Sign in to continue.")


CurrentUser = Annotated[UserAccount, Depends(require_user)]


def require_admin(user: CurrentUser) -> UserAccount:
    """Limit admin routes to signed-in accounts with the admin role."""
    if user.role != "admin":
        raise HTTPException(status_code=403, detail="Admin access required.")
    return user


AdminUser = Annotated[UserAccount, Depends(require_admin)]

# Customer role check (5)
def require_customer(user: CurrentUser) -> UserAccount:
    """Limit customer routes to signed-in accounts with the customer role."""
    if user.role != "customer":
        raise HTTPException(status_code=403, detail="Customer access required.")
    return user


CustomerUser = Annotated[UserAccount, Depends(require_customer)]


@router.post("/signup", status_code=201, response_model=UserAccount)
def signup(account: Signup, request: Request, response: Response):
    """Create a customer with a hashed password and a unique email address."""
    password = account.password.get_secret_value()
    if not 8 <= len(password) <= 128:
        raise HTTPException(status_code=422, detail="Use a password with 8 to 128 characters.")

    password_hash = PASSWORD_HASHER.hash(password)
    with request.app.state.postgres.connection() as conn:
        user = conn.execute(
            """
            INSERT INTO users (name, email, role, password_hash)
            VALUES (%s, %s, 'customer', %s)
            ON CONFLICT (lower(email)) DO NOTHING
            RETURNING id, name, email, role
            """,
            (account.name, account.email, password_hash),
        ).fetchone()
    if user is None:
        raise HTTPException(status_code=409, detail="An account already uses this email address.")

    response.headers["Cache-Control"] = "no-store"
    return user


@router.post("/login", response_model=UserAccount)
def login(credentials: Credentials, request: Request, response: Response):
    """Verify the password and issue a Redis-backed browser session."""
    password = credentials.password.get_secret_value()
    invalid_credentials = HTTPException(status_code=401, detail="Incorrect email address or password.")
    if not 8 <= len(password) <= 128:
        raise invalid_credentials

    with request.app.state.postgres.connection() as conn:
        user = conn.execute(
            "SELECT id, name, email, role, password_hash FROM users WHERE lower(email) = %s",
            (credentials.email,),
        ).fetchone()
    password_hash = user["password_hash"] if user else None
    valid_password = PASSWORD_HASHER.verify(password, password_hash or DUMMY_PASSWORD_HASH)
    if password_hash is None or not valid_password:
        raise invalid_credentials

    redis = request.app.state.redis
    token = token_urlsafe(32)
    old_token = request.cookies.get(SESSION_COOKIE)
    with redis.pipeline() as pipe:
        if old_token:
            pipe.delete(session_key(old_token))
        pipe.set(session_key(token), user["id"], ex=SESSION_TTL_SECONDS)
        pipe.execute()

    response.headers["Cache-Control"] = "no-store"
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=SESSION_TTL_SECONDS,
        httponly=True,
        samesite="lax",
        secure=request.url.scheme == "https",
    )
    return user


@router.get("/me", response_model=UserAccount)
def me(user: CurrentUser, response: Response):
    """Return the current account so the GUI can show role-aware navigation."""
    response.headers["Cache-Control"] = "no-store"
    return user


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response):
    """Revoke the current session and clear the browser cookie."""
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        request.app.state.redis.delete(session_key(token))
    response.headers["Cache-Control"] = "no-store"
    response.delete_cookie(SESSION_COOKIE, httponly=True, samesite="lax", secure=request.url.scheme == "https")
