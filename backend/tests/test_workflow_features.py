"""Tests for prevention advice, dentist review, patient queue and the review link in handoffs."""
import pytest
from fastapi.testclient import TestClient

from backend.app.config import settings
from backend.app.main import app
from backend.app.storage.analysis_store import analysis_store
from backend.tests.test_copilot_c1 import _make_sample_analysis


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(analysis_store, "base_dir", tmp_path)
    for key in ("GEMINI_API_KEY", "OPENAI_API_KEY", "GROQ_API_KEY", "ANTHROPIC_API_KEY"):
        monkeypatch.delenv(key, raising=False)
        monkeypatch.setattr(settings, key, "")
    monkeypatch.setattr(settings, "LLM_PROVIDER", "auto")
    with TestClient(app) as c:
        yield c


def test_triage_includes_prevention_advice_without_medicines(client):
    analysis_store.save_analysis(_make_sample_analysis("scan_prev_urgent", urgent=True))
    res = client.get("/api/analysis/scan_prev_urgent/triage?language=English")
    assert res.status_code == 200
    tips = res.json()["prevention_advice"]
    assert len(tips) >= 4
    joined = " ".join(tips).lower()
    assert "fluoride" in joined
    assert "do not put tablets" in joined  # deep caries -> no remedies on the gum
    for banned in ("mg", "ibuprofen", "paracetamol", "amoxicillin", "antibiotic"):
        assert banned not in joined


def test_dentist_review_roundtrip_and_validation(client):
    analysis_store.save_analysis(_make_sample_analysis("scan_review", urgent=True))

    res = client.get("/api/analysis/scan_review/review")
    assert res.status_code == 200
    assert res.json() is None

    bad = client.post(
        "/api/analysis/scan_review/review",
        json={"finding_reviews": [{"finding_id": "nope", "verdict": "confirmed"}], "agreed_urgency": "urgent"},
    )
    assert bad.status_code == 422

    ok = client.post(
        "/api/analysis/scan_review/review",
        json={
            "reviewer_name": "Dr. Rao",
            "finding_reviews": [{"finding_id": "d1", "verdict": "confirmed", "note": "Clear on X-ray"}],
            "agreed_urgency": "urgent",
            "missed_findings": "",
            "notes": "Book RCT assessment",
        },
    )
    assert ok.status_code == 200
    body = ok.json()
    assert body["confirmed_count"] == 1
    assert body["ai_urgency"] == "urgent"
    assert body["urgency_agreed"] is True

    again = client.get("/api/analysis/scan_review/review").json()
    assert again["reviewer_name"] == "Dr. Rao"


def test_queue_sorts_urgent_first_and_tracks_escalation_and_reviews(client):
    analysis_store.save_analysis(_make_sample_analysis("scan_q_routine", urgent=False))
    analysis_store.save_analysis(_make_sample_analysis("scan_q_urgent", urgent=True))
    old = _make_sample_analysis("scan_q_old", urgent=True).model_copy(
        update={"created_at": "2020-01-01T00:00:00+00:00"}
    )
    analysis_store.save_analysis(old)

    since = "2026-12-01T00:00:00+00:00"
    queue = client.get(f"/api/queue?since={since}").json()
    ids = [it["analysis_id"] for it in queue["items"]]
    assert ids == ["scan_q_urgent", "scan_q_routine"]  # old scan excluded, urgent first
    assert queue["counts"] == {"urgent": 1, "prompt": 0, "routine": 1}

    # Symptom escalation recorded in a handoff lifts the routine scan to urgent
    handoff = client.post(
        "/api/analysis/scan_q_routine/handoff",
        json={"clinic_location": "Camp 3", "patient_symptoms": "facial swelling and fever"},
    )
    assert handoff.status_code == 200
    client.post(
        "/api/analysis/scan_q_urgent/review",
        json={"finding_reviews": [{"finding_id": "d1", "verdict": "rejected"}], "agreed_urgency": "prompt"},
    )

    queue = client.get(f"/api/queue?since={since}").json()
    by_id = {it["analysis_id"]: it for it in queue["items"]}
    routine = by_id["scan_q_routine"]
    assert routine["urgency_level"] == "urgent"
    assert routine["escalated_by_symptoms"] is True
    assert routine["clinic_location"] == "Camp 3"
    # Both urgent now: the unreviewed one comes first
    assert [it["analysis_id"] for it in queue["items"]] == ["scan_q_routine", "scan_q_urgent"]
    assert by_id["scan_q_urgent"]["review_status"] == "reviewed"
    stats = queue["review_stats"]
    assert stats["reviewed_scans"] == 1
    assert stats["findings_rejected"] == 1
    assert stats["urgency_agreed_count"] == 0


def test_handoff_note_includes_only_safe_review_links(client):
    analysis_store.save_analysis(_make_sample_analysis("scan_link", urgent=True))
    good = client.post(
        "/api/analysis/scan_link/handoff",
        json={"review_url": "https://drdental.example/review/scan_link"},
    ).json()
    assert "https://drdental.example/review/scan_link" in good["handoff_note_text"]

    bad = client.post(
        "/api/analysis/scan_link/handoff",
        json={"review_url": "javascript:alert(1)"},
    ).json()
    assert "javascript" not in bad["handoff_note_text"]
