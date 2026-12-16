import json

import pytest
from fastapi.testclient import TestClient

from app import web
from app.grading import load_key
from app.store import MemoryStore
from tests.test_claude import FAKE, REAL, FakeClient, sent_text

OK = {"answer": "-", "answerable": True, "final_values": ["100,000원"], "conflict_noticed": False}


@pytest.fixture
def env():
    store, fake = MemoryStore(), FakeClient([])
    web.app.dependency_overrides[web.get_store] = lambda: store
    web.app.dependency_overrides[web.get_client] = lambda: fake
    yield TestClient(web.app), store, fake
    web.app.dependency_overrides.clear()


def start_sample(http, fake, conflicts):
    fake.replies.append({"conflicts": conflicts})
    r = http.post("/runs", data={"source": "sample"}, follow_redirects=False)
    assert r.status_code == 303
    return r.headers["location"]


def test_index_offers_sample_and_upload_with_busy_indicator(env):
    http, _, _ = env
    page = http.get("/").text
    assert "샘플 불러오기" in page and 'type="file"' in page and "처리 중" in page


def test_sample_flow_detect_preview_approve_eval(env):
    http, store, fake = env
    url = start_sample(http, fake, [REAL, FAKE])
    page = http.get(url).text
    assert "1박 100,000원 한도에서" in page and "1박 120,000원" not in page   # 인용 검사에서 버린 충돌은 안 보임
    assert "인용 검사로 버린 충돌 1건" in page
    assert "심어둔 6건 중 1건" in page                                        # 고정 샘플이면 탐지 점수
    run = store.get_run(int(url.rsplit("/", 1)[1]))
    cid = run["conflicts"][0]["id"]

    pre = http.post(f"{url}/preview", data={f"c{cid}": "a"}).text
    assert "승인하면 챗봇 입력에서 빠지는 문장" in pre and "1박 80,000원까지 실비로 받을 수 있습니다." in pre
    assert store.get_run(run["id"])["conflicts"][0]["approved"] is None      # 미리보기만으로는 바뀌지 않음

    assert http.post(f"{url}/approve", data={f"c{cid}": "a"}, follow_redirects=False).status_code == 303
    assert store.get_run(run["id"])["conflicts"][0]["approved"] == "a"
    assert "1박 80,000원까지" in store.get_run(run["id"])["docs"]["총무팀_FAQ.md"]  # 원본은 그대로

    fake.replies += [OK] * 24
    assert http.post(f"{url}/eval", follow_redirects=False).status_code == 303
    assert "1박 80,000원까지" not in json.dumps(fake.sent[-12:], ensure_ascii=False)
    assert "1박 80,000원까지" in json.dumps(fake.sent[-24:-12], ensure_ascii=False)
    page = http.get(url).text
    assert "승인 전" in page and "승인 후" in page and "1/12" in page and "알리지 않은 오답" in page


def test_upload_runs_detection_but_not_eval(env):
    http, store, fake = env
    fake.replies.append({"conflicts": []})
    files = [("files", ("a.md", "# A\n휴가는 5일".encode(), "text/markdown")),
             ("files", ("b.txt", "휴가는 7일".encode(), "text/plain"))]
    r = http.post("/runs/upload", files=files, follow_redirects=False)
    assert r.status_code == 303
    run = store.get_run(int(r.headers["location"].rsplit("/", 1)[1]))
    assert run["source"] == "upload" and set(run["docs"]) == {"a.md", "b.txt"}
    assert "휴가는 5일" in sent_text(fake)
    page = http.get(r.headers["location"]).text
    assert "전후 평가 실행" not in page
    r = http.post(f"/runs/{run['id']}/eval")
    assert r.status_code == 400 and "고정 샘플에서만" in r.text


@pytest.mark.parametrize("name, body, msg", [
    ("x.pdf", b"%PDF", ".md 또는 .txt"),
    ("x.md", "한글".encode("euc-kr"), "UTF-8"),
])
def test_upload_rejects_bad_files_with_message(env, name, body, msg):
    http, _, fake = env
    r = http.post("/runs/upload", files=[("files", (name, body, "application/octet-stream"))])
    assert r.status_code == 400 and msg in r.text and not fake.sent


def test_claude_error_is_shown(env):
    http, _, fake = env
    fake.replies.append("refusal")
    r = http.post("/runs", data={"source": "sample"})
    assert r.status_code == 502 and "Claude" in r.text


def test_unknown_run_is_404(env):
    assert env[0].get("/runs/999").status_code == 404
