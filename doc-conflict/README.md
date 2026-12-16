# 규정 문서 충돌 점검 (doc-conflict)

사내 규정 문서끼리 내용이 충돌하면 사내 챗봇이 틀린 답을 합니다. 이 도구는 그런 충돌을 찾아서, 담당자가 맞는 쪽을 승인하게 합니다.

1. **문서 넣기:** 고정 샘플을 불러오거나 .md/.txt 파일을 올립니다.
2. **충돌 찾기:** Claude가 문서 사이의 충돌을 찾고, 양쪽 원문을 그대로 인용합니다.
3. **인용 검사:** 인용문이 원문에 정말 있는지 코드가 확인하고, 없으면 그 충돌을 버립니다.
4. **승인:** 담당자가 맞는 쪽을 고르면, 승인하기 전에 챗봇 입력에서 빠질 문장을 미리 보여줍니다. 승인한 뒤에도 원본은 바꾸지 않습니다. 승인되지 않은 쪽 구간을 승인된 원문과 출처 표기로 바꾼 사본만 챗봇에 줍니다(v2, 이 브랜치).
5. **전후 평가:** 미리 고정한 질문 12개로 승인 전후의 정답 수를 비교합니다. 이 평가는 고정 샘플에서만 돌립니다.

## 측정 결과 (Render 배포, 실제 Claude)

| 항목 | v1 1회차 (`38a8ce4`) | v1 2회차 (`1f63638`) | v2 (`c81f435`, 2026-12-17) |
|---|---|---|---|
| 탐지 | 심어둔 6건 중 6건 찾음, 잘못 찾음 0건 | (기록 없음) | 6건 중 6건, 잘못 찾음 0건 |
| 승인 전 | 10/12. C3, C6이 충돌을 알린 오답, 알리지 않은 오답 0건 | 10/12. C3, C6이 충돌을 알린 오답(1회차와 같음) | 10/12. C3, C6이 충돌을 알린 오답 |
| 승인 후 | 12/12. 합격선 통과 | 12/12 | 12/12. 합격선 통과 |
| C3, C6 근거 문장 | (답변 저장 전) | 둘 다 맞음 | (기록 없음) |
| 사람 판정: 승인 후 "조항이 비어 있다"·"다시 확인하라" 안내 | (답변 저장 전) | C3, C6 실패. C1, C2, C4, C5는 답변을 보관하지 못해 미확인 | C1~C6 실패 0건 |

- v1은 승인되지 않은 문장을 지우기만 하고, v2는 그 자리에 `[담당자 확인 기준: "<승인된 원문>" (출처: <문서명>)]`을 넣습니다. 그래서 승인 후 점수는 버전끼리 따로 봅니다.
- v2의 사람 판정 문구 개수(참고값)는 세지 않았습니다.
- 한계: 직접 만든 문서 4개와 질문 12개로 잰 결과이고, 측정은 회차마다 1번씩입니다. v2의 사람 판정도 1회라 우연일 수 있습니다.
- 정식 회차에 넣지 않은 실행: v1에서 C1, C4, C5, C6을 틀린 쪽으로 승인했더니 4문항 모두 "알리지 않은 오답"이 됐습니다.

## 구조## 구조

| 파일 | 역할 |
|---|---|
| `app/quotes.py` | 인용 검사 |
| `app/grading.py` | 채점(최종값 하나, 단위 통일), 탐지 채점, 합격선. **정답 파일은 이 모듈만 읽습니다** |
| `app/approval.py` | 제외될 문장 미리보기, 승인 반영 사본 |
| `app/claude.py` | 충돌 탐지와 질문 답변(구조화된 출력, 대체 모델 없음) |
| `app/measure.py` | 실제 API 측정 명령 |
| `app/web.py`, `app/templates/page.html` | 화면, 비밀번호, 호출 제한, 업로드 제한 |
| `app/store.py` | 저장(Postgres, 테스트용 메모리) |
| `samples/`, `eval/questions.json`, `eval/answers.json` | 고정 샘플, 질문, 정답. **수정 금지**(`tests/test_fixed_files.py`가 해시로 검사) |

## 테스트

테스트는 가짜 Claude 응답만 쓰며 API 키가 필요 없습니다. Postgres 테스트는 `TEST_DATABASE_URL`을 지정했을 때만 돌고, 지정하지 않으면 건너뜁니다.

```bash
pip install -r requirements.txt
```

```bash
TEST_DATABASE_URL=postgresql://user:pass@localhost/dc_test python -m pytest -q
```

## 실제 API 측정 (내 PC에서)

탐지 1회와 승인 전후 평가 각 3회를 돌립니다. Claude를 73번 부르며, 비용은 약 2~5달러로 추정합니다(아직 측정 안 함). 결과는 `results/measure-날짜-시각.json`에 저장되고 요약은 화면에 출력됩니다. 측정에서는 담당자 대신 정답 쪽을 승인하고, 심어두지 않은 충돌은 승인하지 않습니다.

1. 저장소를 받고 브랜치로 옮깁니다.

```bash
git clone https://github.com/jihosw/jiho-agent.git
```

```bash
cd jiho-agent
```

```bash
git checkout claude/hopeful-archimedes-gkt1oc
```

2. 이 폴더로 가서 가상환경을 만들고 켭니다. Python 3.13에서 확인했습니다.

```bash
cd doc-conflict
```

```bash
python3 -m venv .venv
```

```bash
source .venv/bin/activate
```

Windows PowerShell에서는 위 명령 대신 이렇게 켭니다.

```powershell
.venv\Scripts\Activate.ps1
```

3. 패키지를 설치합니다.

```bash
pip install -r requirements.txt
```

4. API 키를 환경변수로 넣습니다. 키는 이 환경변수로만 읽습니다. 키를 파일이나 HISTORY.md에 적지 마세요.

```bash
export ANTHROPIC_API_KEY=여기에_키
```

Windows PowerShell에서는 이렇게 넣습니다.

```powershell
$env:ANTHROPIC_API_KEY="여기에_키"
```

5. 측정을 실행합니다.

```bash
python -m app.measure
```

## Render 배포

1. Postgres DB를 준비하고 연결 주소를 복사합니다. 실제 배포에서는 Render 무료 DB 한도 때문에 Neon을 썼습니다(Neon의 연결 문자열을 `DATABASE_URL`에 넣음). Render DB를 쓴다면 **New → PostgreSQL**로 만들고 **Internal Database URL**을 복사합니다. Render 무료 DB는 만든 지 30일이 지나면 만료됩니다.
2. **New → Web Service**에서 GitHub 저장소 `jihosw/jiho-agent`를 연결합니다. 설정은 다음과 같이 합니다.
   - Branch: `claude/hopeful-archimedes-gkt1oc` (병합했다면 `main`)
   - Root Directory: `doc-conflict`
   - Language: `Docker`
   - Health Check Path: `/health`
3. **Environment**에 다음 값을 넣습니다.
   - `ANTHROPIC_API_KEY`: Claude API 키
   - `APP_PASSWORD`: 화면 비밀번호. 넣지 않으면 모든 화면이 503을 냅니다.
   - `DATABASE_URL`: 1번에서 복사한 연결 주소
   - `CLAUDE_CALLS_PER_HOUR`: 선택. 기본값은 100이고, 429를 확인할 때만 1로 낮춥니다.
4. 배포가 끝나면 아래를 확인합니다. `<주소>`는 Render가 준 주소입니다.
   - `curl <주소>/health` → `{"ok":true,"store":"PgStore"}`. 저장소가 `MemoryStore`로 나오면 `DATABASE_URL`이 빠진 것입니다.
   - `curl -o /dev/null -w '%{http_code}' <주소>/` → `401`
   - 브라우저로 주소를 열고 비밀번호를 넣습니다(사용자 이름은 아무거나). 샘플 불러오기 → 충돌 승인 → 전후 평가 실행을 한 번 끝까지 돌립니다.
   - `CLAUDE_CALLS_PER_HOUR=1`로 다시 배포하고, 샘플 불러오기를 두 번 누릅니다. 두 번째에 429가 나오는지 봅니다. 확인이 끝나면 이 값을 지웁니다.
5. GitHub Actions의 `doc-conflict tests`가 통과하는지 확인합니다. 가짜 응답 테스트, Postgres 테스트, Docker 빌드를 돌립니다.

## 제한

- **알려진 한계:** 승인 후 C3, C6 답변이 "규정 조항이 비어 있다"고 안내합니다. 점수는 12/12지만 답변 문장은 어색해요. 승인되지 않은 문장을 빼기만 하고 그 자리에 표시를 남기지 않은 탓으로 추정합니다. 고치면 챗봇에 들어가는 내용이 바뀌어 이미 잰 두 번의 점수와 비교할 수 없게 되므로, 지금은 고치지 않습니다. 다음 버전에서는 뺀 자리에 담당자가 확인한 기준을 표시하고 다시 측정합니다. v2에서 그렇게 바꿨고, 사람 판정에서 이 안내는 0건이었습니다.
- **알려진 한계(v2 답변):** 승인 후 답변이 "규정과 FAQ 모두 7일"처럼 말해서, 원래 규정이 달랐다는 점이 드러나지 않습니다. C3의 영수증 조건과 C6의 진단서 조건도 답변에서 빠집니다.
- **알려진 한계(C6 남은 문장):** 승인 반영은 인용 구간만 정확히 지웁니다. C6 규정집 쪽 인용이 "…쓸 수 있으며"에서 끝나면, 승인 후 휴가규정 제4조에 ", 이를 넘으면 진단서를 내고 연차에서 뺀다."가 앞부분 없이 남습니다(정답 파일 인용으로 확인). 실제 측정에서 Claude가 어디까지 인용했는지는 확인하지 못했습니다.

- Claude 호출은 서버 전체 기준 시간당 100회까지입니다. 탐지가 1회, 평가가 24회를 씁니다. 이 수는 프로세스 메모리에 세므로, 다시 시작하면 초기화되고 인스턴스는 1개로 둡니다.
- 업로드는 파일 10개, 파일당 100KB, 전체 300KB까지입니다.
- 화면의 평가는 요청 하나에서 Claude를 24번 차례로 부르므로 몇 분 걸립니다.
