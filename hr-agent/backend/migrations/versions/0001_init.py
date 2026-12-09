"""초기 스키마: 부서·사용자·세션·연차·신청서·규정 조항

제약 조건과 인덱스를 그대로 읽을 수 있도록 DDL을 SQL로 적는다.

Revision ID: 0001
Revises:
"""
from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

STATEMENTS = [
    # 배타 제약에서 bigint 동등 비교(=)를 GiST로 쓰기 위한 확장
    "CREATE EXTENSION IF NOT EXISTS btree_gist",
    # 규정 조항 trigram 검색
    "CREATE EXTENSION IF NOT EXISTS pg_trgm",
    """
    CREATE TABLE departments (
        id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        name text NOT NULL UNIQUE
    )
    """,
    """
    CREATE TABLE users (
        id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        login_id      text NOT NULL UNIQUE,
        password_hash text NOT NULL,
        name          text NOT NULL,
        role          text NOT NULL,
        department_id bigint NOT NULL REFERENCES departments (id),
        created_at    timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT users_role_check CHECK (role IN ('EMPLOYEE', 'MANAGER'))
    )
    """,
    # 부분 유니크 인덱스: 부서마다 관리자는 한 명
    """
    CREATE UNIQUE INDEX users_one_manager_per_department
        ON users (department_id) WHERE role = 'MANAGER'
    """,
    # 관리자 대기 목록이 부서로 직원을 찾을 때 쓴다 (FK 컬럼에는 인덱스가 자동으로 생기지 않는다)
    "CREATE INDEX users_department_id_idx ON users (department_id)",
    """
    CREATE TABLE sessions (
        token_hash text PRIMARY KEY,
        user_id    bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        expires_at timestamptz NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX sessions_user_id_idx ON sessions (user_id)",
    """
    CREATE TABLE leave_balances (
        user_id      bigint NOT NULL REFERENCES users (id),
        year         int NOT NULL,
        granted_days int NOT NULL,
        used_days    int NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, year),
        CONSTRAINT leave_balances_granted_check CHECK (granted_days >= 0),
        -- 코드에 버그가 있어도 잔여 연차가 음수가 될 수 없다
        CONSTRAINT leave_balances_used_within_granted
            CHECK (used_days BETWEEN 0 AND granted_days)
    )
    """,
    """
    CREATE TABLE leave_requests (
        id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        user_id       bigint NOT NULL REFERENCES users (id),
        start_date    date NOT NULL,
        end_date      date NOT NULL,
        days          int NOT NULL,
        status        text NOT NULL DEFAULT 'PENDING',
        reason        text,
        reject_reason text,
        decided_by    bigint REFERENCES users (id),
        decided_at    timestamptz,
        created_at    timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT leave_requests_days_check CHECK (days > 0),
        CONSTRAINT leave_requests_status_check
            CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
        CONSTRAINT leave_requests_date_order CHECK (end_date >= start_date),
        CONSTRAINT leave_requests_same_year
            CHECK (extract(year FROM start_date) = extract(year FROM end_date)),
        -- 대기 중이면 결재 정보가 없고, 처리됐으면 결재자와 시각이 모두 있다
        CONSTRAINT leave_requests_decision_consistent CHECK (
            (status = 'PENDING' AND decided_by IS NULL AND decided_at IS NULL)
            OR (status <> 'PENDING' AND decided_by IS NOT NULL AND decided_at IS NOT NULL)
        ),
        CONSTRAINT leave_requests_reject_reason
            CHECK (status <> 'REJECTED' OR reject_reason IS NOT NULL),
        -- 배타 제약: 같은 직원의 대기·승인 신청끼리는 날짜가 하루도 겹칠 수 없다.
        -- 동시에 들어온 두 신청도 DB가 한 건만 받아 준다.
        CONSTRAINT leave_requests_no_overlap EXCLUDE USING gist (
            user_id WITH =,
            daterange(start_date, end_date, '[]') WITH &&
        ) WHERE (status IN ('PENDING', 'APPROVED'))
    )
    """,
    # 내 신청 목록
    "CREATE INDEX leave_requests_user_created_idx ON leave_requests (user_id, created_at DESC)",
    # 부분 인덱스: 관리자 대기 목록은 PENDING 행만 본다
    """
    CREATE INDEX leave_requests_pending_idx
        ON leave_requests (created_at) WHERE status = 'PENDING'
    """,
    """
    CREATE TABLE policy_articles (
        id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        article_no int NOT NULL UNIQUE,
        title      text NOT NULL,
        content    text NOT NULL,
        keywords   text NOT NULL DEFAULT ''
    )
    """,
    """
    CREATE INDEX policy_articles_trgm_idx ON policy_articles
        USING gin ((title || ' ' || keywords || ' ' || content) gin_trgm_ops)
    """,
]


def upgrade() -> None:
    for statement in STATEMENTS:
        op.execute(statement)


def downgrade() -> None:
    for table in (
        "policy_articles",
        "leave_requests",
        "leave_balances",
        "sessions",
        "users",
        "departments",
    ):
        op.execute(f"DROP TABLE IF EXISTS {table}")
