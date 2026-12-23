# ERD · 전체 구조 제안 (초안 v0.1)

| 항목 | 내용 |
|---|---|
| 문서 상태 | v0.2 (2026-12-09) · **승인됨**. E1은 SQLAlchemy + Alembic으로 결정, E2~E4는 제안대로 구현 |
| 전제 | [PRD](PRD.md)의 D1~D9 승인됨 |

## 1. ERD

```mermaid
erDiagram
    departments ||--o{ users : "소속"
    users ||--o{ sessions : "로그인"
    users ||--o{ leave_balances : "연도별 부여"
    users ||--o{ leave_requests : "신청"
    users ||--o{ leave_requests : "결재(decided_by)"

    departments {
        bigint id PK
        text name UK
    }
    users {
        bigint id PK
        text login_id UK
        text password_hash
        text name
        text role "EMPLOYEE | MANAGER"
        bigint department_id FK
        timestamptz created_at
    }
    sessions {
        text token_hash PK "쿠키 토큰의 SHA-256"
        bigint user_id FK
        timestamptz expires_at
        timestamptz created_at
    }
    leave_balances {
        bigint user_id PK,FK
        int year PK
        int granted_days
        int used_days
    }
    leave_requests {
        bigint id PK
        bigint user_id FK
        date start_date
        date end_date
        int days "주말 제외 일수"
        text status "PENDING | APPROVED | REJECTED"
        text reason
        text reject_reason
        bigint decided_by FK
        timestamptz decided_at
        timestamptz created_at
    }
    policy_articles {
        bigint id PK
        int article_no UK
        text title
        text content
        text keywords
    }
```

`policy_articles`는 다른 테이블과 관계가 없다.

## 2. 테이블별 제약 조건과 인덱스

업무 규칙을 애플리케이션 코드에서만 검사하지 않고, DB가 마지막 방어선이 되도록 제약 조건으로도 건다.

### departments
- `name` UNIQUE

### users
- `login_id` UNIQUE, `department_id` NOT NULL FK
- `CHECK (role IN ('EMPLOYEE','MANAGER'))`
- 부서당 관리자 1명: `UNIQUE INDEX (department_id) WHERE role = 'MANAGER'` (부분 유니크 인덱스)

### sessions
- 쿠키에는 무작위 토큰을, DB에는 그 해시만 저장한다. DB가 유출돼도 세션을 가로챌 수 없다.
- `user_id` FK `ON DELETE CASCADE`, 인덱스 `(user_id)`
- 만료 검사는 조회 시 `expires_at > now()`

### leave_balances
- PK `(user_id, year)` — 직원·연도당 한 행
- `CHECK (granted_days >= 0)`
- `CHECK (used_days BETWEEN 0 AND granted_days)` — 코드에 버그가 있어도 잔여가 음수가 될 수 없다
- 잔여 연차 = `granted_days - used_days`. `used_days`는 승인 트랜잭션에서만 늘어난다.

### leave_requests
- `CHECK (end_date >= start_date)`
- `CHECK (extract(year from start_date) = extract(year from end_date))` — D5
- `CHECK (days > 0)`
- `CHECK (status IN ('PENDING','APPROVED','REJECTED'))`
- 상태와 결재 정보의 일관성:
  대기 중이면 `decided_by`·`decided_at`이 모두 NULL, 처리됐으면 둘 다 NOT NULL
- 반려 사유 필수: `CHECK (status <> 'REJECTED' OR reject_reason IS NOT NULL)`
- **일정 중복 방지 (배타 제약)**:
  ```sql
  EXCLUDE USING gist (
      user_id WITH =,
      daterange(start_date, end_date, '[]') WITH &&
  ) WHERE (status IN ('PENDING','APPROVED'))
  ```
  같은 직원의 대기·승인 신청끼리 날짜가 하루라도 겹치면 INSERT가 실패한다. 동시에 두 번 신청해도 한 건만 들어간다. `btree_gist` 확장이 필요하다(Postgres 기본 포함, Neon 지원).
- 인덱스
  - `(user_id, start_date DESC)` — 내 신청 목록
  - `(created_at) WHERE status = 'PENDING'` — 관리자 대기 목록(부분 인덱스)
  - 배타 제약이 만드는 GiST 인덱스 — 중복 검사

### policy_articles
- `article_no` UNIQUE
- 검색(D2): `pg_trgm` 확장. 질문의 단어마다 `word_similarity(단어, title || ' ' || keywords || ' ' || content)`를 구해 합으로 순위를 매긴다. 임계값 아래면 "결과 없음"을 돌려준다.
- 구현하면서 바꾼 점: GIN trigram 인덱스는 만들지 않는다. 전체 조항의 점수를 계산하는 쿼리에는 쓰이지 않기 때문이다.

### 공통
- PK는 `bigint GENERATED ALWAYS AS IDENTITY`, 시각은 `timestamptz`.
- 역할·상태는 Postgres ENUM 타입 대신 `text + CHECK`. 값 추가 시 마이그레이션이 단순하다.

## 3. 트랜잭션 설계

### 연차 신청
```
BEGIN
  잔여 조회 (leave_balances)            → 부족하면 거절
  중복 조회 (leave_requests, 대기·승인)  → 겹치면 겹치는 신청 번호와 함께 거절
  INSERT leave_requests (PENDING)        → 동시 신청으로 배타 제약 위반 시 "중복"으로 변환
COMMIT
```
신청 시에는 차감하지 않는다. 대기 신청이 여러 건이면 합계가 잔여를 넘을 수 있고, 승인 시점 재검사가 이를 막는다.

### 승인
```
BEGIN
  SELECT ... FROM leave_requests WHERE id = :id FOR UPDATE     -- ① 신청서 행 잠금
    상태가 PENDING이 아니면 → 거절 ("이미 처리된 신청")
    신청자 부서 ≠ 관리자 부서면 → 거절
  SELECT ... FROM leave_balances WHERE (user_id, year) FOR UPDATE  -- ② 잔여 행 잠금
    granted_days - used_days < days 이면 → 거절 (상태는 PENDING 유지)
  UPDATE leave_balances SET used_days = used_days + :days
  UPDATE leave_requests SET status = 'APPROVED', decided_by, decided_at
COMMIT
```
- 두 관리자 요청이 동시에 와도 ①에서 한쪽이 기다리고, 잠금이 풀린 뒤 상태가 이미 APPROVED라 거절된다. 차감은 한 번만 일어난다.
- 같은 직원의 서로 다른 신청 두 건이 동시에 승인되면 ②에서 직렬화되어 잔여를 초과하지 않는다.
- 잠금 순서를 항상 신청서 → 잔여로 고정해 교착 상태를 피한다.
- 그래도 뚫리면 `used_days <= granted_days` CHECK가 트랜잭션을 실패시킨다.

### 반려
①과 같은 행 잠금 뒤 상태·사유·결재 정보를 갱신한다. 잔여는 건드리지 않는다.

## 4. 시드
- 고정 키(`login_id`, 부서명, `article_no`, 신청서 id)에 `INSERT ... ON CONFLICT DO NOTHING`. 여러 번 실행해도 행이 늘지 않는다.
- 부서 2개(개발팀·영업팀), 부서마다 관리자 1명 + 직원 4명, 올해·내년 `leave_balances`.
- 승인·대기 신청 몇 건. 승인 건은 `used_days`에 반영해 둔다.
- 잔여 1일인 직원 1명(거절 시연용).

## 5. 전체 구조

```
브라우저 (React)
   │  /api/*  (같은 출처, HttpOnly 세션 쿠키)
   ▼
frontend 컨테이너 (nginx: 정적 파일 + /api 프록시)
   ▼
backend 컨테이너 (FastAPI)
   ├─ auth      로그인·로그아웃·세션 조회
   ├─ chat      POST /api/chat → 에이전트 루프
   ├─ agent     Claude tool use 루프. 세션의 사용자·역할로 도구 목록을 정하고 실행
   ├─ services  업무 규칙(일수 계산·신청·승인·반려·규정 검색) ← pytest 대상, LLM 없음
   └─ db        연결 풀, 마이그레이션, 시드
   ▼
db 컨테이너 (PostgreSQL)  ← 배포 시에는 Neon
        ▲
        └ Claude API (backend에서만 호출)
```

- 권한: `agent`는 도구 실행 때 세션에서 꺼낸 `user_id·role·department_id`를 `services`에 넘긴다. 도구 입력 스키마에는 사용자 ID 필드가 없다.
- 기동 순서: `db` healthcheck 통과 → `backend`가 마이그레이션·시드 실행 후 서버 시작 → `frontend`.
- API: `POST /api/login`, `POST /api/logout`, `GET /api/me`, `GET /api/demo-accounts`, `POST /api/chat`.

### 폴더 구조
```
hr-agent/
├─ docker-compose.yml, .env.example, README.md
├─ backend/
│  ├─ app/        main.py, auth.py, chat.py, agent.py, services.py, db.py
│  ├─ migrations/ 001_init.sql ...
│  ├─ seed.sql
│  ├─ tests/
│  └─ Dockerfile
├─ frontend/      (Vite + React) src/, nginx.conf, Dockerfile
└─ docs/          PRD.md, ERD.md
```

## 6. 확인이 필요한 결정

| # | 항목 | 제안 | 대안 |
|---|---|---|---|
| E1 | DB 접근 방식 | ORM 없이 `psycopg` 3로 SQL을 직접 쓴다. 마이그레이션은 번호 붙은 `.sql` 파일을 순서대로 적용하는 짧은 스크립트(적용 이력은 `schema_migrations` 테이블) | SQLAlchemy + Alembic. 실무에서 더 흔하지만 SQL이 ORM 뒤에 가려진다 |
| E2 | 중복 방지 | 서비스 계층 검사 + 배타 제약(`btree_gist`) | 서비스 계층 검사만. 단순하지만 동시 신청에 뚫린다 |
| E3 | 사용 일수 | `leave_balances.used_days`에 저장하고 승인 때 증가 | 저장하지 않고 승인된 신청의 합으로 매번 계산. "승인 시 차감" 요건과 맞지 않는다 |
| E4 | Render 배포 | 백엔드 이미지가 빌드된 프론트엔드도 함께 서빙하는 단일 서비스(쿠키가 같은 출처에 머문다). 로컬 compose는 3개 컨테이너 그대로 | 프론트엔드를 정적 사이트로 따로 배포. 교차 출처 쿠키 설정이 필요하다 |
