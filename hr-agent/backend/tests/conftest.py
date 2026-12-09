import os

import psycopg
import pytest
from psycopg.rows import dict_row

# 데모 데이터를 건드리지 않도록 같은 서버의 별도 데이터베이스(hr_test)에서 돈다
BASE_URL = os.environ["DATABASE_URL"]
TEST_URL = BASE_URL.rsplit("/", 1)[0] + "/hr_test"
os.environ["DATABASE_URL"] = TEST_URL

from app import db  # noqa: E402  (DATABASE_URL을 바꾼 뒤에 불러와야 한다)


def connect():
    return psycopg.connect(TEST_URL, row_factory=dict_row)


@pytest.fixture(scope="session", autouse=True)
def _database():
    with psycopg.connect(BASE_URL, autocommit=True) as admin:
        admin.execute("DROP DATABASE IF EXISTS hr_test")
        admin.execute("CREATE DATABASE hr_test")
    with connect() as conn:
        db.migrate(conn)


@pytest.fixture
def conn(_database):
    with connect() as c:
        c.execute("TRUNCATE departments, employees, leave_requests, policy_articles, sessions, chat_messages, chat_usage "
                  "RESTART IDENTITY CASCADE")
        c.commit()
        yield c


@pytest.fixture
def people(conn):
    """개발팀(관리자 mgr, 직원 emp: 연차 15일 중 13일 사용 → 잔여 2일)과 영업팀 관리자 other_mgr."""
    def add(dept, name, role, annual=15, used=0):
        dept_id = conn.execute(
            "INSERT INTO departments (name) VALUES (%s) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id",
            (dept,)).fetchone()["id"]
        emp_id = conn.execute(
            """INSERT INTO employees (department_id, login_id, password_hash, name, role, annual_leave_days, used_leave_days)
               VALUES (%s, %s, 'x', %s, %s, %s, %s) RETURNING id""",
            (dept_id, name, name, role, annual, used)).fetchone()["id"]
        return {"id": emp_id, "name": name, "role": role, "department_id": dept_id, "department": dept}

    out = {
        "mgr": add("개발팀", "mgr", "MANAGER"),
        "emp": add("개발팀", "emp", "EMPLOYEE", used=13),
        "other_mgr": add("영업팀", "other_mgr", "MANAGER"),
    }
    conn.commit()
    return out
