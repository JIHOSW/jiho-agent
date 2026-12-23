import json

from app import measure
from tests.test_claude import DOCS, FakeClient
from app.grading import load_key


def test_measure_runs_detect_once_and_3_evals_each_and_saves_file(tmp_path):
    planted = [k["conflict"] for k in load_key() if "conflict" in k]
    ok = {"answer": "-", "answerable": True, "final_values": ["1일"], "conflict_noticed": False}
    c = FakeClient([{"conflicts": planted}] + [ok] * 72)
    path = measure.measure(c, out_dir=tmp_path, runs=3)
    assert len(c.sent) == 1 + 12 * 3 * 2
    data = json.loads(path.read_text(encoding="utf-8"))
    assert data["detection"]["found"] == 6 and data["detection"]["false"] == 0
    assert len(data["before"]) == 3 and len(data["after"]) == 3
    assert {"grade", "answers"} <= set(data["after"][0]) and "passed" in data
    # 승인 후 요청에는 승인되지 않은 쪽 문장이 없다
    after_reqs = json.dumps(c.sent[1 + 36:], ensure_ascii=False)
    assert "1박 80,000원까지" not in after_reqs and "1박 80,000원까지" in json.dumps(c.sent[1:37], ensure_ascii=False)
    assert set(DOCS) == set(data["docs"])
