"""v2: 지운 자리에 담당자가 승인한 원문과 출처를 고정 형식으로 남긴다."""
import copy
import html

import pytest

from app.approval import apply_approvals, preview_exclusions
from tests.test_approval import C3, DOCS
from tests.test_web import env, start_sample  # noqa: F401 (env는 fixture)

# 측정 전에 고정한 형식. 사실만 담고 명령문은 넣지 않는다
FAQ_7 = "출장 경비는 출장이 끝난 날부터 7일 안에 정산해 주세요."
MARK_7 = f'[담당자 확인 기준: "{FAQ_7}" (출처: 총무팀_FAQ.md)]'


def test_removed_span_is_replaced_by_exact_marker():
    out = apply_approvals(DOCS, [{"conflict": C3, "approved": "b"}])
    assert out["여비규정.md"] == "## 제6조 (정산)\n" + MARK_7 + "\n## 제7조\n기타."
    assert out["총무팀_FAQ.md"] == DOCS["총무팀_FAQ.md"]


def test_marker_uses_sentence_as_written_in_source_doc_not_stored_quote():
    # 저장된 인용은 한 줄이지만 문서에는 줄바꿈이 있다: 표기에는 문서 속 문장을 바이트 그대로 넣는다
    out = apply_approvals(DOCS, [{"conflict": C3, "approved": "a"}])
    src = "출장 경비는 출장 종료일부터 14일 이내에\n영수증을 첨부해 정산한다."
    assert src in DOCS["여비규정.md"]
    assert out["총무팀_FAQ.md"] == f'A. [담당자 확인 기준: "{src}" (출처: 여비규정.md)]\nQ. 명함은?'


def test_originals_and_pending_conflicts_are_unchanged():
    original = copy.deepcopy(DOCS)
    assert apply_approvals(DOCS, [{"conflict": C3, "approved": None}]) == DOCS
    apply_approvals(DOCS, [{"conflict": C3, "approved": "b"}])
    assert DOCS == original


def test_each_removed_span_in_one_doc_gets_its_own_marker():
    docs = {"a.md": "가는 1일이다.\n나는 2일이다.", "b.md": "가는 3일이다. 나는 4일이다."}
    c1 = {"a": {"doc": "a.md", "quote": "가는 1일이다."}, "b": {"doc": "b.md", "quote": "가는 3일이다."}}
    c2 = {"a": {"doc": "a.md", "quote": "나는 2일이다."}, "b": {"doc": "b.md", "quote": "나는 4일이다."}}
    out = apply_approvals(docs, [{"conflict": c1, "approved": "b"}, {"conflict": c2, "approved": "b"}])
    assert out["a.md"] == ('[담당자 확인 기준: "가는 3일이다." (출처: b.md)]\n'
                           '[담당자 확인 기준: "나는 4일이다." (출처: b.md)]')


def test_no_escaping_of_quotes_or_parentheses():
    docs = {"a(구).md": '그는 "예"라고 쓴다.', "b.md": '그는 "아니오"라고 쓴다.'}
    c = {"a": {"doc": "a(구).md", "quote": '그는 "예"라고 쓴다.'}, "b": {"doc": "b.md", "quote": '그는 "아니오"라고 쓴다.'}}
    out = apply_approvals(docs, [{"conflict": c, "approved": "a"}])
    assert out["b.md"] == '[담당자 확인 기준: "그는 "예"라고 쓴다." (출처: a(구).md)]'


@pytest.mark.parametrize("approved_doc_text", ["승인 쪽 문서에는 없는 내용.", "다르게 쓴다. 다르게 쓴다."])
def test_reject_when_approved_sentence_missing_or_repeated(approved_doc_text):
    docs = {"a.md": "직원은 사용한다.", "b.md": approved_doc_text}
    c = {"a": {"doc": "a.md", "quote": "직원은 사용한다."}, "b": {"doc": "b.md", "quote": "다르게 쓴다."}}
    with pytest.raises(ValueError, match="승인하지 않았습니다"):
        preview_exclusions(docs, [{"conflict": c, "approved": "b"}])
    with pytest.raises(ValueError, match="승인하지 않았습니다"):
        apply_approvals(docs, [{"conflict": c, "approved": "b"}])


def test_preview_pairs_match_actual_copy():
    p = preview_exclusions(DOCS, [{"conflict": C3, "approved": "b"}])
    assert p == [{"doc": "여비규정.md", "text": "출장 경비는 출장 종료일부터 14일 이내에\n영수증을 첨부해 정산한다.",
                  "marker": MARK_7}]
    out = apply_approvals(DOCS, [{"conflict": C3, "approved": "b"}])
    assert out["여비규정.md"] == DOCS["여비규정.md"].replace(p[0]["text"], p[0]["marker"])


def test_preview_screen_shows_removed_sentence_and_marker(env):
    from app.grading import load_key
    http, store, fake = env
    planted = [dict(k["conflict"], topic=k["id"]) for k in load_key() if "conflict" in k]
    loc = start_sample(http, fake, planted)
    run = store.get_run(int(loc.rsplit("/", 1)[1]))
    correct = {k["id"]: k["conflict"]["correct"] for k in load_key() if "conflict" in k}
    choices = {f"c{c['id']}": correct[c["topic"]] for c in run["conflicts"]}
    page = html.unescape(http.post(f"{loc}/preview", data=choices).text)
    decisions = [{"conflict": c, "approved": correct[c["topic"]]} for c in run["conflicts"]]
    items = preview_exclusions(run["docs"], decisions)
    assert len(items) == 6
    for x in items:
        assert x["text"] in page and x["marker"] in page
    # 화면에 보인 표기가 승인 후 챗봇 사본에 글자 그대로 들어간다
    copy_ = apply_approvals(run["docs"], decisions)
    for x in items:
        assert x["marker"] in copy_[x["doc"]] and x["text"] not in copy_[x["doc"]]
