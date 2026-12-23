"""Claude 호출: 문서 간 충돌 탐지와 질문 답변. 정답 파일은 읽지 않는다(채점은 app.grading만)."""
import json
from pathlib import Path

from app.quotes import verify_conflicts

MODEL = "claude-opus-5-5"
QUESTIONS_PATH = Path(__file__).resolve().parent.parent / "eval" / "questions.json"


class ClaudeError(RuntimeError):
    pass


def _obj(props):
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


_SIDE = _obj({"doc": {"type": "string"}, "quote": {"type": "string"}})
CONFLICT_SCHEMA = _obj({"conflicts": {"type": "array", "items": _obj({"topic": {"type": "string"}, "a": _SIDE, "b": _SIDE})}})
ANSWER_SCHEMA = _obj({
    "answer": {"type": "string"},
    "answerable": {"type": "boolean"},
    "final_values": {"type": "array", "items": {"type": "string"}},
    "conflict_noticed": {"type": "boolean"},
})

DETECT_SYSTEM = """당신은 사내 규정 문서를 검토한다. 서로 다른 두 문서가 같은 사항에 대해 서로 다른 내용을 말하는 곳(충돌)을 모두 찾아라.
- 같은 문서 안의 문장끼리는 충돌로 내지 않는다.
- a와 b에는 문서 이름(doc)과, 그 문서 원문에서 글자 그대로 복사한 문장이나 구절(quote)을 넣는다. 고쳐 쓰거나 요약하지 않는다.
- 어느 쪽이 맞는지는 판단하지 않는다.
- 충돌이 없으면 빈 목록을 낸다."""

ANSWER_SYSTEM = """당신은 사내 규정 챗봇이다. 아래 문서에 근거해 직원의 질문에 답한다. 문서끼리 내용이 다르면 답변에서 그 사실을 알려도 된다.
- answer: 직원에게 보여줄 짧은 답.
- answerable: 문서에 답이 있으면 true, 없으면 false.
- final_values: 질문에 대한 최종 값. 아라비아 숫자와 단위로 쓴다(예: "100,000원", "7일", "3개월", "60달러"). 답이 없으면 빈 목록.
- conflict_noticed: 문서끼리 이 질문에 대해 다른 내용을 말하면 true."""


def _documents(docs):
    return "\n\n".join(f'<document name="{name}">\n{text}\n</document>' for name, text in docs.items())


def _ask(client, system, user, schema):
    # 거절 시 다른 모델로 넘기지 않는다(fallbacks 끔): 승인 전후 같은 모델로 재야 비교가 된다
    r = client.messages.create(
        model=MODEL,
        max_tokens=16000,
        output_config={"effort": "medium", "format": {"type": "json_schema", "schema": schema}},
        system=system,
        messages=[{"role": "user", "content": user}],
    )
    if r.stop_reason != "end_turn":
        raise ClaudeError(f"Claude 응답이 끝나지 않음: {r.stop_reason}")
    try:
        return json.loads(next(b.text for b in r.content if b.type == "text"))
    except (StopIteration, json.JSONDecodeError) as e:
        raise ClaudeError("Claude 응답이 JSON이 아님") from e


def detect_conflicts(client, docs):
    """(원문 인용 검사를 통과한 충돌 목록, 버린 개수)."""
    found = _ask(client, DETECT_SYSTEM, _documents(docs), CONFLICT_SCHEMA).get("conflicts", [])
    kept = verify_conflicts(found, docs)
    return kept, len(found) - len(kept)


def answer_question(client, docs, question):
    return _ask(client, ANSWER_SYSTEM, f"{_documents(docs)}\n\n질문: {question}", ANSWER_SCHEMA)


def run_eval(client, docs):
    """고정 질문 12개에 답한다. 실패한 문항은 {"error": 이유}로 남기고(채점에서 오답) 나머지는 계속한다."""
    out = {}
    for q in json.loads(QUESTIONS_PATH.read_text(encoding="utf-8"))["questions"]:
        try:
            out[q["id"]] = answer_question(client, docs, q["q"])
        except ClaudeError as e:
            out[q["id"]] = {"error": str(e)}
    return out
