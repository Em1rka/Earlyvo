FROM python:3.12-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY earlyvo_api ./earlyvo_api
COPY migrations ./migrations
USER 10001
CMD ["uvicorn", "earlyvo_api.main:app", "--host", "0.0.0.0", "--port", "8000"]
