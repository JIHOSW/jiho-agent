"""업무 규칙 테스트. LLM 없이 실제 PostgreSQL에서 돈다."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date

import psycopg
import pytest

from app import agent, main, rules, seed
from app.rules import RuleError
from tests.conftest import connect

TODAY = date(2026, 12, 9)   # 수요일
FRI = date(2026, 12, 18)    # 다음 주 금요일
MON = date(2026, 12, 21)


def used(conn, emp):
    return rules.get_balance(conn, emp["id"])["used"]


def request_count(conn):
    return conn.execute("SELECT count(*) AS n FROM leave_requests").fetchone()["n"]


def new_request(conn, emp, start=FRI, end=FRI):
    req = rules.create_request(conn, emp, start, end, today=TODAY)
    conn.commit()
    return req


# --- 일수 계산 ---

@pytest.mark.parametrize("start, end, expected", [
    (FRI, FRI, 1),
    (FRI, MON, 2),                               # 금~월: 주말 제외
    (date(2026, 12, 19), date(2026, 12, 20), 0),  # 토~일
    (date(2026, 12, 14), date(2026, 12, 27), 10),  # 2주
])
def test_count_weekdays(start, end, expected):
    assert rules.count_weekdays(start, end) == expected


# --- 신청 ---

def test_create_makes_pending_request_without_deducting(conn, people):
    req = new_request(conn, people["emp"], FRI, MON)
    assert (req["status"], req["days"]) == ("PENDING", 2)
    assert used(conn, people["emp"]) == 13


def test_create_rejects_insufficient_balance(conn, people):
    with pytest.raises(RuleError, match="잔여 연차가 부족"):
        rules.create_request(conn, people["emp"], date(2026, 12, 16), FRI, today=TODAY)  # 3일 > 잔여 2일
    assert request_count(conn) == 0


@pytest.mark.parametrize("approve_first", [False, True])
def test_create_rejects_overlap_with_pending_or_approved(conn, people, approve_first):
    req = new_request(conn, people["emp"])
    if approve_first:
        rules.approve(conn, people["mgr"], req["id"])
    with pytest.raises(RuleError, match="겹칩니다"):
        rules.create_request(conn, people["emp"], FRI, FRI, today=TODAY)
    assert request_count(conn) == 1


def test_create_rejects_weekend_only_and_past_dates(conn, people):
    with pytest.raises(RuleError, match="평일이 없습니다"):
        rules.create_request(conn, people["emp"], date(2026, 12, 19), date(2026, 12, 20), today=TODAY)
    with pytest.raises(RuleError, match="지난 날짜"):
        rules.create_request(conn, people["emp"], date(2026, 12, 8), date(2026, 12, 8), today=TODAY)
    assert request_count(conn) == 0


def test_db_constraint_blocks_overlap_even_without_app_check(conn, people):
    new_request(conn, people["emp"])
    with pytest.raises(psycopg.errors.ExclusionViolation):
        conn.execute("INSERT INTO leave_requests (employee_id, start_date, end_date, days) VALUES (%s, %s, %s, 1)",
                     (people["emp"]["id"], FRI, FRI))
    conn.rollback()


def test_rejected_request_frees_the_dates(conn, people):
    req = new_request(conn, people["emp"])
    rules.reject(conn, people["mgr"], req["id"], "팀 일정")
    assert new_request(conn, people["emp"])["status"] == "PENDING"


# --- 승인·반려 ---

def test_approve_changes_status_and_deducts(conn, people):
    req = new_request(conn, people["emp"], FRI, MON)
    result = rules.approve(conn, people["mgr"], req["id"])
    assert result["employee_remaining"] == 0
    assert used(conn, people["emp"]) == 15
    row = conn.execute("SELECT status, decided_by FROM leave_requests WHERE id = %s", (req["id"],)).fetchone()
    assert row == {"status": "APPROVED", "decided_by": people["mgr"]["id"]}


def test_approving_twice_deducts_once(conn, people):
    req = new_request(conn, people["emp"])
    rules.approve(conn, people["mgr"], req["id"])
    with pytest.raises(RuleError, match="이미 처리"):
        rules.approve(conn, people["mgr"], req["id"])
    assert used(conn, people["emp"]) == 14


def test_concurrent_approvals_deduct_once(conn, people):
    req = new_request(conn, people["emp"])

    def approve_in_own_connection(_):
        with connect() as c:
            try:
                rules.approve(c, people["mgr"], req["id"])
                return True
            except RuleError:
                return False

    with ThreadPoolExecutor(8) as pool:
        outcomes = list(pool.map(approve_in_own_connection, range(8)))
    assert outcomes.count(True) == 1
    assert used(conn, people["emp"]) == 14


def test_approve_rechecks_balance(conn, people):
    # 잔여 2일인 직원이 2일짜리 신청을 두 개 만들 수 있지만(대기분은 차감 전), 두 번째 승인은 거부된다
    first = new_request(conn, people["emp"], date(2026, 12, 14), date(2026, 12, 15))
    second = new_request(conn, people["emp"], date(2026, 12, 17), FRI)
    rules.approve(conn, people["mgr"], first["id"])
    with pytest.raises(RuleError, match="잔여 연차가 부족"):
        rules.approve(conn, people["mgr"], second["id"])
    assert used(conn, people["emp"]) == 15


def test_reject_requires_reason_and_does_not_deduct(conn, people):
    req = new_request(conn, people["emp"])
    with pytest.raises(RuleError, match="사유"):
        rules.reject(conn, people["mgr"], req["id"], "  ")
    assert rules.reject(conn, people["mgr"], req["id"], "팀 일정")["status"] == "REJECTED"
    assert used(conn, people["emp"]) == 13


# --- 권한 ---

def test_employee_cannot_approve_or_reject_or_list_pending(conn, people):
    req = new_request(conn, people["emp"])
    for call in (lambda: rules.approve(conn, people["emp"], req["id"]),
                 lambda: rules.reject(conn, people["emp"], req["id"], "사유"),
                 lambda: rules.list_pending(conn, people["emp"])):
        with pytest.raises(RuleError, match="관리자만"):
            call()
    assert used(conn, people["emp"]) == 13


def test_agent_refuses_manager_tools_for_employee(conn, people):
    req = new_request(conn, people["emp"])
    assert "approve_request" not in {t["name"] for t in agent.tools_for(people["emp"])}
    with pytest.raises(RuleError, match="권한이 없습니다"):
        agent.execute(conn, people["emp"], "approve_request", {"request_id": req["id"]})
    assert agent.execute(conn, people["mgr"], "approve_request", {"request_id": req["id"]})["status"] == "APPROVED"


def test_manager_is_limited_to_own_department(conn, people):
    req = new_request(conn, people["emp"])
    assert rules.list_pending(conn, people["other_mgr"]) == []
    assert [r["id"] for r in rules.list_pending(conn, people["mgr"])] == [req["id"]]
    with pytest.raises(RuleError, match="찾을 수 없습니다"):
        rules.approve(conn, people["other_mgr"], req["id"])


def test_manager_cannot_approve_own_request(conn, people):
    req = new_request(conn, people["mgr"])
    with pytest.raises(RuleError, match="본인의 신청"):
        rules.approve(conn, people["mgr"], req["id"])


# --- 시드·규정 검색 ---

def test_seed_is_idempotent_and_consistent(conn):
    def counts():
        return conn.execute(
            """SELECT (SELECT count(*) FROM employees) AS e, (SELECT count(*) FROM leave_requests) AS r,
                      (SELECT count(*) FROM policy_articles) AS p""").fetchone()

    seed.run(conn)
    first = counts()
    seed.run(conn)
    assert counts() == first == {"e": len(seed.EMPLOYEES), "r": len(seed.REQUESTS), "p": len(seed.POLICIES)}
    # 사용 연차는 승인된 신청 일수의 합과 같아야 한다
    assert conn.execute(
        """SELECT count(*) AS n FROM employees e
           WHERE used_leave_days <> (SELECT coalesce(sum(days), 0) FROM leave_requests
                                     WHERE employee_id = e.id AND status = 'APPROVED')""").fetchone()["n"] == 0
    # 모든 시드 신청의 days는 평일 계산과 일치해야 한다
    for r in conn.execute("SELECT start_date, end_date, days FROM leave_requests"):
        assert rules.count_weekdays(r["start_date"], r["end_date"]) == r["days"]


def test_search_policy(conn):
    seed.run(conn)
    hits = rules.search_policy(conn, ["경조사", "휴가"])
    assert (hits[0]["article_no"], hits[0]["title"]) == (5, "경조사 휴가")
    assert rules.search_policy(conn, ["주차장"]) == []
    assert rules.search_policy(conn, ["%", " "]) == []


def test_daily_chat_quota(conn):
    assert [main.use_quota(conn, 2) for _ in range(3)] == [True, True, False]
