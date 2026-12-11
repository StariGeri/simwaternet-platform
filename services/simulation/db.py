import os
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from capacity import MAX_REQUESTS_IN_PROGRESS


def _build_url(url_env: str, host_env: str, port_env: str, user_env: str, password_env: str, db_env: str) -> str:
    """Return a SQLAlchemy URL from a full URL env var or from component parts."""
    raw = os.environ.get(url_env, "")
    if raw.startswith("postgresql") or raw.startswith("postgres"):
        return raw.replace("postgres://", "postgresql://", 1)
    # Fall back to building from parts
    host = os.environ[host_env]
    port = os.environ.get(port_env, "5432")
    user = os.environ[user_env]
    password = os.environ[password_env]
    db = os.environ[db_env]
    return f"postgresql://{user}:{password}@{host}:{port}/{db}"


# pool_pre_ping: a connection is tested before it is handed out. The pool
# keeps connections open between requests, and a database that restarts closes
# them all without the pool noticing. Without the test, every such dead
# connection fails one request ("server closed the connection unexpectedly")
# before it is replaced, so the service answers with errors after the database
# is already back.
#
# The size: one connection for every request that can be in progress, and no
# more. A request that was let in therefore never waits for a connection, and
# that is what keeps the service from locking up under overload (capacity.py).
# The connections are opened when first needed, so a worker, which uses this
# module too and does one thing at a time, holds one.
def _engine(*url_parts: str):
    return create_engine(
        _build_url(*url_parts),
        pool_pre_ping=True,
        pool_size=MAX_REQUESTS_IN_PROGRESS,
        max_overflow=0,
    )


postgres_engine = _engine("DATABASE_URL", "PGHOST", "PGPORT", "PGUSER", "PGPASSWORD", "PGDATABASE")
PostgresSession = sessionmaker(bind=postgres_engine)

timescale_engine = _engine(
    "TIMESCALE_URL", "TIMESCALE_HOST", "TIMESCALE_PORT", "TIMESCALE_USER", "TIMESCALE_PASSWORD", "TIMESCALE_DB"
)
TimescaleSession = sessionmaker(bind=timescale_engine)


def get_postgres_session():
    session = PostgresSession()
    try:
        yield session
    finally:
        session.close()


def get_timescale_session():
    session = TimescaleSession()
    try:
        yield session
    finally:
        session.close()
