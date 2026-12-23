from app.evidence import find_evidence
from app.measure import load_samples

DOCS = load_samples()


def test_finds_line_with_same_value_after_unit_normalization():
    ev = find_evidence(DOCS, "국내 출장 숙박비는 1박에 얼마까지 나오나요?", ["10만 원"])
    assert ev == [{"doc": "여비규정.md", "text": "국내 출장 숙박비는 1박 100,000원 한도에서 실비로 지급한다."}]


def test_same_value_in_unrelated_line_is_not_evidence():
    # "5일"은 결혼 경조 휴가 줄에도 있지만 병가 질문과는 무관하다
    ev = find_evidence(DOCS, "아파서 쉬는 유급 병가는 1년에 며칠까지 쓸 수 있나요?", ["5일"])
    assert [e["doc"] for e in ev] == ["신입사원_온보딩_안내.md"] and "병가" in ev[0]["text"]


def test_each_value_gets_its_lines_and_none_means_empty():
    ev = find_evidence(DOCS, "국내 출장 숙박비는 1박에 얼마까지 나오나요?", ["100,000원", "80,000원"])
    assert [e["doc"] for e in ev] == ["여비규정.md", "총무팀_FAQ.md"]
    assert find_evidence(DOCS, "동호회 지원금?", []) == []
    assert find_evidence(DOCS, "q", ["읽을 수 없는 값"]) == []
