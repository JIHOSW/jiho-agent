"""승인 반영: 원본은 그대로 두고, 승인되지 않은 쪽 인용 구간을 뺀 사본만 만든다."""
import re


def _span(quote):
    # 인용 검사처럼 공백·줄바꿈 차이는 무시하고 원문 구간을 찾는다
    return re.compile(r"\s+".join(map(re.escape, quote.split())))


def _rejected(decisions):
    for d in decisions:
        choice = d.get("approved")
        if choice is None:
            continue  # 아직 승인 전: 문서를 바꾸지 않는다
        if choice not in ("a", "b"):
            raise ValueError(f"승인 값은 a 또는 b여야 함: {choice!r}")
        yield d["conflict"]["b" if choice == "a" else "a"]


def preview_exclusions(docs, decisions):
    """승인하면 챗봇 입력에서 빠질 원문 구간. 승인 전에 화면에 보여준다."""
    out = []
    for side in _rejected(decisions):
        found = _span(side["quote"]).findall(docs.get(side["doc"], ""))
        if not found:
            raise ValueError(f"원문에서 인용을 찾지 못함: {side['doc']}")
        if len(found) > 1:  # 전부 지우면 무관한 조항까지 사라진다
            raise ValueError(f"인용이 {side['doc']}에 {len(found)}번 나와서 어느 구간을 뺄지 정할 수 없어 승인하지 않았습니다: {side['quote']}")
        out += [{"doc": side["doc"], "text": t} for t in found]
    return out


def apply_approvals(docs, decisions):
    """챗봇에 줄 사본. docs는 바꾸지 않는다."""
    copy = dict(docs)
    for x in preview_exclusions(docs, decisions):
        copy[x["doc"]] = copy[x["doc"]].replace(x["text"], "")
    return copy
