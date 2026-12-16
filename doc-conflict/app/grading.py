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
        items.append({"id": key["id"], "kind": key["kind"], "correct": _correct(key, ans), "conflict_noticed": noticed})
    conflicts = [x for x in items if x["kind"] == "conflict"]
    return {"correct": sum(x["correct"] for x in items), "total": len(items), "items": items,
            "conflict_noticed": sum(x["conflict_noticed"] for x in conflicts), "conflict_total": len(conflicts)}


def passed(before, after):
    """1단계 합격선: 승인 후 11/12 이상, 충돌과 무관한 6문항의 정답 수가 승인 전보다 줄지 않음. 승인 전 점수는 조건이 아니다."""
    plain = lambda r: sum(x["correct"] for x in r["items"] if x["kind"] != "conflict")
    return after["correct"] >= 11 and plain(after) >= plain(before)
