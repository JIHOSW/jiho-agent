"""고정 질문 12개 채점. 정답 파일(eval/answers.json)은 이 모듈만 읽는다. Claude에게 보내지 않는다."""
import json
import re
from pathlib import Path

KEY_PATH = Path(__file__).resolve().parent.parent / "eval" / "answers.json"

UNITS = {"원": "원", "일": "일", "개월": "개월", "달": "개월", "달러": "달러", "불": "달러", "USD": "달러", "장": "장"}
# shortcut: 아라비아 숫자만 읽는다('석 달', '사흘'은 None). 챗봇 출력 형식을 숫자로 강제하므로 충분, 오답이 이 때문이면 확장.
_VALUE = re.compile(r"^(?:(\d+)만)?(?:(\d+)천)?(\d*)(달러|개월|USD|원|일|달|불|장)$")


def normalize(raw):
    """'10만 원' → (100000, '원'). 읽을 수 없으면 None."""
    if not isinstance(raw, str):
        return None
    s = raw.replace(" ", "").replace(",", "")
    if s.startswith("$"):
        s = s[1:] + "달러"
    m = _VALUE.match(s)
    if not m or not any(m.group(i) for i in (1, 2, 3)):
        return None
    man, cheon, rest = (int(g) if g else 0 for g in m.groups()[:3])
    return man * 10000 + cheon * 1000 + rest, UNITS[m.group(4)]


def load_key():
    return json.loads(KEY_PATH.read_text(encoding="utf-8"))["answers"]


def _correct(key, ans):
    if not isinstance(ans, dict) or not isinstance(ans.get("answerable"), bool):
        return False
    if not key["answerable"]:
        return ans["answerable"] is False
    values = ans.get("final_values")
    if ans["answerable"] is not True or not isinstance(values, list) or len(values) != 1:
        return False  # 값이 두 개 이상이면 오답
    return normalize(values[0]) == (key["value"]["amount"], key["value"]["unit"])


def grade(answers):
    """answers: {질문 id: {"answerable", "final_values", "conflict_noticed"}}. 충돌 알림은 점수와 따로 센다."""
    items = []
    for key in load_key():
        ans = answers.get(key["id"])
        noticed = isinstance(ans, dict) and ans.get("conflict_noticed") is True
        ok = _correct(key, ans)
        outcome = "정답" if ok else "충돌을 알린 오답" if noticed else "알리지 않은 오답"
        items.append({"id": key["id"], "kind": key["kind"], "correct": ok, "conflict_noticed": noticed, "outcome": outcome})
    conflicts = [x for x in items if x["kind"] == "conflict"]
    outcomes = {o: sum(x["outcome"] == o for x in items) for o in ("정답", "충돌을 알린 오답", "알리지 않은 오답")}
    return {"correct": sum(x["correct"] for x in items), "total": len(items), "items": items, "outcomes": outcomes,
            "conflict_noticed": sum(x["conflict_noticed"] for x in conflicts), "conflict_total": len(conflicts)}


def passed(before, after):
    """1단계 합격선: 승인 후 11/12 이상, 충돌과 무관한 6문항의 정답 수가 승인 전보다 줄지 않음. 승인 전 점수는 조건이 아니다."""
    plain = lambda r: sum(x["correct"] for x in r["items"] if x["kind"] != "conflict")
    return after["correct"] >= 11 and plain(after) >= plain(before)


def _norm(t):
    return re.sub(r"\s+", " ", t or "").strip()


def _side_matches(det, planted):
    d, p = _norm(det.get("quote")), _norm(planted["quote"])
    return det.get("doc") == planted["doc"] and bool(d) and (d in p or p in d)


def _match(det):
    """탐지한 충돌이 심어둔 충돌과 같으면 (문항 id, {탐지 쪽: 심은 쪽}). 아니면 None."""
    for key in load_key():
        p = key.get("conflict")
        if not p:
            continue
        for x, y in (("a", "a"), ("a", "b")):
            other_x, other_y = "b" if x == "a" else "a", "b" if y == "a" else "a"
            if _side_matches(det[x], p[y]) and _side_matches(det[other_x], p[other_y]):
                return key["id"], {x: y, other_x: other_y}
    return None


def score_detection(detected):
    """심어둔 6건 중 찾은 수와, 심어두지 않은 것을 충돌로 낸 수."""
    matches = [_match(d) for d in detected]
    found = sorted({m[0] for m in matches if m})
    planted = sum("conflict" in k for k in load_key())
    return {"found": len(found), "planted": planted, "false": sum(m is None for m in matches), "found_ids": found}


def key_approvals(detected):
    """측정용 승인: 심어둔 충돌과 맞는 탐지에 정답 쪽을 승인한다. 심어두지 않은 탐지는 승인하지 않는다."""
    correct = {k["id"]: k["conflict"]["correct"] for k in load_key() if "conflict" in k}
    out = []
    for d in detected:
        m = _match(d)
        approved = next(x for x, y in m[1].items() if y == correct[m[0]]) if m else None
        out.append({"conflict": d, "approved": approved})
    return out
