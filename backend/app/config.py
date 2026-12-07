import os
from pathlib import Path
from typing import List
from pydantic import BaseModel

# Project root calculation: Dr.dental/
BACKEND_APP_DIR = Path(__file__).resolve().parent
BACKEND_DIR = BACKEND_APP_DIR.parent
PROJECT_ROOT = BACKEND_DIR.parent


def _load_env_file(env_path: Path) -> None:
    """Load key=value pairs from a .env file without overriding existing env vars."""
    if not env_path.exists():
        return
    try:
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, val = line.partition("=")
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = val
    except OSError:
        pass


_load_env_file(PROJECT_ROOT / ".env")
_load_env_file(BACKEND_DIR / ".env")

# Injected at deploy time on Railway: the Vercel frontend URL
_FRONTEND_URL = os.getenv("FRONTEND_URL", "").rstrip("/")

class Settings(BaseModel):
    PROJECT_NAME: str = "DentalAI"
    PROJECT_TITLE: str = "Smart Dental Diagnosis and Restoration Planning Using Tooth Alignment Analysis"
    API_V1_PREFIX: str = "/api"
    
    # Storage and paths
    PROJECT_ROOT: Path = PROJECT_ROOT
    BACKEND_DIR: Path = BACKEND_DIR
    STORAGE_DIR: Path = BACKEND_DIR / "data" / "analyses"
    
    # Model checkpoints
    ENUMERATION_MODEL_PATH: Path = BACKEND_DIR / os.getenv("ENUMERATION_MODEL_PATH", "enumeration.pt")
    # Support disesase.pt (as specifically documented in prompt) and disease.pt
    DISEASE_MODEL_PATH: Path = BACKEND_DIR / os.getenv("DISEASE_MODEL_PATH", "disesase.pt" if (BACKEND_DIR / "disesase.pt").exists() else "disease.pt")
    
    # Thresholds
    CONFIDENCE_ENUMERATION: float = float(os.getenv("CONFIDENCE_ENUMERATION", "0.15"))
    CONFIDENCE_DISEASE: float = float(os.getenv("CONFIDENCE_DISEASE", "0.15"))
    ASSOCIATION_IOU_THRESHOLD: float = float(os.getenv("ASSOCIATION_IOU_THRESHOLD", "0.20"))
    
    # Upload limits
    MAX_FILE_SIZE_BYTES: int = int(os.getenv("MAX_FILE_SIZE_BYTES", str(10 * 1024 * 1024)))  # 10 MB
    ALLOWED_EXTENSIONS: set = {"jpg", "jpeg", "png"}
    MAX_IMAGE_DIMENSION: int = 4096
    MIN_IMAGE_DIMENSION: int = 128

    # Optional LLM Copilot settings (supports Gemini, OpenAI, Groq, Anthropic)
    LLM_PROVIDER: str = os.getenv("LLM_PROVIDER", "auto").lower()
    GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "")
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
    OPENAI_API_KEY: str = os.getenv("OPENAI_API_KEY", "")
    OPENAI_MODEL: str = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
    GROQ_API_KEY: str = os.getenv("GROQ_API_KEY", "")
    GROQ_MODEL: str = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")
    ANTHROPIC_API_KEY: str = os.getenv("ANTHROPIC_API_KEY", "")
    ANTHROPIC_MODEL: str = os.getenv("ANTHROPIC_MODEL", "claude-3-5-haiku-latest")
    LLM_TIMEOUT_SECONDS: float = float(os.getenv("LLM_TIMEOUT_SECONDS", "25.0"))
    
    # CORS — local dev origins + deployed Vercel frontend
    CORS_ORIGINS: List[str] = [
        origin for origin in [
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:5174",
            "http://127.0.0.1:5174",
            "http://localhost:5175",
            "http://127.0.0.1:5175",
            "http://localhost:8000",
            "http://127.0.0.1:8000",
            "http://localhost:8005",
            "http://127.0.0.1:8005",
            "http://localhost:3000",
            # Injected via FRONTEND_URL env var on Railway
            _FRONTEND_URL,
        ]
        if origin  # filter out empty strings
    ]

settings = Settings()
# Ensure storage directory exists
settings.STORAGE_DIR.mkdir(parents=True, exist_ok=True)
