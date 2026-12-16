"""업로드·미리보기·승인이 서버 전체를 멈추지 않는지, 동시 요청에서도 호출 제한 숫자가 맞는지 본다."""
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import httpx
import pytest

from app import web
from tests.test_claude import FakeClient
from tests.test_web import env  # noqa: F401 (env는 fixture)

DOCS = [("files", ("a.md", "휴가는 5일".encode(), "text/markdown")),
        ("files", ("b.md", "휴가는 7일".encode(), "text/markdown"))]
C = {"a": {"doc": "a.md", "quote": "휴가는 5일"}, "b": {"doc": "b.md", "quote": "휴가는 7일"}, "topic": "휴가"}


class Gate:
    """막힌 동안 들어온 호출을 알리고, 풀릴 때까지 기다린다."""
    def __init__(self):
        self.entered, self.release = threading.Event(), threading.Event()

    def wait(self):
        self.entered.set()
        assert self.release.wait(10)


@pytest.fixture
def live(env):
    """실제 uvicorn 서버(이벤트 루프 1개)를 띄운다. TestClient로는 동시 요청을 재현할 수 없다."""
    import socket
    import uvicorn
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    server = uvicorn.Server(uvicorn.Config(web.app, log_level="warning"))
    t = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
    t.start()
    while not server.started:
        time.sleep(0.01)
    http = httpx.Client(base_url=f"http://127.0.0.1:{sock.getsockname()[1]}", auth=("u", "pw"), timeout=10)
    yield http, env[1], env[2]
    http.close()
    server.should_exit = True
    t.join(5)


@pytest.mark.parametrize("action", ["upload", "preview", "approve"])
def test_slow_claude_or_db_call_does_not_freeze_the_server(live, action, monkeypatch):
    http, store, fake = live
    gate = Gate()
    fake.replies.append({"conflicts": [C]})
    if action == "upload":
        create = fake.messages.create
        monkeypatch.setattr(fake.messages, "create", lambda **kw: (gate.wait(), create(**kw))[1])
        slow = lambda: http.post("/runs/upload", files=DOCS)
    else:
        loc = http.post("/runs/upload", files=DOCS).headers["location"]
        cid = store.get_run(int(loc.rsplit("/", 1)[1]))["conflicts"][0]["id"]
        get_run = store.get_run
        monkeypatch.setattr(store, "get_run", lambda rid: (gate.wait(), get_run(rid))[1])
        slow = lambda: http.post(f"{loc}/{action}", data={f"c{cid}": "a"})
    with ThreadPoolExecutor(1) as pool:
        pending = pool.submit(slow)
        try:
            assert gate.entered.wait(5), "느린 호출에 도달하지 못함"
            # 이벤트 루프가 막혀 있으면 /health도 답하지 못한다
            assert httpx.get(str(http.base_url).rstrip("/") + "/health", timeout=2).status_code == 200
        finally:
            gate.release.set()
        assert pending.result().status_code < 500


def test_db_connection_has_timeout(monkeypatch):
    import psycopg
    seen = {}

    def fake_connect(url, **kw):
        seen.update(kw)
        raise psycopg.OperationalError("연결 안 함")
    monkeypatch.setattr(psycopg, "connect", fake_connect)
    from app.store import PgStore
    with pytest.raises(psycopg.OperationalError):
        PgStore("postgresql://x/y")
    assert 0 < seen.get("connect_timeout", 0) <= 30


def test_call_limit_is_exact_under_concurrent_requests(live, monkeypatch):
    _, _, fake = live
    monkeypatch.setattr(web, "budget", web.CallBudget(5))
    fake.replies += [{"conflicts": []}] * 20
    http = live[0]
    with ThreadPoolExecutor(20) as pool:
        codes = list(pool.map(lambda _: http.post("/runs", data={"source": "sample"}).status_code, range(20)))
    assert codes.count(303) == 5 and codes.count(429) == 15 and len(fake.sent) == 5
