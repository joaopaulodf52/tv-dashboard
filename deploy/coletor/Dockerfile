FROM python:3.12-slim
RUN pip install --no-cache-dir "psycopg[binary]==3.2.3" tzdata==2024.2
WORKDIR /app
COPY coletor.py .
USER nobody
CMD ["python", "-u", "coletor.py"]
