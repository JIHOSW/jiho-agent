"""테스트는 실제 PostgreSQL에서 돈다. 개발 DB를 건드리지 않도록 같은 서버의 hr_test를 쓴다."""
import os
from datetime import date
from pathlib import Path
from types import SimpleNamespace

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

BACKEND = Path(__file__).resolve().parent.parent

_base = os.environ.get("DATABASE_URL", "postgresql://hr:hr@localhost:5432/hr")
_admin = make_url(_base.replace("postgres://", "postgresql://", 1)).set(drivername="postgresql+psycopg")
_test = _admin.set(database="hr_test")
_admin_engine = create_engine(_admin, isolation_level="AUTOCOMMIT")
with _admin_engine.connect() as conn:
    if not conn.scalar(text("SELECT 1 FROM pg_database WHERE datname = 'hr_test'")):
        conn.execute(text("CREATE DATABASE hr_test"))
_admin_engine.dispose()

# app.db가 엔진을 만들기 전에 주소를 바꿔 둔다
os.environ["DATABASE_URL"] = _test.render_as_string(hide_password=False)

from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402

from app.db import SessionLocal, engine  # noqa: E402
from app.models import Department, LeaveBalance, User  # noqa: E402
from app.services import Actor  # noqa: E402

YEAR = 2030
TODAY = date(YEAR, 3, 1)  # 금요일. 테스트의 "오늘"을 고정한다.


@pytest.fixture(scope="session", autouse=True)
def _schema():
    command.upgrade(Config(str(BACKEND / "alembic.ini")), "head")


@pytest.fixture
def db(_schema):
    with engine.begin() as conn:
        conn.execute(text(
            "TRUNCATE sessions, leave_requests, leave_balances, policy_articles, users, departments "
            "RESTART IDENTITY CASCADE"
        ))
    with SessionLocal() as session:
        yield session


@pytest.fixture
def world(db):
    """부서 2개, 부서마다 관리자 1명. 개발팀 직원 2명(15일, 3일), 영업팀 직원 1명."""
    dev, sales = Department(name="개발팀"), Department(name="영업팀")
    db.add_all([dev, sales])
    db.flush()

    def user(login, role, dept, granted=None):
        u = User(login_id=login, password_hash="x", name=login, role=role, department_id=dept.id)
        db.add(u)
        db.flush()
        if granted is not None:
            db.add(LeaveBalance(user_id=u.id, year=YEAR, granted_days=granted, used_days=0))
        return Actor(u.id, role, dept.id, login)

    w = SimpleNamespace(
        mgr_dev=user("mgr_dev", "MANAGER", dev),
        mgr_sales=user("mgr_sales", "MANAGER", sales),
        emp=user("emp", "EMPLOYEE", dev, granted=15),
        emp_low=user("emp_low", "EMPLOYEE", dev, granted=3),
        emp_sales=user("emp_sales", "EMPLOYEE", sales, granted=15),
    )
    db.commit()
    return w
