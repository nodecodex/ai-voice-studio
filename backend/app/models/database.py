"""SQLAlchemy database engine, session management, and SQLite WAL configuration."""

from __future__ import annotations

from collections.abc import Generator
from typing import Any

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import Settings, get_settings


class Base(DeclarativeBase):
    pass


_engine: Engine | None = None
_session_factory: sessionmaker[Session] | None = None
_current_url: str | None = None


def _attach_sqlite_pragmas(engine: Engine) -> None:
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection: Any, _connection_record: Any) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.close()


def configure_database(database_url: str) -> Engine:
    """Configure or reconfigure the global SQLAlchemy engine (also used by isolated tests)."""
    global _engine, _session_factory, _current_url
    if _engine is not None and _current_url == database_url:
        return _engine

    if _engine is not None:
        _engine.dispose()

    connect_args = {"check_same_thread": False} if database_url.startswith("sqlite") else {}
    _engine = create_engine(database_url, connect_args=connect_args, future=True)
    if database_url.startswith("sqlite"):
        _attach_sqlite_pragmas(_engine)
    _session_factory = sessionmaker(bind=_engine, autoflush=False, autocommit=False, expire_on_commit=False)
    _current_url = database_url
    return _engine


def get_engine() -> Engine:
    if _engine is None:
        settings = get_settings()
        settings.ensure_directories()
        return configure_database(settings.resolved_database_url)
    return _engine


def get_session_factory() -> sessionmaker[Session]:
    if _session_factory is None:
        get_engine()
    assert _session_factory is not None
    return _session_factory


def init_db(settings: Settings | None = None) -> None:
    from app.models import db_models  # noqa: F401 — ensure ORM metadata is registered

    cfg = settings or get_settings()
    cfg.ensure_directories()
    engine = configure_database(cfg.resolved_database_url)
    Base.metadata.create_all(bind=engine)


def get_db() -> Generator[Session, None, None]:
    session = get_session_factory()()
    try:
        yield session
    finally:
        session.close()
