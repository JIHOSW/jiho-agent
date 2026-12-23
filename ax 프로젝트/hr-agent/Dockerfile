# Render 배포용 단일 이미지: 백엔드가 빌드된 프론트엔드를 같은 출처로 함께 서빙한다.
# 로컬에서는 이 파일 대신 docker-compose.yml(컨테이너 3개)을 쓴다.
FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ .
# 프로젝트 ID는 비밀 값이 아니다. 비어 있으면 Clarity를 넣지 않는다.
ARG CLARITY_PROJECT_ID=
ENV VITE_CLARITY_ID=$CLARITY_PROJECT_ID
RUN npm run build

FROM python:3.13-slim
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ .
COPY --from=web /web/dist ./static
ENV COOKIE_SECURE=1
USER nobody
CMD ["sh", "-c", "alembic upgrade head && python -m app.seed && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
