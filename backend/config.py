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

import os
DEPLOYMENT_MODE: str = os.getenv("DEPLOYMENT_MODE", "self_hosted")
SELF_HOSTED_AUTO_LOGIN: bool = os.getenv("SELF_HOSTED_AUTO_LOGIN", "true").lower() == "true"
STORAGE_ROOT: str = os.getenv("STORAGE_ROOT", r"C:\python\LoadAI\data")

JWT_SECRET_KEY: str = os.getenv("JWT_SECRET_KEY", "dev-local-loadai-secret-change-in-prod")
JWT_ALGORITHM: str = os.getenv("JWT_ALGORITHM", "HS256")

ENCRYPTION_KEY: str = os.getenv("ENCRYPTION_KEY", "QgJytzZNDxCs4T-aMaWYnHLyFXpgHCyVYX2n-GPZC3I=")
DATA_DIR: str = os.getenv("DATA_DIR", r"C:\python\LoadAI\Samples")
