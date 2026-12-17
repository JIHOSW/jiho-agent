"""잘못 승인했을 때 한 번에 모든 충돌을 보류로 되돌린다."""
import json

from tests.test_claude import REAL
from tests.test_web import OK, env, start_sample  # noqa: F401 (env는 fixture)


def test_revert_button_appears_only_after_approval(env):
    http, store, fake = env
    url = start_sample(http, fake, [REAL])
    assert "되돌리기" not in http.get(url).text
    cid = store.get_run(int(url.rsplit("/", 1)[1]))["conflicts"][0]["id"]
    http.post(f"{url}/approve", data={f"c{cid}": "a"})
    assert f'formaction="{url}/revert"' in http.get(url).text


def test_revert_sets_all_conflicts_back_to_pending_and_chatbot_gets_originals(env):
    http, store, fake = env
    url = start_sample(http, fake, [REAL])
    rid = int(url.rsplit("/", 1)[1])
    cid = store.get_run(rid)["conflicts"][0]["id"]
    http.post(f"{url}/approve", data={f"c{cid}": "a"})
    assert store.get_run(rid)["conflicts"][0]["approved"] == "a"

    r = http.post(f"{url}/revert", follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == url
    run = store.get_run(rid)
    assert all(c["approved"] is None for c in run["conflicts"])
    assert "승인됨" not in http.get(url).text

    # 되돌린 뒤 평가하면 승인 전·후 입력이 같다(원본 그대로)
    fake.replies += [OK] * 24
    http.post(f"{url}/eval")
    assert json.dumps(fake.sent[-24:-12], ensure_ascii=False) == json.dumps(fake.sent[-12:], ensure_ascii=False)


def test_revert_keeps_saved_eval_results(env):
    http, store, fake = env
    url = start_sample(http, fake, [REAL])
    rid = int(url.rsplit("/", 1)[1])
    cid = store.get_run(rid)["conflicts"][0]["id"]
    http.post(f"{url}/approve", data={f"c{cid}": "a"})
    fake.replies += [OK] * 24
    http.post(f"{url}/eval")
    evals = store.get_run(rid)["evals"]
    http.post(f"{url}/revert")
    assert store.get_run(rid)["evals"] == evals   # 기존 측정 기록은 지우지 않는다
