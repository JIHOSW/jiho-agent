"""가상 데이터 시드. 여러 번 실행해도 행이 늘지 않는다.

실행: python -m app.seed
"""
from datetime import date, datetime, timedelta

import bcrypt
from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from .db import SessionLocal
from .models import Department, LeaveBalance, LeaveRequest, PolicyArticle, User
from .services import KST, count_weekdays, today_kst

DEMO_PASSWORD = "demo1234"
DEPARTMENTS = ["개발팀", "영업팀"]
# (아이디, 이름, 역할, 부서, 연간 연차 일수, 로그인 화면에 보일 설명)
USERS = [
    ("mgr_dev", "김도윤", "MANAGER", "개발팀", 0, "개발팀 신청 승인·반려"),
    ("emp_dev1", "이서연", "EMPLOYEE", "개발팀", 15, "연차 신청 시연"),
    ("emp_dev2", "박지후", "EMPLOYEE", "개발팀", 15, "잔여 1일 · 거절 시연"),
    ("emp_dev3", "최하은", "EMPLOYEE", "개발팀", 17, "대기 신청 1건"),
    ("emp_dev4", "정민준", "EMPLOYEE", "개발팀", 15, "반려 내역 1건"),
    ("mgr_sales", "한지우", "MANAGER", "영업팀", 0, "영업팀 신청 승인·반려"),
    ("emp_sales1", "오수아", "EMPLOYEE", "영업팀", 15, ""),
    ("emp_sales2", "윤태양", "EMPLOYEE", "영업팀", 16, "대기 신청 1건"),
    ("emp_sales3", "강예린", "EMPLOYEE", "영업팀", 15, ""),
    ("emp_sales4", "임건우", "EMPLOYEE", "영업팀", 20, ""),
]

# (조항 번호, 제목, 검색 키워드, 본문)
POLICIES = [
    (1, "목적", "취업규칙 휴가 규정 적용 범위",
     "이 규정은 가상 회사 한빛소프트 임직원의 휴가와 근무에 관한 기준을 정하는 것을 목적으로 한다. "
     "이 규정에 없는 사항은 근로기준법을 따른다."),
    (2, "연차 유급휴가 부여", "연차 일수 며칠 발생 근속 신입",
     "1년간 80% 이상 출근한 직원에게 15일의 연차 유급휴가를 부여한다. "
     "근속 3년 이상인 직원은 최초 1년을 초과하는 매 2년마다 1일을 더하되 총 25일을 넘지 않는다. "
     "입사 1년 미만인 직원은 1개월 개근할 때마다 1일의 연차가 발생한다."),
    (3, "연차 신청 절차", "연차 신청 방법 기한 며칠 전 사전",
     "연차를 쓰려는 직원은 사용일 3일 전까지 HR 에이전트로 신청해야 한다. "
     "부득이한 사유가 있으면 당일 오전 9시 전까지 부서 관리자에게 알리고 사후에 신청할 수 있다. "
     "토요일과 일요일은 연차 일수에 넣지 않는다."),
    (4, "연차 승인과 차감", "승인 반려 결재 관리자 차감 시기 변경",
     "연차 신청은 소속 부서 관리자가 승인하거나 반려한다. 연차는 승인된 때에 차감하며, "
     "대기 중인 신청은 잔여 연차에서 빼지 않는다. 관리자는 업무에 큰 지장이 있을 때에만 "
     "사유를 적어 반려할 수 있고, 이때 직원과 사용 시기를 다시 협의한다."),
    (5, "연차 이월과 소멸", "미사용 연차 이월 소멸 수당 보상",
     "해당 연도에 쓰지 못한 연차는 최대 5일까지 다음 해 3월 31일까지 이월해 쓸 수 있다. "
     "이월 기한이 지나면 소멸하며, 회사가 사용을 촉진했는데도 쓰지 않은 연차에는 수당을 지급하지 않는다."),
    (6, "경조사 휴가", "경조 결혼 사망 조의 출산 부고 장례 경조사 휴가 며칠",
     "경조사 휴가는 연차와 별도로 주는 유급휴가이며 일수는 다음과 같다. "
     "본인 결혼 5일, 자녀 결혼 1일, 배우자 출산 10일, "
     "부모 또는 배우자 사망 5일, 배우자의 부모 사망 5일, 조부모 또는 형제자매 사망 3일. "
     "경조사 휴가는 사유가 생긴 날부터 30일 안에 써야 하며 증빙 서류를 제출한다."),
    (7, "병가", "병가 아플 때 질병 부상 진단서 유급",
     "업무와 관계없는 질병이나 부상으로 근무할 수 없는 직원은 연간 30일까지 병가를 쓸 수 있다. "
     "이 가운데 처음 10일은 유급이고 나머지는 무급이다. "
     "병가가 연속 3일을 넘으면 의사의 진단서를 내야 한다."),
    (8, "출산휴가와 육아휴직", "출산 전후 휴가 육아 휴직 기간 자녀",
     "임신 중인 직원에게 출산 전후 90일(다태아는 120일)의 출산휴가를 준다. "
     "만 8세 이하 또는 초등학교 2학년 이하 자녀가 있는 직원은 자녀 1명당 최대 1년의 육아휴직을 신청할 수 있다."),
    (9, "근무 시간과 유연근무", "출근 퇴근 시간 시차출퇴근 코어타임 유연근무",
     "기본 근무 시간은 오전 9시부터 오후 6시까지이며 점심 휴게 시간은 1시간이다. "
     "직원은 오전 8시에서 10시 사이에 출근 시간을 고를 수 있고, 오전 10시부터 오후 4시까지는 "
     "모두가 근무하는 코어타임이다."),
    (10, "재택근무", "재택 원격 근무 횟수 신청",
     "직원은 부서 관리자의 승인을 받아 주 2일까지 재택근무를 할 수 있다. "
     "재택근무일에도 코어타임에는 메신저와 화상 회의로 연락이 닿아야 한다. "
     "입사 3개월 미만인 직원은 재택근무 대상에서 제외한다."),
    (11, "휴가 중 업무 연락", "휴가 중 연락 업무 인수인계 대직자",
     "휴가를 쓰는 직원은 휴가 전날까지 대직자를 정해 업무를 인계한다. "
     "회사는 긴급한 장애 대응을 빼고는 휴가 중인 직원에게 업무 연락을 하지 않는다."),
]


def _first_monday(year: int, month: int) -> date:
    d = date(year, month, 1)
    return d + timedelta(days=(7 - d.weekday()) % 7)


def _monday_after(today: date, days: int) -> date:
    """today + days 이후의 첫 월요일. 수요일까지 쓰는 신청이 해를 넘기면 한 주 미룬다."""
    d = today + timedelta(days=days)
    d += timedelta(days=(7 - d.weekday()) % 7)
    return d if (d + timedelta(days=2)).year == d.year else d + timedelta(days=7)


def _demo_requests(today: date) -> list[dict]:
    """시연용 신청 내역. 대기 신청은 2주 뒤 이후로 잡아 '다음 주' 시연과 겹치지 않게 한다."""
    y = today.year
    soon = _monday_after(today, 14)
    later = _monday_after(today, 21)

    def row(login, start, length, status, **extra):
        return {"login": login, "start": start, "end": start + timedelta(days=length - 1),
                "status": status, **extra}

    rows = [
        row("emp_dev1", _first_monday(y, 3), 2, "APPROVED", reason="개인 사정"),
        row("emp_dev3", soon, 1, "PENDING", reason="병원 진료"),
        row("emp_dev4", _first_monday(y, 6), 5, "REJECTED", reason="여행",
            reject_reason="분기 마감 주간이라 일정 조정이 필요합니다."),
        row("emp_sales1", _first_monday(y, 5), 3, "APPROVED", reason="가족 행사"),
        row("emp_sales2", later, 2, "PENDING", reason="이사"),
    ]
    # 박지후는 올해와 내년 모두 14일을 써서 잔여 1일이다 (연말에 시연해도 거절이 재현된다)
    for year in (y, y + 1):
        rows.append(row("emp_dev2", _first_monday(year, 2), 12, "APPROVED", reason="장기 휴가"))
        rows.append(row("emp_dev2", _first_monday(year, 8), 4, "APPROVED", reason="여름 휴가"))
    # 잔여 1일인 직원의 3일짜리 대기 신청: 승인 시점 재검사로 거절되는 것을 시연한다.
    # 위 승인 건과 겹치면 배타 제약에 걸리므로 한 주씩 미룬다.
    start = soon
    while any(r["login"] == "emp_dev2" and r["start"] <= start + timedelta(days=2) and r["end"] >= start
              for r in rows):
        start += timedelta(days=7)
    rows.append(row("emp_dev2", start, 3, "PENDING", reason="가족 여행"))
    return rows


def seed(db: Session, today: date | None = None) -> None:
    today = today or today_kst()
    # 서버 두 대가 동시에 시작해도 시드는 한 번에 하나만 돈다 (트랜잭션이 끝나면 풀린다)
    db.execute(text("SELECT pg_advisory_xact_lock(20261209)"))

    db.execute(insert(Department).values([{"name": n} for n in DEPARTMENTS])
               .on_conflict_do_nothing(index_elements=["name"]))
    dept_id = dict(db.execute(select(Department.name, Department.id)).all())

    existing = set(db.scalars(select(User.login_id)))
    new_users = [
        {
            "login_id": login, "name": name, "role": role, "department_id": dept_id[dept],
            # 사용자마다 솔트가 다르다. 이미 있는 계정은 다시 해시하지 않는다.
            "password_hash": bcrypt.hashpw(DEMO_PASSWORD.encode(), bcrypt.gensalt()).decode(),
        }
        for login, name, role, dept, _, _ in USERS if login not in existing
    ]
    if new_users:
        db.execute(insert(User).values(new_users).on_conflict_do_nothing(index_elements=["login_id"]))
    user_id = dict(db.execute(select(User.login_id, User.id)).all())

    # 신청 내역은 테이블이 비어 있을 때만 넣는다. 그때만 used_days에 승인분을 반영한다.
    requests = _demo_requests(today) if not db.scalar(select(func.count()).select_from(LeaveRequest)) else []
    used: dict[tuple[str, int], int] = {}
    for r in requests:
        r["days"] = count_weekdays(r["start"], r["end"])
        if r["status"] == "APPROVED":
            key = (r["login"], r["start"].year)
            used[key] = used.get(key, 0) + r["days"]

    db.execute(
        insert(LeaveBalance).values([
            {"user_id": user_id[login], "year": year, "granted_days": granted,
             "used_days": used.get((login, year), 0)}
            for login, _, role, _, granted, _ in USERS if role == "EMPLOYEE"
            for year in (today.year, today.year + 1)
        ]).on_conflict_do_nothing(index_elements=["user_id", "year"])
    )

    manager_of = {dept: user_id[login] for login, _, role, dept, _, _ in USERS if role == "MANAGER"}
    dept_of = {login: dept for login, _, _, dept, _, _ in USERS}
    for r in requests:
        decided = r["status"] != "PENDING"
        db.add(LeaveRequest(
            user_id=user_id[r["login"]], start_date=r["start"], end_date=r["end"], days=r["days"],
            status=r["status"], reason=r.get("reason"), reject_reason=r.get("reject_reason"),
            decided_by=manager_of[dept_of[r["login"]]] if decided else None,
            decided_at=datetime.now(KST) if decided else None,
        ))

    db.execute(
        insert(PolicyArticle).values([
            {"article_no": no, "title": title, "keywords": keywords, "content": content}
            for no, title, keywords, content in POLICIES
        ]).on_conflict_do_nothing(index_elements=["article_no"])
    )
    db.commit()


if __name__ == "__main__":
    with SessionLocal() as session:
        seed(session)
    print("seed: ok")
