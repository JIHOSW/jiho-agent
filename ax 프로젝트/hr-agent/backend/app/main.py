import logging
import os
import threading
import time
from collections import defaultdict, deque
from pathlib import Path
from typing import Literal

import anthropic
from fastapi import Depends, FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from . import agent, auth
from .db import get_db
from .models import Department
from .services import Actor, today_kst

log = logging.getLogger("hr-agent")

# 데모 계정 비밀번호가 공개돼 있으므로 Claude API 비용이 새지 않게 호출 수를 제한한다.
# shortcut: 프로세스 메모리에만 센다. 서버를 여러 대로 늘리면 DB나 Redis로 옮겨야 한다.
PER_USER_PER_MINUTE = int(os.environ.get("CHAT_LIMIT_PER_MINUTE", "15"))
PER_DAY_TOTAL = int(os.environ.get("CHAT_LIMIT_PER_DAY", "500"))
_lock = threading.Lock()
_recent: dict[int, deque] = defaultdict(deque)
_daily = {"date": None, "count": 0}


def _check_rate_limit(user_id: int) -> None:
    now = time.monotonic()
    with _lock:
        if _daily["date"] != today_kst():
            _daily.update(date=today_kst(), count=0)
        window = _recent[user_id]
        while window and now - window[0] > 60:
            window.popleft()
        if len(window) >= PER_USER_PER_MINUTE or _daily["count"] >= PER_DAY_TOTAL:
            raise HTTPException(429, "요청이 너무 많습니다. 잠시 뒤에 다시 시도해 주세요.")
        window.append(now)
        _daily["count"] += 1


class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class ChatIn(BaseModel):
    messages: list[Message] = Field(min_length=1, max_length=40)


app = FastAPI(title="HR 업무자동화 에이전트")
app.include_router(auth.router)


@app.get("/api/health")
def health() -> dict:
    return {"ok": True}


@app.post("/api/chat")
def chat(body: ChatIn, actor: Actor = Depends(auth.current_actor), db: Session = Depends(get_db)) -> dict:
    if body.messages[-1].role != "user":
        raise HTTPException(422, "마지막 메시지는 사용자 메시지여야 합니다.")
    if not os.environ.get("ANTHROPIC_API_KEY"):
        raise HTTPException(503, "서버에 ANTHROPIC_API_KEY가 설정되지 않았습니다. .env를 확인해 주세요.")
    _check_rate_limit(actor.user_id)
    department = db.get(Department, actor.department_id).name
    db.close()  # Claude 응답을 기다리는 동안 DB 연결을 붙잡고 있지 않는다
    try:
        return agent.chat(actor, department, [m.model_dump() for m in body.messages])
    except anthropic.AuthenticationError:
        raise HTTPException(503, "Claude API 키가 올바르지 않습니다. .env의 ANTHROPIC_API_KEY를 확인해 주세요.")
    except anthropic.RateLimitError:
        raise HTTPException(429, "Claude API 사용량 한도에 걸렸습니다. 잠시 뒤에 다시 시도해 주세요.")
    except anthropic.APIStatusError as e:
        log.exception("Claude API 오류")
        raise HTTPException(502, f"Claude API가 오류를 돌려주었습니다 (HTTP {e.status_code}).")
    except anthropic.APIConnectionError:
        log.exception("Claude API 연결 실패")
        raise HTTPException(502, "Claude API에 연결하지 못했습니다.")


# Render용 단일 이미지에서는 빌드된 프론트엔드를 같은 출처로 함께 서빙한다
_static = Path(__file__).resolve().parent.parent / "static"
if _static.is_dir():
    app.mount("/", StaticFiles(directory=_static, html=True), name="static")
