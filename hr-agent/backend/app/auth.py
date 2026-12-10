"""아이디·비밀번호 로그인과 서버 세션.

쿠키에는 무작위 토큰을, DB에는 그 SHA-256 해시만 둔다. 권한 판단에 쓰는 Actor는
이 세션에서만 만들어진다.
"""
import hashlib
import os
import secrets
from datetime import datetime, timedelta

import bcrypt
from fastapi import APIRouter, Cookie, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .db import get_db
from .models import Department, LoginSession, User
from .seed import DEMO_PASSWORD, USERS
from .services import KST, Actor

COOKIE = "hr_session"
TTL = timedelta(hours=8)
# HTTPS로 배포할 때 1로 둔다 (Render용 Dockerfile이 설정)
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "") == "1"
# 없는 아이디로 로그인해도 bcrypt 비교 시간이 같도록 쓰는 더미 해시
_DUMMY_HASH = bcrypt.hashpw(b"-", bcrypt.gensalt())

router = APIRouter(prefix="/api")


class LoginIn(BaseModel):
    login_id: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def current_actor(hr_session: str | None = Cookie(default=None), db: Session = Depends(get_db)) -> Actor:
    user = None
    if hr_session:
        user = db.scalars(
            select(User)
            .join(LoginSession, LoginSession.user_id == User.id)
            .where(LoginSession.token_hash == _hash(hr_session), LoginSession.expires_at > func.now())
        ).first()
    if not user:
        raise HTTPException(401, "로그인이 필요합니다.")
    return Actor(user.id, user.role, user.department_id, user.name)


def _me(db: Session, actor: Actor) -> dict:
    return {
        "name": actor.name,
        "role": actor.role,
        "department": db.get(Department, actor.department_id).name,
    }


# shortcut: 로그인 시도 횟수 제한이 없다. 데모 계정 비밀번호가 공개돼 있어 생략했고,
# 실제 계정을 다루게 되면 IP·아이디별 제한을 넣어야 한다.
@router.post("/login")
def login(body: LoginIn, response: Response, db: Session = Depends(get_db)) -> dict:
    user = db.scalars(select(User).where(User.login_id == body.login_id)).first()
    hashed = user.password_hash.encode() if user else _DUMMY_HASH
    try:
        ok = bcrypt.checkpw(body.password.encode(), hashed)
    except ValueError:  # bcrypt는 72바이트를 넘는 비밀번호를 거부한다
        ok = False
    if not (user and ok):
        raise HTTPException(401, "아이디 또는 비밀번호가 틀립니다.")

    token = secrets.token_urlsafe(32)
    now = datetime.now(KST)
    db.execute(delete(LoginSession).where(LoginSession.expires_at < now))
    db.add(LoginSession(token_hash=_hash(token), user_id=user.id, expires_at=now + TTL))
    db.commit()
    response.set_cookie(
        COOKIE, token, max_age=int(TTL.total_seconds()),
        httponly=True, samesite="lax", secure=COOKIE_SECURE, path="/",
    )
    return _me(db, Actor(user.id, user.role, user.department_id, user.name))


@router.post("/logout")
def logout(response: Response, hr_session: str | None = Cookie(default=None), db: Session = Depends(get_db)) -> dict:
    if hr_session:
        db.execute(delete(LoginSession).where(LoginSession.token_hash == _hash(hr_session)))
        db.commit()
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}


@router.get("/me")
def me(actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    return _me(db, actor)


@router.get("/demo-accounts")
def demo_accounts() -> list[dict]:
    """로그인 화면에 보여 줄 데모 계정. 전부 가상 데이터다."""
    return [
        {"login_id": login, "password": DEMO_PASSWORD, "name": name, "role": role,
         "department": dept, "note": note}
        for login, name, role, dept, _, note in USERS
    ]
