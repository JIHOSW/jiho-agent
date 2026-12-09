"""업무 규칙. LLM과 무관하며, 모든 권한 검사는 세션에서 온 user를 기준으로 여기서 한다."""
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from psycopg.errors import ExclusionViolation


class RuleError(Exception):
    """업무 규칙 위반. 메시지를 그대로 사용자에게 보여 준다."""


def today_seoul() -> date:
    return datetime.now(ZoneInfo("Asia/Seoul")).date()


def count_weekdays(start: date, end: date) -> int:
    return sum((start + timedelta(n)).weekday() < 5 for n in range((end - start).days + 1))


def get_balance(conn, employee_id: int) -> dict:
    return conn.execute(
        """SELECT annual_leave_days AS annual, used_leave_days AS used,
                  annual_leave_days - used_leave_days AS remaining
           FROM employees WHERE id = %s""",
        (employee_id,),
    ).fetchone()


def create_request(conn, user: dict, start: date, end: date, reason: str = "", today: date | None = None) -> dict:
    if end < start:
        raise RuleError("종료일이 시작일보다 빠릅니다.")
    if start < (today or today_seoul()):
        raise RuleError("지난 날짜에는 연차를 신청할 수 없습니다.")
    days = count_weekdays(start, end)
    if days == 0:
        raise RuleError("신청 기간에 평일이 없습니다. 주말은 연차 일수에서 제외됩니다.")
    try:
        with conn.transaction():
            remaining = get_balance(conn, user["id"])["remaining"]
            if days > remaining:
                raise RuleError(f"잔여 연차가 부족합니다. 신청 {days}일, 잔여 {remaining}일입니다.")
            clash = conn.execute(
                """SELECT id, start_date, end_date, status FROM leave_requests
                   WHERE employee_id = %s AND status IN ('PENDING', 'APPROVED')
                     AND daterange(start_date, end_date, '[]') && daterange(%s, %s, '[]')
                   LIMIT 1""",
                (user["id"], start, end),
            ).fetchone()
            if clash:
                raise RuleError(
                    f"기존 신청 #{clash['id']}({clash['start_date']}~{clash['end_date']}, {clash['status']})과 날짜가 겹칩니다."
                )
            return conn.execute(
                """INSERT INTO leave_requests (employee_id, start_date, end_date, days, reason)
                   VALUES (%s, %s, %s, %s, %s)
                   RETURNING id, start_date, end_date, days, status""",
                (user["id"], start, end, days, reason),
            ).fetchone()
    except ExclusionViolation:  # 위 조회와 INSERT 사이에 동시 신청이 끼어든 경우
        raise RuleError("기존 신청과 날짜가 겹칩니다.") from None


def list_my_requests(conn, user: dict) -> list[dict]:
    return conn.execute(
        """SELECT id, start_date, end_date, days, reason, status, reject_reason
           FROM leave_requests WHERE employee_id = %s ORDER BY start_date DESC""",
        (user["id"],),
    ).fetchall()


def _require_manager(user: dict):
    if user["role"] != "MANAGER":
        raise RuleError("관리자만 할 수 있는 작업입니다.")


def list_pending(conn, user: dict) -> list[dict]:
    _require_manager(user)
    return conn.execute(
        """SELECT lr.id, e.name AS employee, lr.start_date, lr.end_date, lr.days, lr.reason,
                  e.annual_leave_days - e.used_leave_days AS employee_remaining
           FROM leave_requests lr JOIN employees e ON e.id = lr.employee_id
           WHERE lr.status = 'PENDING' AND e.department_id = %s
           ORDER BY lr.start_date""",
        (user["department_id"],),
    ).fetchall()


def _lock_pending(conn, user: dict, request_id: int) -> dict:
    """신청 행을 잠그고 결재 가능한지 검사한다. 호출자가 트랜잭션 안에서 불러야 한다."""
    _require_manager(user)
    req = conn.execute(
        """SELECT lr.id, lr.employee_id, lr.days, lr.status, e.department_id, e.name AS employee
           FROM leave_requests lr JOIN employees e ON e.id = lr.employee_id
           WHERE lr.id = %s FOR UPDATE OF lr""",
        (request_id,),
    ).fetchone()
    # 다른 부서의 신청은 존재 여부도 알려 주지 않는다
    if not req or req["department_id"] != user["department_id"]:
        raise RuleError(f"신청 #{request_id}을(를) 찾을 수 없습니다.")
    if req["employee_id"] == user["id"]:
        raise RuleError("본인의 신청은 직접 결재할 수 없습니다.")
    if req["status"] != "PENDING":
        raise RuleError(f"신청 #{request_id}은(는) 이미 처리되었습니다({req['status']}).")
    return req


def approve(conn, user: dict, request_id: int) -> dict:
    with conn.transaction():
        req = _lock_pending(conn, user, request_id)
        # 같은 직원의 다른 신청이 동시에 승인돼도 잔여 연차를 정확히 보도록 직원 행도 잠근다
        remaining = conn.execute(
            "SELECT annual_leave_days - used_leave_days AS remaining FROM employees WHERE id = %s FOR UPDATE",
            (req["employee_id"],),
        ).fetchone()["remaining"]
        if req["days"] > remaining:
            raise RuleError(f"{req['employee']}님의 잔여 연차가 부족해 승인할 수 없습니다. 신청 {req['days']}일, 잔여 {remaining}일입니다.")
        conn.execute(
            "UPDATE employees SET used_leave_days = used_leave_days + %s WHERE id = %s",
            (req["days"], req["employee_id"]),
        )
        conn.execute(
            "UPDATE leave_requests SET status = 'APPROVED', decided_by = %s, decided_at = now() WHERE id = %s",
            (user["id"], request_id),
        )
        return {"id": request_id, "employee": req["employee"], "status": "APPROVED",
                "deducted_days": req["days"], "employee_remaining": remaining - req["days"]}


def reject(conn, user: dict, request_id: int, reason: str) -> dict:
    if not reason.strip():
        raise RuleError("반려 사유가 필요합니다.")
    with conn.transaction():
        req = _lock_pending(conn, user, request_id)
        conn.execute(
            """UPDATE leave_requests SET status = 'REJECTED', reject_reason = %s, decided_by = %s, decided_at = now()
               WHERE id = %s""",
            (reason.strip(), user["id"], request_id),
        )
        return {"id": request_id, "employee": req["employee"], "status": "REJECTED", "reject_reason": reason.strip()}


def search_policy(conn, keywords: list[str]) -> list[dict]:
    """키워드가 제목·본문에 들어 있는 조항을 찾는다. 제목에 맞은 키워드가 많은 조항이 먼저 온다."""
    words = [w for k in keywords if (w := k.strip().replace("%", "").replace("_", ""))]
    if not words:
        return []
    return conn.execute(
        """SELECT article_no, title, content FROM policy_articles
           WHERE title || ' ' || content ILIKE ANY (%(patterns)s)
           ORDER BY (SELECT count(*) FROM unnest(%(patterns)s::text[]) p WHERE title ILIKE p) DESC,
                    (SELECT count(*) FROM unnest(%(patterns)s::text[]) p WHERE content ILIKE p) DESC,
                    article_no
           LIMIT 3""",
        {"patterns": [f"%{w}%" for w in words]},
    ).fetchall()
