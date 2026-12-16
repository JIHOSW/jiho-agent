import os

import pytest

from app.store import MemoryStore

PG_URL = os.environ.get("TEST_DATABASE_URL")


@pytest.fixture(params=["memory", "postgres"])
def store(request):
    if request.param == "memory":
        yield MemoryStore()
        return
    if not PG_URL:
        pytest.skip("TEST_DATABASE_URL이 없어 Postgres 테스트를 건너뜀")
    from app.store import PgStore
    s = PgStore(PG_URL)
    s.reset()  # 테스트 DB만: 표를 지우고 다시 만든다
    yield s
