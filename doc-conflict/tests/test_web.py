import json

import pytest
from fastapi.testclient import TestClient

from app import web
from app.grading import load_key
from tests.test_claude import FAKE, REAL, FakeClient, sent_text

def client(pw=None):
    import base64
    h = {"Authorization": "Basic " + base64.b64encode(f"u:{pw}".encode()).decode()} if pw else {}
    return TestClient(web.app, headers=h)


OK = {"answer": "-", "answerable": True, "final_values": ["100,000원"], "conflict_noticed": False}


@pytest.fixture
def env(store, monkeypatch):
    monkeypatch.setenv("APP_PASSWORD", "pw")
    monkeypatch.setattr(web, "budget", web.CallBudget(1000))
    fake = FakeClient([])
    web.app.dependency_overrides[web.get_store] = lambda: store
    web.app.dependency_overrides[web.get_client] = lambda: fake
    yield client("pw"), store, fake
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


@pytest.mark.parametrize("method, path", [("get", "/"), ("get", "/runs/1"), ("post", "/runs"), ("post", "/runs/upload")])
def test_every_page_needs_password(env, method, path):
    http, _, fake = env
    assert getattr(client(), method)(path).status_code == 401
    r = getattr(client("wrong"), method)(path)
    assert r.status_code == 401 and "WWW-Authenticate" in r.headers and not fake.sent


def test_health_is_open_and_unset_password_fails_closed(env, monkeypatch):
    assert TestClient(web.app).get("/health").status_code == 200
    monkeypatch.delenv("APP_PASSWORD")
    assert env[0].get("/").status_code == 503


def test_claude_call_limit_returns_429_before_calling(env, monkeypatch):
    http, _, fake = env
    monkeypatch.setattr(web, "budget", web.CallBudget(2))
    url = start_sample(http, fake, [REAL])               # 1회 사용
    r = http.post(f"{url}/eval")                         # 24회가 필요해 거절
    assert r.status_code == 429 and "호출 제한" in r.text and len(fake.sent) == 1
    fake.replies.append({"conflicts": []})
    assert http.post("/runs", data={"source": "sample"}, follow_redirects=False).status_code == 303  # 남은 1회
    assert http.post("/runs", data={"source": "sample"}).status_code == 429


def md(name, size):
    return ("files", (name, b"a" * size, "text/markdown"))


@pytest.mark.parametrize("files, status", [
    ([md(f"{i}.md", 10) for i in range(web.MAX_FILES + 1)], 400),
    ([md("big.md", web.MAX_FILE_BYTES + 1)], 413),
    ([md(f"{i}.md", web.MAX_FILE_BYTES) for i in range(web.MAX_TOTAL_BYTES // web.MAX_FILE_BYTES + 1)], 413),
])
def test_upload_limits(env, files, status):
    http, _, fake = env
    r = http.post("/runs/upload", files=files)
    assert r.status_code == status and not fake.sent


def test_oversized_body_is_cut_before_parsing(env):
    http, _, fake = env
    r = http.post("/runs/upload", content=b"x" * (web.MAX_TOTAL_BYTES + 70_000),
                  headers={"content-type": "multipart/form-data; boundary=zz"})
    assert r.status_code == 413 and not fake.sent


def test_side_by_side_answers_and_evidence_from_storage_without_new_calls(env):
    http, store, fake = env
    url = start_sample(http, fake, [REAL])
    cid = store.get_run(int(url.rsplit("/", 1)[1]))["conflicts"][0]["id"]
    http.post(f"{url}/approve", data={f"c{cid}": "a"})
    before = {**OK, "answer": "승인전답변: 문서마다 다릅니다", "final_values": ["100,000원", "80,000원"], "conflict_noticed": True}
    after = {**OK, "answer": "승인후답변: 1박 100,000원까지"}
    fake.replies += [before] * 12 + [after] * 12
    http.post(f"{url}/eval")
    calls = len(fake.sent)
    page = http.get(url).text
    assert len(fake.sent) == calls                                   # 보기만 해서는 Claude를 부르지 않는다
    assert "승인전답변" in page and "승인후답변" in page and "국내 출장 숙박비는 1박에 얼마까지 나오나요?" in page
    assert "1박 80,000원까지 실비로 받을 수 있습니다." in page          # 승인 전 근거: 옛 값이 나오는 원문
    assert "최종값이 나오는 원문(코드로 찾음)" in page


def test_old_eval_without_saved_answers_still_shows_scores(env):
    http, store, fake = env
    url = start_sample(http, fake, [REAL])
    rid = int(url.rsplit("/", 1)[1])
    from app.grading import grade
    store.save_eval(rid, "before", grade({}))                         # 답변 저장 전 형식의 기록
    store.save_eval(rid, "after", grade({}))
    page = http.get(url).text
    assert "0/12" in page and "답변이 저장되기 전 기록" in page


def test_approving_a_quote_found_twice_is_refused_with_reason(env):
    http, store, fake = env
    dup = {"a": {"doc": "a.md", "quote": "사용한다"}, "b": {"doc": "b.md", "quote": "다르게 쓴다."}, "topic": "중복"}
    fake.replies.append({"conflicts": [dup]})
    files = [("files", ("a.md", "직원은 사용한다. 장비도 사용한다.".encode(), "text/markdown")),
             ("files", ("b.md", "다르게 쓴다.".encode(), "text/markdown"))]
    loc = http.post("/runs/upload", files=files, follow_redirects=False).headers["location"]
    cid = store.get_run(int(loc.rsplit("/", 1)[1]))["conflicts"][0]["id"]
    for action in ("preview", "approve"):
        r = http.post(f"{loc}/{action}", data={f"c{cid}": "b"}, follow_redirects=False)
        assert r.status_code == 400 and "2번" in r.text and "사용한다" in r.text
    assert store.get_run(int(loc.rsplit("/", 1)[1]))["conflicts"][0]["approved"] is None   # 저장 안 됨


@pytest.mark.parametrize("files, msg", [
    ([md("휴가.md", 10), md("휴가.md", 20)], "이름이 같은"),
    ([md("a/휴가.md", 10), md("b/휴가.md", 20)], "이름이 같은"),     # 폴더가 달라도 저장 이름은 같다
    ([md("휴가.md", 10)], "2개 이상"),
])
def test_upload_with_duplicate_names_or_one_doc_is_refused_before_claude(env, files, msg):
    http, _, fake = env
    r = http.post("/runs/upload", files=files)
    assert r.status_code == 400 and msg in r.text and not fake.sent and not web.budget.calls
