"""가상 데이터. 여러 번 실행해도 중복으로 쌓이지 않는다."""
from datetime import timedelta

import bcrypt

from .rules import today_seoul

DEMO_PASSWORD = "demo1234"

# (부서, 아이디, 이름, 역할, 연간 연차)
EMPLOYEES = [
    ("개발팀", "dev_mgr", "강태윤", "MANAGER", 20),
    ("개발팀", "seoa", "김서아", "EMPLOYEE", 15),
    ("개발팀", "jihu", "박지후", "EMPLOYEE", 15),
    ("개발팀", "yerin", "최예린", "EMPLOYEE", 15),
    ("개발팀", "minjae", "정민재", "EMPLOYEE", 17),
    ("영업팀", "sales_mgr", "윤소희", "MANAGER", 20),
    ("영업팀", "doyun", "한도윤", "EMPLOYEE", 15),
    ("영업팀", "jian", "오지안", "EMPLOYEE", 15),
    ("영업팀", "chaewon", "임채원", "EMPLOYEE", 15),
]

# (아이디, 이번 주 월요일 기준 시작 주(음수=과거), 평일 일수, 상태, 사유)
# 승인분 합계가 used_leave_days가 된다. jihu는 잔여 1일, jian은 잔여 0일(거절 시나리오용).
REQUESTS = [
    ("seoa", -6, 3, "APPROVED", "가족 여행"),
    ("jihu", -20, 5, "APPROVED", "여름 휴가"),
    ("jihu", -10, 5, "APPROVED", "개인 사정"),
    ("jihu", -4, 4, "APPROVED", "이사"),
    ("yerin", 3, 2, "PENDING", "병원 검진"),
    ("minjae", -8, 5, "APPROVED", "해외 여행"),
    ("minjae", 4, 3, "REJECTED", "개인 사정"),
    ("minjae", 5, 1, "PENDING", "은행 업무"),
    ("doyun", -5, 2, "APPROVED", "가족 행사"),
    ("doyun", 3, 1, "PENDING", "자녀 학교 행사"),
    ("jian", -30, 5, "APPROVED", "봄 휴가"),
    ("jian", -18, 5, "APPROVED", "여름 휴가"),
    ("jian", -7, 5, "APPROVED", "개인 사정"),
]

POLICIES = [
    (1, "목적", "이 규정은 임직원의 휴가, 근무 형태 및 복무에 관한 기준을 정하는 것을 목적으로 한다."),
    (2, "연차 유급휴가의 부여", "1년간 80% 이상 출근한 직원에게 연 15일의 연차 유급휴가를 부여한다. 근속 3년 이상인 직원에게는 최초 1년을 초과하는 매 2년마다 1일을 가산하며, 가산 휴가를 포함한 총 일수는 25일을 한도로 한다."),
    (3, "연차 신청과 승인", "연차는 사용일 이전에 신청하여야 하며 소속 부서 관리자의 승인을 받아야 한다. 연차 일수는 주말을 제외한 근무일 기준으로 계산하고, 승인된 시점에 잔여 연차에서 차감한다. 반차 및 시간 단위 연차는 운영하지 않는다."),
    (4, "연차의 이월과 소멸", "해당 연도에 사용하지 못한 연차는 최대 5일까지 다음 연도로 이월할 수 있다. 이월된 연차는 다음 연도 3월 31일까지 사용하지 않으면 소멸한다."),
    (5, "경조사 휴가", "경조사 휴가는 유급으로 하며 일수는 다음과 같다. 본인 결혼 5일, 자녀 결혼 1일, 배우자 출산 10일, 부모·배우자·자녀 사망 5일, 조부모·형제자매 사망 3일. 경조사 휴가는 연차에서 차감하지 않으며, 사유 발생일로부터 30일 이내에 사용하여야 한다."),
    (6, "병가", "업무 외 질병이나 부상으로 근무가 어려운 직원은 연 30일 한도로 병가를 사용할 수 있다. 연속 3일 이상 사용할 때는 의료기관의 진단서를 제출하여야 한다. 병가 중 최초 10일은 유급, 이후는 무급으로 한다."),
    (7, "출산전후휴가와 육아휴직", "임신 중인 직원은 출산 전후 90일(다태아는 120일)의 출산전후휴가를 사용할 수 있다. 만 8세 이하 또는 초등학교 2학년 이하 자녀가 있는 직원은 자녀 1명당 최대 1년의 육아휴직을 신청할 수 있다."),
    (8, "재택근무", "직원은 소속 부서 관리자의 승인을 받아 주 2일까지 재택근무를 할 수 있다. 재택근무일에도 코어타임에는 업무 연락이 가능하여야 한다."),
    (9, "근무시간과 유연근무", "근무시간은 1일 8시간, 주 40시간으로 한다. 코어타임은 오전 10시부터 오후 4시까지이며, 직원은 오전 8시부터 10시 사이에 출근 시간을 선택할 수 있다."),
    (10, "공가", "예비군·민방위 훈련, 선거권 행사, 법원 출석 등 공적 의무를 이행하는 데 필요한 기간은 유급 공가로 처리한다. 공가는 연차에서 차감하지 않으며 증빙 서류를 제출하여야 한다."),
    (11, "휴가 중 업무 인계", "연속 3일 이상 휴가를 사용하는 직원은 휴가 시작 전까지 업무 대행자를 지정하고 진행 중인 업무를 인계하여야 한다."),
]


def run(conn):
    with conn.transaction():
        for no, title, content in POLICIES:
            conn.execute(
                """INSERT INTO policy_articles (article_no, title, content) VALUES (%s, %s, %s)
                   ON CONFLICT (article_no) DO UPDATE SET title = EXCLUDED.title, content = EXCLUDED.content""",
                (no, title, content),
            )
        if conn.execute("SELECT 1 FROM employees LIMIT 1").fetchone():
            return  # 직원·신청 내역은 처음 한 번만 넣는다

        password_hash = bcrypt.hashpw(DEMO_PASSWORD.encode(), bcrypt.gensalt()).decode()
        ids, dept_of, manager_of = {}, {}, {}
        for dept, login_id, name, role, annual in EMPLOYEES:
            dept_id = conn.execute(
                """INSERT INTO departments (name) VALUES (%s)
                   ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id""",
                (dept,),
            ).fetchone()["id"]
            ids[login_id] = conn.execute(
                """INSERT INTO employees (department_id, login_id, password_hash, name, role, annual_leave_days)
                   VALUES (%s, %s, %s, %s, %s, %s) RETURNING id""",
                (dept_id, login_id, password_hash, name, role, annual),
            ).fetchone()["id"]
            dept_of[login_id] = dept_id
            if role == "MANAGER":
                manager_of[dept_id] = ids[login_id]

        today = today_seoul()
        monday = today - timedelta(today.weekday())
        for login_id, week, days, status, reason in REQUESTS:
            start = monday + timedelta(weeks=week)
            decided = status != "PENDING"
            conn.execute(
                """INSERT INTO leave_requests
                       (employee_id, start_date, end_date, days, reason, status, reject_reason, decided_by, decided_at)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, CASE WHEN %s THEN now() END)""",
                (ids[login_id], start, start + timedelta(days - 1), days, reason, status,
                 "같은 기간에 팀 일정이 있습니다." if status == "REJECTED" else None,
                 manager_of[dept_of[login_id]] if decided else None, decided),
            )
            if status == "APPROVED":
                conn.execute("UPDATE employees SET used_leave_days = used_leave_days + %s WHERE id = %s",
                             (days, ids[login_id]))
