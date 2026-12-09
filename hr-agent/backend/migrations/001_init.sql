CREATE EXTENSION IF NOT EXISTS btree_gist;  -- EXCLUDE 제약에서 employee_id(=)와 daterange(&&)를 함께 쓰기 위해
CREATE EXTENSION IF NOT EXISTS pg_trgm;     -- 규정 검색(ILIKE)용 트라이그램 인덱스

CREATE TABLE departments (
    id   int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL UNIQUE
);

CREATE TABLE employees (
    id                int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    department_id     int  NOT NULL REFERENCES departments (id),
    login_id          text NOT NULL UNIQUE,
    password_hash     text NOT NULL,
    name              text NOT NULL,
    role              text NOT NULL CHECK (role IN ('EMPLOYEE', 'MANAGER')),
    annual_leave_days int  NOT NULL CHECK (annual_leave_days >= 0),
    used_leave_days   int  NOT NULL DEFAULT 0,
    -- 코드에 버그가 있어도 연차가 초과 차감되지 않게 하는 마지막 방어선
    CONSTRAINT used_within_annual CHECK (used_leave_days BETWEEN 0 AND annual_leave_days)
);
CREATE INDEX employees_department_idx ON employees (department_id);
CREATE UNIQUE INDEX one_manager_per_department ON employees (department_id) WHERE role = 'MANAGER';

CREATE TABLE leave_requests (
    id            int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    employee_id   int  NOT NULL REFERENCES employees (id),
    start_date    date NOT NULL,
    end_date      date NOT NULL,
    days          int  NOT NULL CHECK (days > 0),  -- 주말을 뺀 일수, 신청 시점에 계산
    reason        text NOT NULL DEFAULT '',
    status        text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    reject_reason text,
    decided_by    int REFERENCES employees (id),
    decided_at    timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT valid_period CHECK (end_date >= start_date),
    CONSTRAINT decision_consistent CHECK (
        (status = 'PENDING' AND decided_by IS NULL AND decided_at IS NULL AND reject_reason IS NULL)
        OR (status = 'APPROVED' AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND reject_reason IS NULL)
        OR (status = 'REJECTED' AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND reject_reason <> '')
    ),
    -- 같은 직원의 대기·승인 신청끼리는 날짜가 하루도 겹칠 수 없다 (동시 신청도 DB가 막는다)
    CONSTRAINT no_overlapping_leave EXCLUDE USING gist (
        employee_id WITH =,
        daterange(start_date, end_date, '[]') WITH &&
    ) WHERE (status IN ('PENDING', 'APPROVED'))
);
CREATE INDEX leave_requests_employee_idx ON leave_requests (employee_id, start_date DESC);
CREATE INDEX leave_requests_pending_idx ON leave_requests (employee_id) WHERE status = 'PENDING';

CREATE TABLE policy_articles (
    id         int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    article_no int  NOT NULL UNIQUE,
    title      text NOT NULL,
    content    text NOT NULL
);
CREATE INDEX policy_articles_trgm_idx ON policy_articles USING gin ((title || ' ' || content) gin_trgm_ops);

CREATE TABLE sessions (
    token_hash  text PRIMARY KEY,  -- 토큰 원문은 쿠키에만 있고 DB에는 SHA-256 해시만 둔다
    employee_id int NOT NULL REFERENCES employees (id) ON DELETE CASCADE,
    expires_at  timestamptz NOT NULL
);

CREATE TABLE chat_messages (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    employee_id int   NOT NULL REFERENCES employees (id) ON DELETE CASCADE,
    role        text  NOT NULL CHECK (role IN ('user', 'assistant')),
    content     jsonb NOT NULL,  -- Claude API 콘텐츠 블록 배열 그대로
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_messages_employee_idx ON chat_messages (employee_id, id);
