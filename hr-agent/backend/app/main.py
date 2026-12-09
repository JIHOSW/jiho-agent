import hashlib
import secrets
from contextlib import asynccontextmanager

import anthropic
import bcrypt
from fastapi import Cookie, Depends, FastAPI, HTTPException, Response
from pydantic import BaseModel, Field

from . import agent, db, rules, seed

SESSION_HOURS = 8
# 없는 아이디로 로그인해도 bcrypt 검증 시간이 같도록 비교용 해시를 둔다
_DUMMY_HASH = bcrypt.hashpw(b"-", bcrypt.gensalt())


@asynccontextmanager
async def lifespan(app):
    db.pool.open(wait=True)
    with db.pool.connection() as conn:
        db.migrate(conn)
        seed.run(conn)
    yield
    db.pool.close()


app = FastAPI(lifespan=lifespan)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def current_user(session: str | None = Cookie(None)) -> dict:
    if session:
        with db.pool.connection() as conn:
            user = conn.execute(
                """SELECT e.id, e.name, e.role, e.department_id, d.name AS department
                   FROM sessions s
                   JOIN employees e ON e.id = s.employee_id
                   JOIN departments d ON d.id = e.department_id
                   WHERE s.token_hash = %s AND s.expires_at > now()""",
                (_hash(session),),
            ).fetchone()
        if user:
            return user
    raise HTTPException(401, "로그인이 필요합니다.")


class Login(BaseModel):
    login_id: str = Field(max_length=50)
    password: str = Field(max_length=100)


class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=2000)


@app.get("/api/demo-accounts")
def demo_accounts():
    return [{"department": d, "login_id": l, "name": n, "role": r, "password": seed.DEMO_PASSWORD}
            for d, l, n, r, _ in seed.EMPLOYEES]


@app.post("/api/login")
def login(body: Login, response: Response):
    with db.pool.connection() as conn:
        row = conn.execute("SELECT id, password_hash FROM employees WHERE login_id = %s", (body.login_id,)).fetchone()
        ok = bcrypt.checkpw(body.password.encode(), row["password_hash"].encode() if row else _DUMMY_HASH)
        if not (row and ok):
            raise HTTPException(401, "아이디 또는 비밀번호가 올바르지 않습니다.")
        token = secrets.token_urlsafe(32)
        conn.execute("DELETE FROM sessions WHERE expires_at < now()")
        conn.execute(
            "INSERT INTO sessions VALUES (%s, %s, now() + make_interval(hours => %s))",
            (_hash(token), row["id"], SESSION_HOURS),
        )
    # 데모는 http://localhost라 secure 플래그를 붙이지 않는다. HTTPS로 배포하면 secure=True로 바꿀 것
    response.set_cookie("session", token, max_age=SESSION_HOURS * 3600, httponly=True, samesite="lax")
    return {"ok": True}


@app.post("/api/logout")
def logout(response: Response, session: str | None = Cookie(None)):
    if session:
        with db.pool.connection() as conn:
            conn.execute("DELETE FROM sessions WHERE token_hash = %s", (_hash(session),))
    response.delete_cookie("session")
    return {"ok": True}


@app.get("/api/me")
def me(user: dict = Depends(current_user)):
    with db.pool.connection() as conn:
        return {**user, "balance": rules.get_balance(conn, user["id"])}


@app.get("/api/chat")
def chat_history(user: dict = Depends(current_user)):
    with db.pool.connection() as conn:
        return agent.history(conn, user)


@app.delete("/api/chat")
def chat_reset(user: dict = Depends(current_user)):
    with db.pool.connection() as conn:
        conn.execute("DELETE FROM chat_messages WHERE employee_id = %s", (user["id"],))
    return {"ok": True}


@app.post("/api/chat")
def chat(body: ChatIn, user: dict = Depends(current_user)):
    try:
        return {"reply": agent.chat(user, body.message)}
    except anthropic.AuthenticationError:
        raise HTTPException(503, "Claude API 키가 올바르지 않습니다. .env의 ANTHROPIC_API_KEY를 확인하세요.")
    except anthropic.NotFoundError:
        raise HTTPException(503, f"모델 '{agent.MODEL}'을(를) 찾을 수 없습니다. ANTHROPIC_MODEL을 확인하세요.")
    except anthropic.RateLimitError:
        raise HTTPException(503, "Claude API 요청 한도를 넘었습니다. 잠시 후 다시 시도하세요.")
    except anthropic.APIStatusError as e:
        raise HTTPException(502, f"Claude API 오류({e.status_code}): {e.message}")
    except anthropic.APIConnectionError:
        raise HTTPException(502, "Claude API에 연결하지 못했습니다.")
    except anthropic.AnthropicError:  # 키가 비어 있는 경우 등 요청 전 단계의 오류
        raise HTTPException(503, "Claude API를 호출하지 못했습니다. .env의 ANTHROPIC_API_KEY를 확인하세요.")
