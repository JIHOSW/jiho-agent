"""리뷰 수정 전후로, 샘플을 승인한 뒤 평가용 AI에 들어가는 내용이 글자 하나까지 같은지 본다."""
import hashlib
import json

from app.grading import load_key
from tests.test_web import OK, env, start_sample  # noqa: F401 (env는 fixture)

PLANTED = [dict(k["conflict"], topic=k["id"]) for k in load_key() if "conflict" in k]
# 승인 전: 리뷰 수정 전 코드(37f78df)에서 잰 값. v2에서도 같아야 승인 전 점수를 v1과 비교할 수 있다
BEFORE_SHA256 = "2cc3443841007de234e10921275738a5ec4786f17a92e6d7fb9b38beaca03c96"
# 승인 후: v2는 지운 자리에 표기를 넣으므로 일부러 바꾼 값(v1은 f60a47bd...e81e2)
AFTER_SHA256 = "45b7c8f79909dce7fa95ac13456d15a32f5184ceea1c2e7070ee64573765e3eb"


def _sha(sent):
    return hashlib.sha256(json.dumps([{k: s[k] for k in ("system", "messages")} for s in sent],
                                     ensure_ascii=False).encode()).hexdigest()


def test_sample_eval_input_is_unchanged(env):
    http, store, fake = env
    loc = start_sample(http, fake, PLANTED)
    run = store.get_run(int(loc.rsplit("/", 1)[1]))
    correct = {k["id"]: k["conflict"]["correct"] for k in load_key() if "conflict" in k}
    choices = {f"c{c['id']}": correct[c["topic"]] for c in run["conflicts"]}
    assert http.post(f"{loc}/approve", data=choices, follow_redirects=False).status_code == 303
    fake.replies += [OK] * 24
    assert http.post(f"{loc}/eval", follow_redirects=False).status_code == 303
    before, after = fake.sent[-24:-12], fake.sent[-12:]
    assert "1박 80,000원까지" in json.dumps(before, ensure_ascii=False) and "1박 80,000원까지" not in json.dumps(after, ensure_ascii=False)
    assert (_sha(before), _sha(after)) == (BEFORE_SHA256, AFTER_SHA256)
