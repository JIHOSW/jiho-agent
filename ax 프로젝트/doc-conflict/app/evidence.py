"""답변 근거: 챗봇에 준 문서에서 최종값이 나오는 원문 줄을 코드로 찾는다.
Claude가 실제로 참고한 근거라는 보장은 없어서 화면에 '코드로 찾음'으로 표시한다."""
import re

from app.grading import normalize

_VALUE = re.compile(r"\$?\d[\d,]*\s*(?:만\s*)?(?:\d+\s*천\s*)?(?:달러|개월|USD|원|일|달|불|장)")
_HANGUL = re.compile(r"[가-힣]+")


def _bigrams(text):
    return {w[i:i + 2] for w in _HANGUL.findall(text) for i in range(len(w) - 1)}


def find_evidence(docs, question, values):
    """값마다, 같은 값(단위 통일 후)이 나오고 질문과 낱말이 겹치는 원문 줄."""
    # shortcut: 질문과 한글 두 글자 조각이 2개 이상 겹치는 줄만 근거로 본다, 엉뚱한 줄이 잡히면 기준을 높인다
    q = _bigrams(question)
    out = []
    for v in values:
        target = normalize(v)
        if target is None:
            continue
        for doc, text in docs.items():
            for line in text.splitlines():
                line = line.strip()
                if any(normalize(m) == target for m in _VALUE.findall(line)) and len(q & _bigrams(line)) >= 2:
                    out.append({"doc": doc, "text": line})
    return out
