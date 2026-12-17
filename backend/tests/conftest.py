import socket

import pytest


def _online() -> bool:
    try:
        socket.create_connection(("api.open-meteo.com", 443), timeout=3).close()
        return True
    except OSError:
        return False


ONLINE = _online()


def pytest_collection_modifyitems(config, items):
    if ONLINE:
        return
    skip = pytest.mark.skip(reason="no network")
    for item in items:
        if "live" in item.keywords:
            item.add_marker(skip)


@pytest.fixture
def tmp_data_dir(tmp_path, monkeypatch):
    """Point sqlite/chroma/checkpoints at a temp folder."""
    from app.config import get_settings

    monkeypatch.setenv("MUSAFIR_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("USE_N8N", "false")
    monkeypatch.setenv("N8N_TRIP_WEBHOOK", "")
    monkeypatch.setenv("N8N_NOTIFY_WEBHOOK", "")
    get_settings.cache_clear()
    yield tmp_path
    get_settings.cache_clear()


@pytest.fixture(autouse=True)
def no_hotel_lookups(monkeypatch):
    monkeypatch.setattr("app.tools.hotels.find_hotels", lambda area, limit=3: [])
