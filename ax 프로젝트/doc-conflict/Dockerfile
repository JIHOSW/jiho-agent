FROM python:3.13-slim
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app app
COPY samples samples
COPY eval eval
RUN useradd --create-home appuser
USER appuser
# Render는 PORT를 넣어 준다. 호출 제한을 프로세스 메모리에 세므로 워커는 1개
CMD uvicorn app.web:app --host 0.0.0.0 --port ${PORT:-8000}
