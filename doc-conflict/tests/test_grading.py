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
