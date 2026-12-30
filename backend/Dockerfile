FROM python:3.13-slim

WORKDIR /app

# Install system build tools for native Python extensions (asyncpg, psutil, ijson)
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev && rm -rf /var/lib/apt/lists/*

COPY requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt

COPY . /app

ENV PYTHONUNBUFFERED=1
ENV LOADAI_NODE_ROLE=worker

CMD ["python", "worker_main.py"]
