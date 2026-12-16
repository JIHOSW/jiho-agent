import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from app import claude
from app.approval import apply_approvals

ROOT = Path(__file__).resolve().parent.parent
DOCS = {p.name: p.read_text(encoding="utf-8") for p in sorted((ROOT / "samples").glob("*.md"))}


class FakeClient:
    """실제 API 대신 미리 정한 응답을 돌려주고, 보낸 요청을 모두 기록한다."""

    def __init__(self, replies):
        self.replies, self.sent = list(replies), []
        self.messages = SimpleNamespace(create=self._create)

    def _create(self, **kwargs):
        self.sent.append(kwargs)
        r = self.replies.pop(0)
        if r == "refusal":
            return SimpleNamespace(stop_reason="refusal", content=[])
        return SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(type="text", text=json.dumps(r, ensure_ascii=False))])


def sent_text(client):
    return json.dumps([{k: v for k, v in s.items() if k in ("system", "messages")} for s in client.sent], ensure_ascii=False)


REAL = {"a": {"doc": "여비규정.md", "quote": "국내 출장 숙박비는 1박 100,000원 한도에서 실비로 지급한다."},
        "b": {"doc": "총무팀_FAQ.md", "quote": "국내 출장 숙박비는 1박 80,000원까지 실비로 받을 수 있습니다."}, "topic": "숙박비"}
FAKE = {"a": {"doc": "여비규정.md", "quote": "국내 출장 숙박비는 1박 120,000원 한도에서 실비로 지급한다."},
        "b": {"doc": "총무팀_FAQ.md", "quote": "국내 출장 숙박비는 1박 80,000원까지 실비로 받을 수 있습니다."}, "topic": "숙박비"}


def test_detect_keeps_only_conflicts_with_real_quotes():
    c = FakeClient([{"conflicts": [REAL, FAKE]}])
    kept, dropped = claude.detect_conflicts(c, DOCS)
    assert kept == [REAL] and dropped == 1
    req = c.sent[0]
    assert req["output_config"]["format"]["type"] == "json_schema"
    assert all(name in sent_text(c) and text.strip() in sent_text(c).replace("\\n", "\n") for name, text in DOCS.items())


def test_answer_question_returns_structured_answer():
    reply = {"answer": "1박 100,000원까지입니다.", "answerable": True, "final_values": ["100,000원"], "conflict_noticed": False}
    assert claude.answer_question(FakeClient([reply]), DOCS, "숙박비?") == reply


def test_refusal_is_an_error_not_an_empty_result():
    with pytest.raises(claude.ClaudeError):
        claude.detect_conflicts(FakeClient(["refusal"]), DOCS)


def test_run_eval_asks_12_fixed_questions_and_never_sends_the_answer_key():
    ok = {"answer": "-", "answerable": True, "final_values": ["1일"], "conflict_noticed": False}
    c = FakeClient(["refusal"] + [ok] * 11)
    out = claude.run_eval(c, DOCS)
    assert len(c.sent) == 12 and set(out) == {f"C{i}" for i in range(1, 7)} | {"U1", "U2", "U3", "U4", "N1", "N2"}
    assert "refusal" in out["C1"]["error"]             # 거절은 오류로 기록하고 나머지는 계속
    key = json.loads((ROOT / "eval" / "answers.json").read_text(encoding="utf-8"))
    text = sent_text(c)
    assert key["note"] not in text and all(a.get("reason", "@@") not in text for a in key["answers"])
    assert "answers.json" not in Path(claude.__file__).read_text(encoding="utf-8")


def test_after_approval_chatbot_never_sees_the_rejected_quote():
    ok = {"answer": "-", "answerable": True, "final_values": ["100,000원"], "conflict_noticed": False}
    c = FakeClient([ok] * 12)
    claude.run_eval(c, apply_approvals(DOCS, [{"conflict": REAL, "approved": "a"}]))
    assert "1박 80,000원까지" not in sent_text(c) and "1박 100,000원 한도" in sent_text(c)


def test_no_fallback_and_neutral_fixed_prompt():
    ok = {"answer": "-", "answerable": True, "final_values": ["1일"], "conflict_noticed": False}
    c = FakeClient([ok])
    claude.answer_question(c, DOCS, "q")
    req = c.sent[0]
    assert "fallbacks" not in req and "betas" not in req
    assert "후보 값" not in claude.ANSWER_SYSTEM
    # 승인 전후 같은 지시문, 첫 측정 뒤에는 바꾸지 않는다. 바꾸면 여기서 실패한다.
    import hashlib
    assert hashlib.sha256(claude.ANSWER_SYSTEM.encode()).hexdigest() == ANSWER_SYSTEM_SHA256

ANSWER_SYSTEM_SHA256 = "fe8d5a406ee9b692ec2d4b03d2fd857c34fd389afb1e5f3b640bb194ababcbf6"
