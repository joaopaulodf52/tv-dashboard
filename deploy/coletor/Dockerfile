FROM python:3.14-slim
RUN pip install --no-cache-dir "psycopg[binary]==3.3.9" tzdata==2026.6
WORKDIR /app
COPY coletor.py .
USER nobody
CMD ["python", "-u", "coletor.py"]
