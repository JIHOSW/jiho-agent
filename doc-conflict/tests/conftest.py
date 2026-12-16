import os
from urllib.parse import urlparse

import pytest

from app.store import MemoryStore

PG_URL = os.environ.get("TEST_DATABASE_URL")


def require_test_db(url):
    """운영 DB 주소를 실수로 넣어도 건드리지 않도록 DB 이름을 본다."""
    name = urlparse(url).path.lstrip("/")
    if "test" not in name.lower():
        raise pytest.UsageError(f"TEST_DATABASE_URL의 DB 이름 {name!r}에 test가 없어 표를 지우지 않고 중단합니다.")


def reset_test_db(store, url):
    require_test_db(url)
    store.reset()


@pytest.fixture(params=["memory", "postgres"])
def store(request):
    if request.param == "memory":
        yield MemoryStore()
        return
    if not PG_URL:
        pytest.skip("TEST_DATABASE_URL이 없어 Postgres 테스트를 건너뜀")
    from app.store import PgStore
    require_test_db(PG_URL)  # 연결해서 표를 만들기 전에 막는다
    s = PgStore(PG_URL)
    reset_test_db(s, PG_URL)  # 테스트 DB만: 표를 지우고 다시 만든다
    yield s
