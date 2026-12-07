from unittest.mock import AsyncMock, patch
import pytest
from fastapi.testclient import TestClient

from backend.app.config import settings
from backend.app.main import app
from backend.app.schemas.analysis import (
    AnalysisResponse,
    BoundingBox,
    CombinedFinding,
    DiseaseAnalysisResult,
    DiseaseDetection,
    EnumerationResult,
    ImageInfo,
    ImageUrls,
    ToothDetection,
)
from backend.app.services.copilot_service import copilot_service
from backend.app.storage.analysis_store import analysis_store


def _make_sample_analysis(analysis_id: str, urgent: bool = True) -> AnalysisResponse:
    box = BoundingBox(x1=100, y1=100, x2=180, y2=200, width=80, height=100)
    teeth = [
        ToothDetection(
            id="t1",
            fdi_number="46",
            anatomical_name="Mandibular Right First Molar",
            quadrant=4,
            tooth_type="Molar",
            confidence=0.92,
            box=box,
            associated_diseases=["Deep_Caries"] if urgent else [],
        )
    ]
    diseases = (
        [
            DiseaseDetection(
                id="d1",
                disease_name="Deep_Caries",
                confidence=0.88,
                box=box,
                associated_tooth="46",
                overlap_ratio=0.75,
            )
        ]
        if urgent
        else []
    )
    combined = (
        [
            CombinedFinding(
                tooth_number="46",
                anatomical_name="Mandibular Right First Molar",
                quadrant=4,
                findings=["Deep_Caries"],
                highest_severity="High",
                confidence=0.88,
                details="Deep carious lesion on tooth #46",
            )
        ]
        if urgent
        else []
    )

    return AnalysisResponse(
        analysis_id=analysis_id,
        created_at="2026-12-07T12:00:00+00:00",
        image_info=ImageInfo(filename="test.jpg", width=1024, height=512, file_size_bytes=12345),
        image_urls=ImageUrls(
            original=f"/api/analysis/{analysis_id}/image/original",
            annotated=f"/api/analysis/{analysis_id}/image/annotated",
        ),
        enumeration=EnumerationResult(
            detections_count=1,
            teeth=teeth,
            missing_teeth_fdi=[],
        ),
        disease_analysis=DiseaseAnalysisResult(
            detections_count=len(diseases),
            diseases=diseases,
            summary_counts={"Deep_Caries": 1} if urgent else {},
        ),
        combined_findings=combined,
        restoration_guidance=[],
        alignment_screening=None,
        model_metadata={},
        warnings=[],
    )


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(analysis_store, "base_dir", tmp_path)
    with TestClient(app) as c:
        yield c


def test_llm_status_endpoint(client):
    res = client.get("/api/llm/status")
    assert res.status_code == 200
    data = res.json()
    assert "active" in data
    assert "provider" in data
    assert "gemini" in data["supported_providers"]


def test_worker_triage_urgent_and_routine(client, monkeypatch):
    for key in ("GEMINI_API_KEY", "OPENAI_API_KEY", "GROQ_API_KEY", "ANTHROPIC_API_KEY"):
        monkeypatch.delenv(key, raising=False)
        monkeypatch.setattr(settings, key, "")
    monkeypatch.setattr(settings, "LLM_PROVIDER", "auto")

    urgent_scan = _make_sample_analysis("scan_test_urgent", urgent=True)
    routine_scan = _make_sample_analysis("scan_test_routine", urgent=False)
    analysis_store.save_analysis(urgent_scan)
    analysis_store.save_analysis(routine_scan)

    res_u = client.get("/api/analysis/scan_test_urgent/triage?language=English")
    assert res_u.status_code == 200
    data_u = res_u.json()
    assert data_u["urgency_level"] == "urgent"
    assert data_u["generation_mode"] == "clinical_rules_fallback"
    assert len(data_u["worker_checklist"]) >= 2
    assert data_u["affected_teeth_plain"][0]["tooth_number"] == "46"
    assert "Lower Right" in data_u["affected_teeth_plain"][0]["plain_location"]

    res_r = client.get("/api/analysis/scan_test_routine/triage?language=English")
    assert res_r.status_code == 200
    assert res_r.json()["urgency_level"] == "routine"

    res_404 = client.get("/api/analysis/scan_does_not_exist/triage")
    assert res_404.status_code == 404


def test_copilot_chat_symptom_escalation_and_handoff(client, monkeypatch):
    for key in ("GEMINI_API_KEY", "OPENAI_API_KEY", "GROQ_API_KEY", "ANTHROPIC_API_KEY"):
        monkeypatch.delenv(key, raising=False)
        monkeypatch.setattr(settings, key, "")
    monkeypatch.setattr(settings, "LLM_PROVIDER", "auto")

    scan = _make_sample_analysis("scan_test_copilot", urgent=False)
    analysis_store.save_analysis(scan)

    # Red-flag symptom triggers escalation even on an otherwise routine scan
    res = client.post(
        "/api/analysis/scan_test_copilot/copilot",
        json={
            "message": "Patient has facial swelling and fever since yesterday",
            "language": "English",
            "audience": "health_worker",
            "checked_items": [],
            "history": [],
        },
    )
    assert res.status_code == 200
    chat_data = res.json()
    assert chat_data["should_escalate"] is True
    assert chat_data["recommended_urgency"] == "urgent"
    assert "swelling" in chat_data["escalation_reason"].lower()

    # Dentist SBAR Handoff
    handoff_res = client.post(
        "/api/analysis/scan_test_copilot/handoff",
        json={
            "worker_name": "Asha Worker",
            "clinic_location": "Rural Health Post 2",
            "patient_symptoms": "Facial swelling and pain on chewing",
            "checked_red_flags": ["Does the patient have facial or gum swelling, pus, or fever?"],
            "language": "English",
        },
    )
    assert handoff_res.status_code == 200
    handoff_data = handoff_res.json()
    assert handoff_data["handoff_id"].startswith("handoff_")
    assert handoff_data["urgency_level"] == "urgent"
    assert "Rural Health Post 2" in handoff_data["handoff_note_text"]
    assert analysis_store.get_file_path("scan_test_copilot", f"{handoff_data['handoff_id']}.json") is not None


def test_triage_uses_llm_json_when_available(client):
    scan = _make_sample_analysis("scan_test_llm", urgent=True)
    analysis_store.save_analysis(scan)

    mock_json = (
        '{"headline": "Urgent cavity found on tooth #46.", '
        '"plain_language_summary": "Tooth #46 has deep decay close to the nerve.", '
        '"patient_explanation": "You have a deep cavity in your lower right back tooth.", '
        '"escalation_criteria": ["Swelling or fever", "Pain waking patient at night"], '
        '"worker_checklist": [{"id": "c1", "question": "Any swelling?", '
        '"why_it_matters": "Checks for infection spread.", "red_flag_answer": "Yes"}]}'
    )

    with patch.object(
        copilot_service,
        "_invoke_llm",
        new=AsyncMock(return_value=(mock_json, "llm:gemini")),
    ):
        res = client.get("/api/analysis/scan_test_llm/triage?language=English&refresh=true")

    assert res.status_code == 200
    data = res.json()
    assert data["generation_mode"] == "llm:gemini"
    assert data["headline"] == "Urgent cavity found on tooth #46."
    assert data["worker_checklist"][0]["id"] == "c1"


def test_red_flag_matching_uses_whole_words():
    from backend.app.services.copilot_service import _find_red_flags

    # Ordinary questions must not trigger escalation by substring accident
    assert _find_red_flags("Explain tooth number 46 to the patient simply") == []
    assert _find_red_flags("Patient keeps pushing food to the other side") == []
    # Real red flags still match, including multi-word and apostrophe phrases
    assert _find_red_flags("Lip feels numb and there is pus") == ["pus", "numb"]
    assert _find_red_flags("She can't sleep from severe pain") == ["severe pain", "can't sleep"]
    assert _find_red_flags("Numbness on the lower lip") == ["numbness"]


def test_global_assistant_general_and_scan_context(client, monkeypatch):
    for key in ("GEMINI_API_KEY", "OPENAI_API_KEY", "GROQ_API_KEY", "ANTHROPIC_API_KEY"):
        monkeypatch.delenv(key, raising=False)
        monkeypatch.setattr(settings, key, "")
    monkeypatch.setattr(settings, "LLM_PROVIDER", "auto")

    # General mode (no scan open)
    gen_res = client.post(
        "/api/assistant",
        json={
            "message": "How does FDI tooth numbering work?",
            "language": "English",
            "current_path": "/",
            "history": [],
        },
    )
    assert gen_res.status_code == 200
    gen_data = gen_res.json()
    assert gen_data["has_scan_context"] is False
    assert gen_data["should_escalate"] is False
    assert "FDI" in gen_data["reply"]
    assert len(gen_data["suggested_follow_ups"]) >= 1

    # Red-flag symptom escalation even without an open scan
    flag_res = client.post(
        "/api/assistant",
        json={
            "message": "Patient has facial swelling and fever since yesterday",
            "language": "English",
            "current_path": "/analyze",
            "history": [],
        },
    )
    assert flag_res.status_code == 200
    flag_data = flag_res.json()
    assert flag_data["should_escalate"] is True
    assert flag_data["recommended_urgency"] == "urgent"
    assert "swelling" in (flag_data["escalation_reason"] or "").lower()

    # Scan-linked mode
    scan = _make_sample_analysis("scan_assistant_ctx", urgent=True)
    analysis_store.save_analysis(scan)
    scan_res = client.post(
        "/api/assistant",
        json={
            "message": "Summarize tooth 46 findings",
            "language": "English",
            "current_path": "/results/scan_assistant_ctx",
            "analysis_id": "scan_assistant_ctx",
            "history": [],
        },
    )
    assert scan_res.status_code == 200
    scan_data = scan_res.json()
    assert scan_data["has_scan_context"] is True
    assert scan_data["analysis_id"] == "scan_assistant_ctx"
    assert scan_data["recommended_urgency"] == "urgent"
    assert "46" in scan_data["reply"]
