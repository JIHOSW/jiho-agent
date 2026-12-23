from app.quotes import verify_conflicts

DOCS = {
    "여비규정.md": "## 제4조 (숙박비)\n국내 출장 숙박비는 1박 100,000원 한도에서\n실비로 지급한다.",
    "총무팀_FAQ.md": "A. 국내 출장 숙박비는 1박 80,000원까지 실비로 받을 수 있습니다.",
}


def side(doc, quote):
    return {"doc": doc, "quote": quote}


def test_keeps_conflict_whose_quotes_are_in_the_named_docs():
    # 원문 줄바꿈은 공백 하나로 본다
    c = {"a": side("여비규정.md", "1박 100,000원 한도에서 실비로 지급한다."),
         "b": side("총무팀_FAQ.md", "1박 80,000원까지 실비로 받을 수 있습니다.")}
    assert verify_conflicts([c], DOCS) == [c]


def test_drops_conflict_with_quote_not_in_source():
    made_up = {"a": side("여비규정.md", "1박 120,000원 한도에서 실비로 지급한다."),
               "b": side("총무팀_FAQ.md", "1박 80,000원까지 실비로 받을 수 있습니다.")}
    wrong_doc = {"a": side("총무팀_FAQ.md", "1박 100,000원 한도에서 실비로 지급한다."),
                 "b": side("총무팀_FAQ.md", "1박 80,000원까지 실비로 받을 수 있습니다.")}
    unknown_doc = {"a": side("없는문서.md", "1박 100,000원"),
                   "b": side("총무팀_FAQ.md", "1박 80,000원까지")}
    assert verify_conflicts([made_up, wrong_doc, unknown_doc], DOCS) == []


def test_drops_same_doc_and_too_short_or_malformed():
    same_doc = {"a": side("여비규정.md", "1박 100,000원 한도에서"),
                "b": side("여비규정.md", "실비로 지급한다.")}
    too_short = {"a": side("여비규정.md", "1박"), "b": side("총무팀_FAQ.md", "1박 80,000원까지")}
    malformed = {"a": side("여비규정.md", None), "b": "?"}
    assert verify_conflicts([same_doc, too_short, malformed, "x"], DOCS) == []
