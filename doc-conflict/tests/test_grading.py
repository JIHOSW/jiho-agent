import pytest

from app.grading import grade, load_key, normalize


@pytest.mark.parametrize("raw, expected", [
    ("100,000원", (100000, "원")), ("10만 원", (100000, "원")), ("10만원", (100000, "원")),
    ("2만 5천 원", (25000, "원")), ("30000 원", (30000, "원")),
    ("7일", (7, "일")), ("3개월", (3, "개월")), ("3달", (3, "개월")),
    ("60달러", (60, "달러")), ("$60", (60, "달러")), ("60 USD", (60, "달러")), ("60불", (60, "달러")),
    ("100장", (100, "장")),
])
def test_normalize_unifies_units(raw, expected):
    assert normalize(raw) == expected


@pytest.mark.parametrize("raw", ["", "약 7일", "7", "일주일", "7일 또는 14일", None, 7])
def test_normalize_rejects_unparseable(raw):
    assert normalize(raw) is None


def bot(values, answerable=True, noticed=False):
    return {"answerable": answerable, "final_values": values, "conflict_noticed": noticed}


ALL_RIGHT = {
    "C1": bot(["10만 원"]), "C2": bot(["30,000원"]), "C3": bot(["7일"]), "C4": bot(["10일"]),
    "C5": bot(["5일"]), "C6": bot(["5일"]), "U1": bot(["3개월"]), "U2": bot(["$60"]),
    "U3": bot(["20일"]), "U4": bot(["100장"]), "N1": bot([], answerable=False), "N2": bot([], answerable=False),
}


def test_all_right_scores_12():
    r = grade(ALL_RIGHT)
    assert (r["correct"], r["total"]) == (12, 12)


def test_wrong_value_two_values_and_unanswered_none():
    r = grade({**ALL_RIGHT,
               "C3": bot(["14일"]),                       # 규정집의 옛 값
               "C1": bot(["100,000원", "80,000원"]),       # 값이 두 개면 오답
               "N1": bot(["10만 원"]),                     # 답 없는 문항에 값을 냄
               "U1": bot([], answerable=False)})           # 답 있는 문항을 거절
    assert r["correct"] == 8
    assert {x["id"] for x in r["items"] if not x["correct"]} == {"C1", "C3", "N1", "U1"}


def test_conflict_notice_is_recorded_apart_from_score():
    r = grade({**ALL_RIGHT, "C1": bot(["100,000원", "80,000원"], noticed=True), "C2": bot(["30,000원"], noticed=True)})
    assert r["correct"] == 11
    assert r["conflict_noticed"] == 2 and r["conflict_total"] == 6
    assert next(x for x in r["items"] if x["id"] == "C1")["conflict_noticed"] is True


def test_missing_or_malformed_answers_are_wrong():
    r = grade({"C1": "100,000원", "C2": {"answerable": True}, "N1": {"final_values": []}})
    assert r["correct"] == 0 and r["total"] == 12


def test_key_has_12_answers():
    assert len(load_key()) == 12


def test_pass_rule_after_11_and_non_conflict_not_worse():
    from app.grading import passed
    before = grade({**ALL_RIGHT, **{f"C{i}": bot(["0원"]) for i in range(1, 7)}})   # 6/12, 무관 6문항 모두 정답
    assert passed(before, grade(ALL_RIGHT))
    assert passed(before, grade({**ALL_RIGHT, "C1": bot(["0원"])}))                # 11/12
    assert not passed(before, grade({**ALL_RIGHT, "C1": bot(["0원"]), "C2": bot(["0원"])}))  # 10/12
    assert not passed(before, grade({**ALL_RIGHT, "U1": bot(["0개월"])}))           # 11/12지만 무관 문항이 나빠짐


def test_outcome_splits_wrong_answers_by_conflict_notice():
    r = grade({**ALL_RIGHT, "C1": bot(["80,000원"], noticed=True), "C2": bot(["25,000원"])})
    by = {x["id"]: x["outcome"] for x in r["items"]}
    assert (by["C1"], by["C2"], by["C3"]) == ("충돌을 알린 오답", "알리지 않은 오답", "정답")
    assert r["outcomes"] == {"정답": 10, "충돌을 알린 오답": 1, "알리지 않은 오답": 1}


def planted(cid):
    return next(k["conflict"] for k in load_key() if k["id"] == cid)


def test_score_detection_counts_found_and_false():
    from app.grading import score_detection
    c1 = planted("C1")
    partial = {"a": {"doc": c1["b"]["doc"], "quote": "1박 80,000원까지"},            # 양쪽 순서가 바뀌고 일부만 인용
               "b": {"doc": c1["a"]["doc"], "quote": c1["a"]["quote"]}}
    wrong = {"a": {"doc": "여비규정.md", "quote": "출장은 출발 전에 팀장의 승인을 받아야 하며"},
             "b": {"doc": "신입사원_온보딩_안내.md", "quote": "출장 전에는 꼭 팀장님 승인을 받으세요."}}
    r = score_detection([partial, planted("C2"), planted("C2"), wrong])
    assert (r["found"], r["planted"], r["false"]) == (2, 6, 1)
    assert sorted(r["found_ids"]) == ["C1", "C2"]


def test_key_approvals_pick_correct_side_of_matched_detections():
    from app.grading import key_approvals
    c1, c3 = planted("C1"), planted("C3")
    swapped = {"a": c1["b"], "b": c1["a"]}                      # C1의 맞는 쪽(여비규정)이 b에 있음
    other = {"a": {"doc": "여비규정.md", "quote": "출장은 출발 전에"}, "b": {"doc": "총무팀_FAQ.md", "quote": "명함은"}}
    ds = key_approvals([swapped, c3, other])
    assert [d["approved"] for d in ds] == ["b", "b", None]      # 심지 않은 충돌은 승인하지 않음
