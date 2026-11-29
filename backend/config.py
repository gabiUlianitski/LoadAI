"""
LoadAI backend configuration (loaded from .env)
"""
import os
from pathlib import Path

from dotenv import load_dotenv

# Always load the .env that sits next to this file, regardless of the working directory
load_dotenv(Path(__file__).resolve().parent / ".env")

DATABASE_CONFIG = {
    "host": os.getenv("DB_HOST", "localhost"),
    "port": int(os.getenv("DB_PORT", "5432")),
    "database": os.getenv("DB_NAME", "loadai"),
    "user": os.getenv("DB_USER", "postgres"),
    "password": os.getenv("DB_PASSWORD", ""),
}

APP_CONFIG = {
    "debug": os.getenv("DEBUG", "true").lower() == "true",
    "cors_origins": [
        o.strip()
        for o in os.getenv(
            "CORS_ORIGINS",
            "http://localhost:5173,http://localhost:3000,http://localhost:8080",
        ).split(",")
        if o.strip()
    ],
}

# Used when the backend calls itself (API registry "fields" discovery, sample requests)
API_BASE_URL = os.getenv("API_BASE_URL", "http://localhost:8000").rstrip("/")
