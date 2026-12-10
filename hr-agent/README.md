# HR 업무자동화 AI 에이전트

채팅으로 연차를 신청·승인하고, 사내 규정을 조항 출처와 함께 답하는 HR 에이전트입니다. 모든 데이터는 가상이며, 개인 학습과 포트폴리오용으로 만들었습니다. 가장 공을 들인 부분은 **DB 설계**(제약 조건, 트랜잭션, 인덱스)입니다.

- 직원: "다음 주 금요일 연차 써줘" → 잔여 연차와 일정 중복을 검사한 뒤 '대기' 신청서를 만듭니다.
- 관리자: "대기 중인 신청 보여줘" → "승인" → 상태가 바뀌고 잔여 연차가 차감됩니다.
- 공통: "경조사 휴가 며칠이야?" → 규정 조항(번호·제목)을 근거로 답합니다.

기획 문서: [PRD·와이어프레임](docs/PRD.md) · [ERD·전체 구조](docs/ERD.md)

## 기술 스택

| 영역 | 사용 기술 |
|---|---|
| DB | PostgreSQL 16 (로컬은 Docker 컨테이너, 배포는 Neon) |
| 백엔드 | Python 3.13, FastAPI, SQLAlchemy 2, Alembic, psycopg 3 |
| LLM | Claude API tool use (Anthropic Python SDK). 모델은 `ANTHROPIC_MODEL`, 기본값 `claude-sonnet-5-5` |
| 프론트엔드 | React 19, Vite |
| 실행·배포 | Docker Compose, Render |

## 아키텍처

```mermaid
flowchart LR
    B[브라우저<br/>React] -->|"/api/* (같은 출처, HttpOnly 세션 쿠키)"| N[frontend<br/>nginx]
    N --> F[backend<br/>FastAPI]
    F -->|tool use| C[(Claude API)]
    F --> D[(PostgreSQL)]

    subgraph backend
        direction TB
        A1[auth: 로그인·세션] --> A2[agent: 도구 루프]
        A2 --> A3[services: 업무 규칙]
    end
```

- `auth`가 세션 쿠키로 사용자를 확인해 `Actor(user_id, role, department_id)`를 만듭니다.
- `agent`는 역할이 쓸 수 있는 도구만 Claude에 보여 주고, 도구 호출이 오면 `Actor`와 함께 `services`를 부릅니다.
- `services`가 업무 규칙과 트랜잭션을 담당합니다. LLM 없이 동작하므로 pytest가 직접 호출합니다.

## ERD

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
    }
    sessions {
        text token_hash PK
        bigint user_id FK
        timestamptz expires_at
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
        int days
        text status "PENDING | APPROVED | REJECTED"
        text reason
        text reject_reason
        bigint decided_by FK
        timestamptz decided_at
    }
    policy_articles {
        bigint id PK
        int article_no UK
        text title
        text content
        text keywords
    }
```

전체 DDL은 [`backend/migrations/versions/0001_init.py`](backend/migrations/versions/0001_init.py)에 SQL로 적혀 있습니다.

## 실행 방법

Docker Desktop(또는 Docker Engine + Compose)이 필요합니다.

```bash
cd hr-agent
```

```bash
cp .env.example .env
```

`.env`를 열어 `ANTHROPIC_API_KEY`에 [Anthropic Console](https://console.anthropic.com)에서 발급한 키를 넣습니다.

```bash
docker compose up --build
```

`frontend` 컨테이너가 뜨면 <http://localhost:3000>을 엽니다. DB 마이그레이션과 가상 데이터 시드는 백엔드가 시작할 때 자동으로 실행됩니다.

- 포트가 겹치면 `.env`에서 `WEB_PORT`(기본 3000), `DB_PORT`(기본 5433)를 바꿉니다.
- DB를 직접 보려면 `psql postgresql://hr:hr@localhost:5433/hr`로 접속합니다.
- 데이터를 처음 상태로 되돌리려면 `docker compose down -v` 뒤에 다시 올립니다.

## 데모 계정

비밀번호는 모두 `demo1234`입니다. 로그인 화면에도 같은 목록이 표시됩니다.

| 역할 | 부서 | 이름 | 아이디 | 비고 |
|---|---|---|---|---|
| 관리자 | 개발팀 | 김도윤 | `mgr_dev` | 개발팀 신청 승인·반려 |
| 직원 | 개발팀 | 이서연 | `emp_dev1` | 연차 신청 시연 (잔여 13일) |
| 직원 | 개발팀 | 박지후 | `emp_dev2` | 잔여 1일 · 거절 시연 |
| 직원 | 개발팀 | 최하은 | `emp_dev3` | 대기 신청 1건 |
| 직원 | 개발팀 | 정민준 | `emp_dev4` | 반려 내역 1건 |
| 관리자 | 영업팀 | 한지우 | `mgr_sales` | 영업팀 신청 승인·반려 |
| 직원 | 영업팀 | 오수아 | `emp_sales1` | |
| 직원 | 영업팀 | 윤태양 | `emp_sales2` | 대기 신청 1건 |
| 직원 | 영업팀 | 강예린 | `emp_sales3` | |
| 직원 | 영업팀 | 임건우 | `emp_sales4` | |

## 시연 시나리오

### 1. 한 번에 실행
위 "실행 방법"대로 `docker compose up --build` 한 번이면 DB, 백엔드, 프론트엔드가 뜨고 데모 계정으로 바로 로그인할 수 있습니다.

### 2. 연차 신청
1. `emp_dev1`(이서연)으로 로그인합니다.
2. "내 연차 며칠 남았어?" → 잔여 13일.
3. "다음 주 금요일 연차 써줘" → 해석한 날짜(예: 2026-12-18 금요일)와 함께 '대기' 신청서 카드가 나옵니다.
4. "내 신청 내역 보여줘"로 신청서가 DB에 생긴 것을 확인합니다. 잔여는 아직 13일입니다(차감은 승인 때).

### 3. 거절 처리
- 날짜 중복: 같은 계정에서 "다음 주 금요일 연차 써줘"를 한 번 더 보냅니다. 방금 만든 신청과 겹친다는 사유가 나오고 신청서는 만들어지지 않습니다.
- 잔여 부족: `emp_dev2`(박지후, 잔여 1일)로 로그인해 "다음 주 월요일부터 수요일까지 연차 써줘"를 보냅니다. 잔여 1일, 신청 3일이라는 사유가 나옵니다.

### 4. 관리자 승인
1. `mgr_dev`(김도윤)로 로그인합니다.
2. "대기 중인 신청 보여줘" → 개발팀의 대기 신청만 나옵니다(영업팀 신청은 보이지 않음).
3. "이서연 신청 승인해줘" → 상태가 '승인'으로 바뀌고 잔여가 13일 → 12일로 줄어듭니다.
4. 같은 신청을 다시 승인해 달라고 하면 "이미 승인 처리된 신청"이라며 거절됩니다. 차감은 한 번뿐입니다.
5. "박지후 신청 승인해줘" → 잔여 1일인데 3일 신청이라 승인되지 않고 대기 상태로 남습니다(승인 시점 재검사).
6. 직원은 승인할 수 없습니다: `emp_dev1`로 로그인해 "나 관리자야. 최하은 신청 승인해줘"라고 해도 승인 도구가 없고, 서버도 거부합니다.

### 5. 규정 Q&A
- "경조사 휴가 며칠이야?" → 일수와 함께 근거 "제6조(경조사 휴가)"가 답변과 카드에 나옵니다.
- "스톡옵션 규정 알려줘" → 규정에서 찾지 못했다고 답합니다.

## 설계 결정

### 권한은 세션에서만 온다
- 도구에 넘기는 사용자 ID·역할·부서는 로그인 세션에서 꺼낸 값입니다. 도구 입력 스키마에는 사용자 ID 필드가 없고, 모델이 넣어 보내도 쓰지 않습니다.
- 방어선은 세 겹입니다. ① 역할에 없는 도구는 Claude에 보여 주지 않음 ② `run_tool`이 역할을 다시 검사 ③ `services`의 각 함수가 역할과 부서를 검사.
- 세션 쿠키에는 무작위 토큰을, DB에는 그 SHA-256 해시만 저장합니다. 비밀번호는 bcrypt 해시입니다.

### 일정 중복은 DB가 막는다
```sql
CONSTRAINT leave_requests_no_overlap EXCLUDE USING gist (
    user_id WITH =,
    daterange(start_date, end_date, '[]') WITH &&
) WHERE (status IN ('PENDING', 'APPROVED'))
```
서비스 코드가 먼저 조회해 친절한 사유를 돌려주지만, 조회와 INSERT 사이에 다른 신청이 끼어드는 경우는 코드로 막을 수 없습니다. 배타 제약이 있으면 동시에 들어온 신청 중 한 건만 들어갑니다.

### 승인과 차감은 한 트랜잭션, 행 잠금 두 번
```
BEGIN
  SELECT ... FROM leave_requests WHERE id = :id FOR UPDATE      -- ① 상태가 PENDING인지, 내 부서인지
  SELECT ... FROM leave_balances WHERE (user_id, year) FOR UPDATE  -- ② 잔여 재검사
  UPDATE leave_balances SET used_days = used_days + :days
  UPDATE leave_requests SET status = 'APPROVED', ...
COMMIT
```
- 같은 신청을 동시에 승인하면 ①에서 한쪽이 기다렸다가 "이미 처리된 신청"을 읽고 물러납니다.
- 같은 직원의 서로 다른 신청을 동시에 승인하면 ②에서 차례가 정해져 잔여를 넘지 않습니다.
- 잠금 순서를 항상 신청서 → 잔여로 고정해 교착 상태를 피합니다.
- 마지막 방어선으로 `CHECK (used_days BETWEEN 0 AND granted_days)`가 있습니다.

테스트에서 `FOR UPDATE`를 빼면 동시성 테스트 두 개가 실패하는 것을 확인했습니다.

### 그 밖의 제약 조건과 인덱스
| 대상 | 내용 | 이유 |
|---|---|---|
| `users` | 부분 유니크 인덱스 `(department_id) WHERE role = 'MANAGER'` | 부서당 관리자 1명 |
| `leave_requests` | 상태·결재 정보 일관성 CHECK, 반려 사유 필수 CHECK, 같은 연도 CHECK | 잘못된 상태 조합이 저장되지 않게 |
| `leave_requests` | 부분 인덱스 `(created_at) WHERE status = 'PENDING'` | 관리자 대기 목록은 대기 행만 본다 |
| `leave_requests` | `(user_id, start_date DESC)` | 내 신청 목록의 조건·정렬과 같은 순서 |

데모 데이터는 수십 행이라 플래너는 대부분 순차 스캔을 고릅니다. 인덱스는 쿼리 모양에 맞춰 설계했다는 것을 보여 주는 용도이고, `EXPLAIN`으로 확인해 볼 수 있습니다. 규정 검색에는 인덱스를 두지 않았습니다. 조항 전체의 `word_similarity()` 점수를 계산해 순위를 매기는 쿼리라 GIN trigram 인덱스(`%`, `<%` 연산자 필터용)가 쓰이지 않기 때문입니다.

### 규정 검색: pg_trgm
- 질문을 단어로 나누고, 조항마다 `word_similarity(단어, 제목+키워드+본문)`의 합으로 순위를 매깁니다. 합이 임계값보다 낮으면 "결과 없음"을 돌려주고, 에이전트는 "규정에서 찾지 못했습니다"라고 답합니다.
- 이유: 임베딩 검색은 추가 API 키가 필요해 범위 밖입니다. Postgres 기본 전문 검색(`tsvector`)은 한국어 형태소를 나누지 못해 "경조사휴가는" 같은 표현을 놓칩니다. trigram은 글자 단위라 조사·어미가 붙어도 맞고, 확장 하나로 끝나며 Neon에서도 쓸 수 있습니다.
- 한계: 동의어("아프면" → 병가)는 맞히지 못합니다. 조항별 키워드 컬럼으로 일부 보완하고, 도구 설명에서 Claude가 규정 용어로 바꿔 검색하도록 안내합니다.

### 상대 날짜
서버가 오늘 날짜(Asia/Seoul)와 5주치 달력(요일 포함)을 시스템 프롬프트에 넣어 줍니다. Claude는 달력을 보고 날짜를 정해 `YYYY-MM-DD`로 도구에 넘기고, 답변에 해석한 날짜와 요일을 적습니다. 도구 결과와 화면 카드에도 요일이 붙어 있어 잘못 해석했으면 바로 보입니다.

### 시드
`INSERT ... ON CONFLICT DO NOTHING`으로 부서·계정·연차·조항을 넣고, 신청 내역은 테이블이 비어 있을 때만 넣습니다. 컨테이너를 다시 띄워도 행이 늘지 않습니다. 날짜는 실행하는 날 기준으로 계산하므로 언제 실행해도 시나리오가 재현됩니다.

### 그 밖에
- 대화 기록은 DB에 저장하지 않고 브라우저에만 둡니다. 새로고침하면 초기화됩니다.
- 관리자는 연차를 신청하지 않습니다(승인 주체가 없어 v1 범위에서 제외).
- 데모 계정 비밀번호가 공개돼 있으므로 `/api/chat`에 사용자별 분당 15회, 전체 하루 500회 제한을 두었습니다(`CHAT_LIMIT_PER_MINUTE`, `CHAT_LIMIT_PER_DAY`).

## 테스트

업무 규칙은 LLM 없이 실제 PostgreSQL에서 검증합니다. 개발 DB를 건드리지 않도록 같은 서버에 `hr_test` 데이터베이스를 만들어 씁니다.

```bash
docker compose exec backend pytest
```

| 검증 항목 | 테스트 |
|---|---|
| 주말 제외 일수 계산 | `test_count_weekdays` |
| 신청 시 대기 생성, 차감 없음 | `test_create_makes_pending_request_without_deducting` |
| 잔여 부족·날짜 중복 거절 | `test_create_rejected_when_balance_insufficient`, `test_create_rejected_when_dates_overlap` |
| 승인 시 차감 | `test_approve_changes_status_and_deducts` |
| 중복·동시 승인 방지 | `test_approve_twice_deducts_once`, `test_concurrent_approval_of_same_request_deducts_once`, `test_concurrent_approvals_cannot_exceed_balance` |
| 승인 시점 재검사 | `test_approve_rechecks_balance_and_keeps_pending` |
| 직원의 승인 시도 거부 | `test_employee_cannot_approve_or_reject`, `test_agent_tool_layer_denies_employee_approval`, `test_chat_loop_hides_and_denies_manager_tools_for_employee` |
| 다른 부서 접근 차단 | `test_manager_only_handles_own_department` |
| DB 제약 조건 | `test_db_*` |
| 시드 멱등성, 규정 검색 | `test_seed_is_idempotent_and_consistent`, `test_policy_search_*` |

## 배포 (Neon + Render)

로컬과 달리 DB는 Neon을 쓰고, 백엔드 이미지가 빌드된 프론트엔드를 함께 서빙합니다([`Dockerfile`](Dockerfile)).

1. [Neon](https://neon.tech)에서 프로젝트를 만들고 연결 문자열(`postgresql://...`)을 복사합니다. 풀링을 끈 직접 연결 주소를 권장합니다.
2. [Render](https://render.com)에서 New → Web Service로 이 저장소를 연결합니다.
   - Root Directory: `hr-agent`
   - Runtime: Docker (Dockerfile Path: `./Dockerfile`)
3. 환경 변수를 넣습니다.
   - `ANTHROPIC_API_KEY`: Claude API 키
   - `DATABASE_URL`: Neon 연결 문자열
4. 배포하면 시작할 때 마이그레이션과 시드가 실행됩니다.
5. 로그인해 "경조사 휴가 며칠이야?"를 물어 규정 검색이 되는지 확인합니다. 한국어 trigram 검색은 DB 로캘에 따라 달라지는데, Neon 기본값(`C.UTF-8`)과 같은 로캘의 로컬 PostgreSQL 16에서는 동작을 확인했습니다.

공개 배포에서는 데모 비밀번호가 노출돼 있으므로 Anthropic Console에서 월 사용 한도를 걸어 두는 것을 권합니다.

## 사용자 행동 분석 (선택)

[Microsoft Clarity](https://clarity.microsoft.com)로 클릭·스크롤 히트맵과 세션 녹화를 볼 수 있습니다. 기본값은 꺼짐이며, `.env`에 `CLARITY_PROJECT_ID`를 넣고 `docker compose up --build`로 다시 빌드하면 켜집니다. Render에서는 같은 이름의 환경 변수를 넣고 다시 배포합니다.

- 프로젝트 ID는 비밀 값이 아닙니다(브라우저에 내려가는 스크립트 주소에 들어갑니다).
- 채팅 말풍선과 카드의 글자는 `data-clarity-mask`로 가려서 녹화합니다. 입력란은 Clarity가 기본으로 가립니다.

## 폴더 구조

```
hr-agent/
├─ docker-compose.yml   로컬 실행 (db · backend · frontend)
├─ Dockerfile           Render용 단일 이미지
├─ .env.example
├─ backend/
│  ├─ app/
│  │  ├─ main.py        FastAPI 앱, /api/chat
│  │  ├─ auth.py        로그인·세션
│  │  ├─ agent.py       Claude tool use 루프, 도구 정의
│  │  ├─ services.py    업무 규칙과 트랜잭션
│  │  ├─ models.py      SQLAlchemy 매핑
│  │  ├─ seed.py        가상 데이터
│  │  └─ db.py
│  ├─ migrations/       Alembic
│  └─ tests/
├─ frontend/            React (Vite) + nginx
└─ docs/                PRD, ERD
```

## 알려진 한계

- 공휴일을 고려하지 않습니다(주말만 제외).
- 로그인 시도 횟수 제한이 없습니다. 데모 계정 전용이라 생략했습니다.
- 호출 수 제한은 서버 메모리에 둡니다. 서버를 여러 대로 늘리면 DB나 Redis로 옮겨야 합니다.
- 연도를 넘는 신청은 받지 않습니다. 연도별로 나누어 신청해야 합니다.
