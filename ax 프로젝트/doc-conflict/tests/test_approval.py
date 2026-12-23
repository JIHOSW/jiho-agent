import copy

import pytest

from app.approval import apply_approvals, preview_exclusions

DOCS = {
    "여비규정.md": "## 제6조 (정산)\n출장 경비는 출장 종료일부터 14일 이내에\n영수증을 첨부해 정산한다.\n## 제7조\n기타.",
    "총무팀_FAQ.md": "A. 출장 경비는 출장이 끝난 날부터 7일 안에 정산해 주세요.\nQ. 명함은?",
}
C3 = {"a": {"doc": "여비규정.md", "quote": "출장 경비는 출장 종료일부터 14일 이내에 영수증을 첨부해 정산한다."},
      "b": {"doc": "총무팀_FAQ.md", "quote": "출장 경비는 출장이 끝난 날부터 7일 안에 정산해 주세요."}}


def test_approving_b_removes_a_quote_only_from_the_copy():
    original = copy.deepcopy(DOCS)
    out = apply_approvals(DOCS, [{"conflict": C3, "approved": "b"}])
    assert DOCS == original                        # 원본은 그대로
    assert "14일" not in out["여비규정.md"]         # 승인 안 된 구간은 챗봇 입력에서 빠짐(줄바꿈이 끼어도)
    assert "제7조" in out["여비규정.md"] and "제6조" in out["여비규정.md"]
    assert out["총무팀_FAQ.md"] == DOCS["총무팀_FAQ.md"]


def test_no_decision_means_no_change():
    assert apply_approvals(DOCS, []) == DOCS
    assert apply_approvals(DOCS, [{"conflict": C3, "approved": None}]) == DOCS


def test_preview_shows_exactly_what_will_be_removed_before_approval():
    p = preview_exclusions(DOCS, [{"conflict": C3, "approved": "b"}])
    assert [{k: x[k] for k in ("doc", "text")} for x in p] == [
        {"doc": "여비규정.md", "text": "출장 경비는 출장 종료일부터 14일 이내에\n영수증을 첨부해 정산한다."}]
    out = apply_approvals(DOCS, [{"conflict": C3, "approved": "b"}])
    assert p[0]["text"] not in out["여비규정.md"] and p[0]["text"] in DOCS["여비규정.md"]


def test_bad_choice_or_missing_quote_raises_instead_of_silently_keeping():
    with pytest.raises(ValueError):
        apply_approvals(DOCS, [{"conflict": C3, "approved": "c"}])
    gone = {"a": {"doc": "여비규정.md", "quote": "원문에 없는 문장입니다."}, "b": C3["b"]}
    with pytest.raises(ValueError):
        apply_approvals(DOCS, [{"conflict": gone, "approved": "b"}])


def test_quote_found_twice_is_refused_instead_of_removing_both():
    docs = {"a.md": "직원은 사용한다. 장비도 사용한다.", "b.md": "다르게 쓴다."}
    c = {"a": {"doc": "a.md", "quote": "사용한다"}, "b": {"doc": "b.md", "quote": "다르게 쓴다."}}
    with pytest.raises(ValueError, match="2번"):
        preview_exclusions(docs, [{"conflict": c, "approved": "b"}])
    with pytest.raises(ValueError, match="2번"):
        apply_approvals(docs, [{"conflict": c, "approved": "b"}])
