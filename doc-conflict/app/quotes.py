"""Claude가 낸 충돌의 양쪽 인용이 원문에 그대로 있는지 코드로 검사한다."""
import re

MIN_QUOTE = 4  # 이보다 짧은 인용은 어디에나 맞아서 근거가 못 된다


def _norm(text):
    return re.sub(r"\s+", " ", text).strip()


def _quote_ok(side, docs):
    if not isinstance(side, dict) or not isinstance(side.get("quote"), str):
        return False
    quote, doc = _norm(side["quote"]), docs.get(side.get("doc"))
    return len(quote) >= MIN_QUOTE and doc is not None and quote in _norm(doc)


def verify_conflicts(conflicts, docs):
    """양쪽 인용이 서로 다른 문서의 원문에 있는 충돌만 남긴다. 나머지는 버린다."""
    return [c for c in conflicts
            if isinstance(c, dict) and _quote_ok(c.get("a"), docs) and _quote_ok(c.get("b"), docs)
            and c["a"]["doc"] != c["b"]["doc"]]
