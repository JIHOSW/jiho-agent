"""화면 1개: 샘플 불러오기 또는 업로드 → 충돌 목록 → 제외될 문장 미리보기 → 승인 → 전후 점수."""
import base64
import os
import secrets
import threading
import time
from collections import deque
from pathlib import Path

import anthropic
from fastapi import Depends, FastAPI, Form, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import PlainTextResponse, RedirectResponse
from fastapi.templating import Jinja2Templates

from app import claude
import json

from app.approval import apply_approvals, preview_exclusions
from app.evidence import find_evidence
from app.grading import grade, passed, score_detection
from app.measure import load_samples
from app.store import MemoryStore, PgStore

MAX_FILES = 10
MAX_FILE_BYTES = 100_000
MAX_TOTAL_BYTES = 300_000
# 평가 1번이 24회라 기본값이면 시간당 평가 4번 남짓. 배포 뒤 429 확인은 1로 낮춰서 한다
CLAUDE_CALLS_PER_HOUR = int(os.environ.get("CLAUDE_CALLS_PER_HOUR", "100"))


class CallBudget:
    """서버 전체의 Claude 호출 수를 1시간 창으로 제한한다.
    shortcut: 프로세스 메모리에 둔다, 인스턴스를 여러 개 띄우면 Postgres로 옮긴다."""

    def __init__(self, per_hour):
        self.per_hour, self.calls, self.lock = per_hour, deque(), threading.Lock()

    def take(self, n):
        with self.lock:
            now = time.monotonic()
            while self.calls and now - self.calls[0] > 3600:
                self.calls.popleft()
            if len(self.calls) + n > self.per_hour:
                return False
            self.calls.extend([now] * n)
            return True


budget = CallBudget(CLAUDE_CALLS_PER_HOUR)
app = FastAPI()


@app.middleware("http")
async def require_password(request: Request, call_next):
    if request.url.path == "/health":
        return await call_next(request)
    expected = os.environ.get("APP_PASSWORD")
    if not expected:
        return PlainTextResponse("APP_PASSWORD가 설정되지 않아 열 수 없습니다.", status_code=503)
    try:
        _, pw = base64.b64decode(request.headers.get("authorization", "")[6:]).decode().split(":", 1)
    except ValueError:  # 헤더 없음, base64·UTF-8 오류 포함
        pw = ""
    if not secrets.compare_digest(pw.encode(), expected.encode()):
        return PlainTextResponse("비밀번호가 필요합니다.", status_code=401,
                                 headers={"WWW-Authenticate": 'Basic realm="doc-conflict", charset="UTF-8"'})
    # 본문을 읽기 전에 막는다(multipart 머리말 몫 64KB 여유). shortcut: Content-Length 없는 chunked 요청은 파일별 검사만 받는다
    if int(request.headers.get("content-length") or 0) > MAX_TOTAL_BYTES + 64_000:
        return PlainTextResponse(f"업로드는 전체 {MAX_TOTAL_BYTES // 1000}KB까지입니다.", status_code=413)
    return await call_next(request)


def _spend(n):
    if not budget.take(n):
        raise HTTPException(429, f"Claude 호출 제한(시간당 {budget.per_hour}회)을 넘었습니다. 잠시 뒤 다시 시도하세요.")
templates = Jinja2Templates(directory=Path(__file__).parent / "templates")
QUESTIONS = {q["id"]: q["q"] for q in json.loads(claude.QUESTIONS_PATH.read_text(encoding="utf-8"))["questions"]}
# shortcut: DATABASE_URL이 없으면 메모리 저장(재시작하면 사라짐), 로컬 확인용. 배포에는 반드시 설정한다
_store = PgStore(os.environ["DATABASE_URL"]) if os.environ.get("DATABASE_URL") else MemoryStore()


def get_store():
    return _store


def get_client():
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        raise HTTPException(500, "서버에 ANTHROPIC_API_KEY가 설정되지 않았습니다.")
    return anthropic.Anthropic(api_key=key)


def page(request, status=200, **ctx):
    return templates.TemplateResponse(request, "page.html", ctx, status_code=status)


def _start(request, store, client, source, docs):
    _spend(1)
    try:
        kept, dropped = claude.detect_conflicts(client, docs)
    except (claude.ClaudeError, anthropic.APIError) as e:
        return page(request, 502, error=f"Claude 호출 실패: {e}")
    rid = store.create_run(source, docs, kept, dropped)
    return RedirectResponse(f"/runs/{rid}", status_code=303)


def _run(store, rid):
    run = store.get_run(rid)
    if run is None:
        raise HTTPException(404, "없는 작업입니다.")
    return run


def _decisions(run, choices):
    return [{"conflict": c, "approved": choices.get(c["id"])} for c in run["conflicts"]]


async def _choices(request):
    form = await request.form()
    return {int(k[1:]): v for k, v in form.items() if k.startswith("c") and k[1:].isdigit() and v in ("a", "b")}


def _view(request, run, status=200, **extra):
    ctx = {"run": run, **extra}
    if run["source"] == "sample":
        ctx["detection"] = score_detection(run["conflicts"])
        ev = run["evals"]
        if {"before", "after"} <= set(ev):
            ctx["passed"] = passed(ev["before"], ev["after"])
    return page(request, status, questions=QUESTIONS, **ctx)


@app.exception_handler(HTTPException)
async def http_error(request: Request, exc: HTTPException):
    return page(request, exc.status_code, error=exc.detail)


@app.exception_handler(ValueError)
async def value_error(request: Request, exc: ValueError):
    return page(request, 400, error=str(exc))


@app.get("/")
def index(request: Request):
    return page(request)


@app.post("/runs")
def start_sample(request: Request, source: str = Form(...), store=Depends(get_store), client=Depends(get_client)):
    if source != "sample":
        raise HTTPException(400, "알 수 없는 문서 출처입니다.")
    return _start(request, store, client, "sample", load_samples())


@app.post("/runs/upload")
async def start_upload(request: Request, files: list[UploadFile], store=Depends(get_store), client=Depends(get_client)):
    if len(files) > MAX_FILES:
        raise HTTPException(400, f"파일은 {MAX_FILES}개까지 올릴 수 있습니다.")
    docs, total = {}, 0
    for f in files:
        name = Path(f.filename or "").name
        if not name.lower().endswith((".md", ".txt")):
            raise HTTPException(400, f"{name}: .md 또는 .txt 파일만 올릴 수 있습니다.")
        data = await f.read(MAX_FILE_BYTES + 1)
        total += len(data)
        if len(data) > MAX_FILE_BYTES:
            raise HTTPException(413, f"{name}: 파일 하나는 {MAX_FILE_BYTES // 1000}KB까지입니다.")
        if total > MAX_TOTAL_BYTES:
            raise HTTPException(413, f"파일 전체는 {MAX_TOTAL_BYTES // 1000}KB까지입니다.")
        if name in docs:  # 덮어쓰면 문서 하나가 소리 없이 빠진다
            raise HTTPException(400, f"{name}: 이름이 같은 파일이 있습니다. 이름을 바꿔 올려 주세요.")
        try:
            docs[name] = data.decode("utf-8")
        except UnicodeDecodeError:
            raise HTTPException(400, f"{name}: UTF-8 텍스트가 아닙니다.")
    if len(docs) < 2:
        raise HTTPException(400, "충돌은 두 문서 사이에서 찾으므로 문서를 2개 이상 올려 주세요.")
    # 동기 Claude·DB 호출을 이벤트 루프 밖에서 돌려야 다른 요청이 멈추지 않는다
    return await run_in_threadpool(_start, request, store, client, "upload", docs)


@app.get("/runs/{rid}")
def show(request: Request, rid: int, store=Depends(get_store)):
    return _view(request, _run(store, rid))


@app.post("/runs/{rid}/preview")
async def preview(request: Request, rid: int, store=Depends(get_store)):
    run, choices = await run_in_threadpool(_run, store, rid), await _choices(request)
    excluded = preview_exclusions(run["docs"], _decisions(run, choices))
    return _view(request, run, excluded=excluded, choices=choices)


@app.post("/runs/{rid}/approve")
async def approve(request: Request, rid: int, store=Depends(get_store)):
    run, choices = await run_in_threadpool(_run, store, rid), await _choices(request)
    preview_exclusions(run["docs"], _decisions(run, choices))  # 원문에서 못 찾으면 저장하지 않고 오류
    await run_in_threadpool(store.set_approvals, rid, choices)
    return RedirectResponse(f"/runs/{rid}", status_code=303)


@app.post("/runs/{rid}/revert")
async def revert(rid: int, store=Depends(get_store)):
    await run_in_threadpool(_run, store, rid)  # 없는 실행이면 404
    await run_in_threadpool(store.set_approvals, rid, {})  # 모두 보류로. 평가 기록은 그대로 둔다
    return RedirectResponse(f"/runs/{rid}", status_code=303)


@app.post("/runs/{rid}/eval")
def evaluate(request: Request, rid: int, store=Depends(get_store), client=Depends(get_client)):
    run = _run(store, rid)
    if run["source"] != "sample":
        raise HTTPException(400, "12문항 평가는 고정 샘플에서만 실행합니다.")
    _spend(24)
    approved = apply_approvals(run["docs"], [{"conflict": c, "approved": c["approved"]} for c in run["conflicts"]])
    # shortcut: 24번을 차례로 불러 수 분 걸린다, 느리면 백그라운드 작업으로 바꾼다
    for phase, docs in (("before", run["docs"]), ("after", approved)):
        try:
            answers = claude.run_eval(client, docs)
            # 답변과 근거를 채점 결과와 함께 저장해 두고, 화면은 저장된 것만 보여준다(다시 부르지 않음)
            evidence = {qid: find_evidence(docs, QUESTIONS[qid], (a or {}).get("final_values") or [])
                        for qid, a in answers.items()}
            store.save_eval(rid, phase, {**grade(answers), "answers": answers, "evidence": evidence})
        except anthropic.APIError as e:
            return _view(request, run, 502, error=f"Claude 호출 실패: {e}")
    return RedirectResponse(f"/runs/{rid}", status_code=303)


@app.get("/health")
def health():
    return {"ok": True, "store": type(_store).__name__}
