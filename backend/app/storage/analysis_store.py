import json
import logging
import uuid
from pathlib import Path
from typing import Optional, List
from datetime import datetime, timezone

from backend.app.config import settings
from backend.app.schemas.analysis import AnalysisResponse

logger = logging.getLogger("dental_ai.analysis_store")

class AnalysisStore:
    def __init__(self, base_dir: Optional[Path] = None):
        self.base_dir = base_dir or settings.STORAGE_DIR
        self.base_dir.mkdir(parents=True, exist_ok=True)

    def generate_id(self) -> str:
        """Generate a random, safe analysis ID."""
        return f"scan_{uuid.uuid4().hex[:16]}"

    def get_analysis_dir(self, analysis_id: str) -> Path:
        """Resolve and validate directory for an analysis ID, preventing path traversal."""
        # Sanitize ID to ensure no directory traversal characters
        safe_id = Path(analysis_id).name
        target = (self.base_dir / safe_id).resolve()
        
        # Ensure target is strictly within base_dir
        if not str(target).startswith(str(self.base_dir.resolve())):
            raise ValueError(f"Illegal path traversal attempt for analysis ID '{analysis_id}'")
            
        return target

    def save_analysis(self, analysis: AnalysisResponse) -> None:
        """Persist analysis result to JSON."""
        analysis_dir = self.get_analysis_dir(analysis.analysis_id)
        analysis_dir.mkdir(parents=True, exist_ok=True)
        json_file = analysis_dir / "analysis.json"
        
        with open(json_file, "w", encoding="utf-8") as f:
            f.write(analysis.model_dump_json(indent=2))
        logger.info(f"Persisted analysis {analysis.analysis_id} to {json_file}")

    def get_analysis(self, analysis_id: str) -> Optional[AnalysisResponse]:
        """Load analysis from storage if it exists."""
        try:
            analysis_dir = self.get_analysis_dir(analysis_id)
            json_file = analysis_dir / "analysis.json"
            if not json_file.exists():
                return None
            with open(json_file, "r", encoding="utf-8") as f:
                data = json.load(f)
            return AnalysisResponse.model_validate(data)
        except Exception as e:
            logger.error(f"Error loading analysis {analysis_id}: {e}")
            return None

    def get_file_path(self, analysis_id: str, filename: str) -> Optional[Path]:
        """Safely retrieve path to an image or report file."""
        safe_filename = Path(filename).name
        analysis_dir = self.get_analysis_dir(analysis_id)
        file_path = (analysis_dir / safe_filename).resolve()
        
        if not str(file_path).startswith(str(analysis_dir.resolve())):
            return None
        if not file_path.exists():
            return None
        return file_path

    def save_json_artifact(self, analysis_id: str, filename: str, payload: dict) -> Path:
        """Persist an auxiliary JSON artifact inside an analysis directory."""
        safe_filename = Path(filename).name
        analysis_dir = self.get_analysis_dir(analysis_id)
        analysis_dir.mkdir(parents=True, exist_ok=True)
        target = (analysis_dir / safe_filename).resolve()
        if not str(target).startswith(str(analysis_dir.resolve())):
            raise ValueError(f"Illegal artifact path '{filename}'")
        with open(target, "w", encoding="utf-8") as f:
            json.dump(payload, f, indent=2, ensure_ascii=False)
        return target

    def load_json_artifact(self, analysis_id: str, filename: str) -> Optional[dict]:
        """Load an auxiliary JSON artifact if present."""
        path = self.get_file_path(analysis_id, filename)
        if not path:
            return None
        try:
            with open(path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception as e:
            logger.warning(f"Failed loading artifact {filename} for {analysis_id}: {e}")
            return None

    def list_analysis_ids(self) -> List[str]:
        """Return IDs of all stored analyses (directories holding an analysis.json)."""
        if not self.base_dir.exists():
            return []
        return sorted(
            entry.name
            for entry in self.base_dir.iterdir()
            if entry.is_dir() and (entry / "analysis.json").exists()
        )

    def list_json_artifacts(self, analysis_id: str, prefix: str) -> List[dict]:
        """Load every JSON artifact in an analysis directory whose filename starts with prefix."""
        analysis_dir = self.get_analysis_dir(analysis_id)
        if not analysis_dir.exists():
            return []
        artifacts: List[dict] = []
        for path in sorted(analysis_dir.glob(f"{Path(prefix).name}*.json")):
            try:
                with open(path, "r", encoding="utf-8") as f:
                    artifacts.append(json.load(f))
            except Exception as e:
                logger.warning(f"Failed loading artifact {path.name} for {analysis_id}: {e}")
        return artifacts

analysis_store = AnalysisStore()
