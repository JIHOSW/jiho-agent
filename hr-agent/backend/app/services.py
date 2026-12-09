"""업무 규칙. LLM 없이 동작하며 pytest가 직접 호출한다.

모든 함수는 서버 세션에서 만든 Actor를 받아 역할을 검사한다.
"""
import re
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import and_, extract, func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .models import LeaveBalance, LeaveRequest, User

KST = ZoneInfo("Asia/Seoul")
WEEKDAY_KO = "월화수목금토일"
STATUS_KO = {"PENDING": "대기", "APPROVED": "승인", "REJECTED": "반려"}
ACTIVE = ("PENDING", "APPROVED")
# pg_trgm word_similarity 합계가 이 값보다 낮으면 "규정에서 찾지 못함"으로 본다
POLICY_MIN_SCORE = 0.45


@dataclass(frozen=True)
class Actor:
    user_id: int
    role: str
    department_id: int
    name: str = ""


class RuleError(Exception):
    """업무 규칙 위반. 메시지는 사용자에게 그대로 보여 준다."""


class PermissionDenied(RuleError):
    pass


def today_kst() -> date:
    return datetime.now(KST).date()


def count_weekdays(start: date, end: date) -> int:
    """시작일~종료일 중 토·일을 뺀 일수. 공휴일은 고려하지 않는다."""
    return sum(
        (start + timedelta(days=i)).weekday() < 5 for i in range((end - start).days + 1)
    )


def fmt(d: date) -> str:
    return f"{d.isoformat()}({WEEKDAY_KO[d.weekday()]})"


def _require(actor: Actor, role: str) -> None:
    if actor.role != role:
        who = "관리자" if role == "MANAGER" else "직원"
        raise PermissionDenied(f"{who}만 할 수 있는 작업입니다.")


@contextmanager
def _tx(db: Session):
    try:
        yield
        db.commit()
    except BaseException:
        db.rollback()
        raise


def _request_dict(req: LeaveRequest) -> dict:
    return {
        "id": req.id,
        "start_date": fmt(req.start_date),
        "end_date": fmt(req.end_date),
        "days": req.days,
        "status": req.status,
        "status_ko": STATUS_KO[req.status],
        "reason": req.reason,
        "reject_reason": req.reject_reason,
    }


def _remaining(bal: LeaveBalance | None) -> int:
    return bal.granted_days - bal.used_days if bal else 0


# ── 직원 ──────────────────────────────────────────────────────────────


def get_balance(db: Session, actor: Actor, year: int | None = None) -> dict:
    _require(actor, "EMPLOYEE")
    year = year or today_kst().year
    with _tx(db):
        bal = db.get(LeaveBalance, (actor.user_id, year))
        if not bal:
            raise RuleError(f"{year}년에 부여된 연차가 없습니다.")
        pending = db.scalar(
            select(func.coalesce(func.sum(LeaveRequest.days), 0)).where(
                LeaveRequest.user_id == actor.user_id,
                LeaveRequest.status == "PENDING",
                extract("year", LeaveRequest.start_date) == year,
            )
        )
        return {
            "year": year,
            "granted_days": bal.granted_days,
            "used_days": bal.used_days,
            "remaining_days": _remaining(bal),
            "pending_days": int(pending),
        }


def create_leave_request(
    db: Session,
    actor: Actor,
    start: date,
    end: date,
    reason: str | None = None,
    today: date | None = None,
) -> dict:
    _require(actor, "EMPLOYEE")
    today = today or today_kst()
    if end < start:
        raise RuleError("종료일이 시작일보다 빠릅니다.")
    if start < today:
        raise RuleError(f"지난 날짜({fmt(start)})로는 신청할 수 없습니다. 오늘은 {fmt(today)}입니다.")
    if start.year != end.year:
        raise RuleError("연도를 넘는 신청은 할 수 없습니다. 연도별로 나누어 신청해 주세요.")
    days = count_weekdays(start, end)
    if days == 0:
        raise RuleError("신청 기간이 주말뿐이라 연차가 필요하지 않습니다.")

    with _tx(db):
        # 잔여 연차 = 부여 일수 - 승인된 사용 일수. 대기 중인 신청은 빼지 않는다.
        remaining = _remaining(db.get(LeaveBalance, (actor.user_id, start.year)))
        if remaining < days:
            raise RuleError(
                f"잔여 연차가 부족합니다. {start.year}년 잔여 {remaining}일, 신청 {days}일입니다."
            )
        clash = db.scalars(
            select(LeaveRequest)
            .where(
                LeaveRequest.user_id == actor.user_id,
                LeaveRequest.status.in_(ACTIVE),
                LeaveRequest.start_date <= end,
                LeaveRequest.end_date >= start,
            )
            .order_by(LeaveRequest.start_date)
        ).first()
        if clash:
            raise RuleError(
                f"{STATUS_KO[clash.status]} 상태인 신청 #{clash.id}"
                f"({fmt(clash.start_date)}~{fmt(clash.end_date)})와 날짜가 겹칩니다."
            )
        req = LeaveRequest(
            user_id=actor.user_id,
            start_date=start,
            end_date=end,
            days=days,
            status="PENDING",
            reason=(reason or "").strip() or None,
        )
        db.add(req)
        try:
            db.flush()
        except IntegrityError as e:
            # 위 조회와 INSERT 사이에 같은 직원의 다른 신청이 먼저 들어온 경우
            if e.orig.diag.constraint_name == "leave_requests_no_overlap":
                raise RuleError("방금 접수된 다른 신청과 날짜가 겹칩니다.") from e
            raise
        return {
            **_request_dict(req),
            "remaining_days": remaining,
            "remaining_after_approval": remaining - days,
        }


def list_my_requests(db: Session, actor: Actor) -> list[dict]:
    _require(actor, "EMPLOYEE")
    with _tx(db):
        rows = db.scalars(
            select(LeaveRequest)
            .where(LeaveRequest.user_id == actor.user_id)
            .order_by(LeaveRequest.start_date.desc())
            .limit(30)
        )
        return [_request_dict(r) for r in rows]


# ── 관리자 ────────────────────────────────────────────────────────────


def list_pending_requests(db: Session, actor: Actor) -> list[dict]:
    """자기 부서 직원의 대기 신청만 돌려준다."""
    _require(actor, "MANAGER")
    with _tx(db):
        rows = db.execute(
            select(LeaveRequest, User.name, LeaveBalance)
            .join(User, User.id == LeaveRequest.user_id)
            .outerjoin(
                LeaveBalance,
                and_(
                    LeaveBalance.user_id == LeaveRequest.user_id,
                    LeaveBalance.year == extract("year", LeaveRequest.start_date),
                ),
            )
            .where(
                User.department_id == actor.department_id,
                LeaveRequest.status == "PENDING",
            )
            .order_by(LeaveRequest.created_at, LeaveRequest.id)
        ).all()
        return [
            {
                **_request_dict(req),
                "employee_name": name,
                "remaining_days": _remaining(bal),
                "can_approve": _remaining(bal) >= req.days,
            }
            for req, name, bal in rows
        ]


def _lock_pending_request(db: Session, actor: Actor, request_id: int) -> tuple[LeaveRequest, User]:
    """신청서 행을 잠그고(FOR UPDATE) 부서와 상태를 확인한다.

    같은 신청을 동시에 처리하려는 두 번째 트랜잭션은 여기서 기다렸다가,
    첫 번째가 커밋한 뒤의 상태(이미 처리됨)를 읽게 된다.
    """
    req = db.scalars(
        select(LeaveRequest)
        .where(LeaveRequest.id == request_id)
        .with_for_update()
        # 세션에 이미 올라와 있는 객체라도 잠금 후의 최신 값으로 덮어쓴다
        .execution_options(populate_existing=True)
    ).first()
    owner = db.get(User, req.user_id) if req else None
    # 다른 부서의 신청은 존재 여부도 알려 주지 않는다
    if not req or owner.department_id != actor.department_id:
        raise RuleError(f"신청 #{request_id}을 찾을 수 없습니다. 자기 부서의 신청만 처리할 수 있습니다.")
    if req.status != "PENDING":
        raise RuleError(f"신청 #{req.id}은 이미 {STATUS_KO[req.status]} 처리된 신청입니다.")
    return req, owner


def approve_leave_request(db: Session, actor: Actor, request_id: int) -> dict:
    """승인과 차감을 한 트랜잭션으로 처리한다. 잠금 순서는 항상 신청서 → 잔여."""
    _require(actor, "MANAGER")
    with _tx(db):
        req, owner = _lock_pending_request(db, actor, request_id)
        bal = db.scalars(
            select(LeaveBalance)
            .where(
                LeaveBalance.user_id == req.user_id,
                LeaveBalance.year == req.start_date.year,
            )
            .with_for_update()
            .execution_options(populate_existing=True)
        ).first()
        # 승인 시점 재검사: 신청 뒤에 다른 신청이 먼저 승인됐을 수 있다
        remaining = _remaining(bal)
        if remaining < req.days:
            raise RuleError(
                f"{owner.name}님의 잔여 연차({remaining}일)가 신청 일수({req.days}일)보다 적어 "
                f"승인할 수 없습니다. 신청 #{req.id}은 대기 상태로 남습니다."
            )
        bal.used_days += req.days
        req.status = "APPROVED"
        req.decided_by = actor.user_id
        req.decided_at = datetime.now(KST)
        db.flush()
        return {
            **_request_dict(req),
            "employee_name": owner.name,
            "remaining_before": remaining,
            "remaining_days": remaining - req.days,
        }


def reject_leave_request(db: Session, actor: Actor, request_id: int, reason: str) -> dict:
    _require(actor, "MANAGER")
    reason = (reason or "").strip()
    if not reason:
        raise RuleError("반려하려면 사유가 필요합니다.")
    with _tx(db):
        req, owner = _lock_pending_request(db, actor, request_id)
        req.status = "REJECTED"
        req.reject_reason = reason
        req.decided_by = actor.user_id
        req.decided_at = datetime.now(KST)
        db.flush()
        return {**_request_dict(req), "employee_name": owner.name}


# ── 규정 ──────────────────────────────────────────────────────────────

_POLICY_SQL = text(
    """
    SELECT a.article_no, a.title, a.content,
           sum(word_similarity(t.token, a.title || ' ' || a.keywords || ' ' || a.content)) AS score
    FROM policy_articles a
    CROSS JOIN unnest(CAST(:tokens AS text[])) AS t(token)
    GROUP BY a.id
    HAVING sum(word_similarity(t.token, a.title || ' ' || a.keywords || ' ' || a.content)) >= :min_score
    ORDER BY score DESC, a.article_no
    LIMIT :limit
    """
)


def search_policy(db: Session, query: str, limit: int = 3) -> list[dict]:
    """질문을 단어로 나눠 조항별 trigram 유사도 합으로 순위를 매긴다."""
    tokens = list(dict.fromkeys(t for t in re.findall(r"[0-9A-Za-z가-힣]+", query or "") if len(t) >= 2))
    if not tokens:
        return []
    with _tx(db):
        rows = db.execute(
            _POLICY_SQL, {"tokens": tokens[:12], "min_score": POLICY_MIN_SCORE, "limit": limit}
        ).all()
        # "휴가"처럼 흔한 단어 하나만 맞은 조항은 뺀다: 1위 점수의 60% 미만은 버린다
        return [
            {
                "article_no": r.article_no,
                "title": r.title,
                "content": r.content,
                "score": round(float(r.score), 2),
            }
            for r in rows
            if r.score >= rows[0].score * 0.6
        ]
