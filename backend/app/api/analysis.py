import re
from typing import Optional
from pathlib import Path
from fastapi import APIRouter, UploadFile, File, Form, HTTPException, Query
from fastapi.responses import FileResponse

from backend.app.schemas.analysis import (
    AnalysisResponse,
    AssistantRequest,
    AssistantResponse,
    DentistReviewRequest,
    DentistReviewResponse,
    QueueResponse,
    CopilotRequest,
    CopilotResponse,
    EscalationHandoffRequest,
    EscalationHandoffResponse,
    LLMStatusResponse,
    WorkerTriageSummary,
)
from backend.app.services.analysis_service import analysis_service
from backend.app.services.copilot_service import copilot_service
from backend.app.services.report_service import report_service
from backend.app.services.workflow_service import workflow_service
from backend.app.storage.analysis_store import analysis_store

router = APIRouter()

@router.post("/analyze", response_model=AnalysisResponse)
async def analyze_scan(
    file: UploadFile = File(...),
    enumeration_conf: Optional[float] = Form(None),
    disease_conf: Optional[float] = Form(None),
) -> AnalysisResponse:
    """Upload dental radiograph image and perform tooth enumeration & disease analysis."""
    try:
        return await analysis_service.process_scan(
            file=file,
            enumeration_conf=enumeration_conf,
            disease_conf=disease_conf,
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Inference pipeline execution error: {str(e)}")

@router.get("/analysis/{analysis_id}", response_model=AnalysisResponse)
def get_analysis_by_id(analysis_id: str) -> AnalysisResponse:
    """Retrieve existing analysis results by ID."""
    result = analysis_store.get_analysis(analysis_id)
    if not result:
        raise HTTPException(status_code=404, detail=f"Analysis with ID '{analysis_id}' not found.")
    return result

@router.get("/analysis/{analysis_id}/image/original")
def get_original_image(analysis_id: str):
    """Serve the original uploaded scan image."""
    img_path = analysis_store.get_file_path(analysis_id, "original.jpg")
    if not img_path:
        raise HTTPException(status_code=404, detail="Original image not found.")
    return FileResponse(img_path, media_type="image/jpeg", filename=f"{analysis_id}_original.jpg")

@router.get("/analysis/{analysis_id}/image/annotated")
def get_annotated_image(analysis_id: str):
    """Serve the clinical multi-model annotated image."""
    img_path = analysis_store.get_file_path(analysis_id, "annotated.jpg")
    if not img_path:
        raise HTTPException(status_code=404, detail="Annotated image not found.")
    return FileResponse(img_path, media_type="image/jpeg", filename=f"{analysis_id}_annotated.jpg")

@router.get("/analysis/{analysis_id}/image/teeth_only")
def get_teeth_only_image(analysis_id: str):
    """Serve the teeth-only enumeration visualization."""
    img_path = analysis_store.get_file_path(analysis_id, "teeth_only.jpg")
    if not img_path:
        raise HTTPException(status_code=404, detail="Teeth annotation image not found.")
    return FileResponse(img_path, media_type="image/jpeg", filename=f"{analysis_id}_teeth.jpg")

@router.get("/analysis/{analysis_id}/image/diseases_only")
def get_diseases_only_image(analysis_id: str):
    """Serve the disease lesions-only detection visualization."""
    img_path = analysis_store.get_file_path(analysis_id, "diseases_only.jpg")
    if not img_path:
        raise HTTPException(status_code=404, detail="Diseases annotation image not found.")
    return FileResponse(img_path, media_type="image/jpeg", filename=f"{analysis_id}_diseases.jpg")

@router.get("/analysis/{analysis_id}/report")
def get_pdf_report(analysis_id: str):
    """Download generated PDF clinical diagnostic report."""
    analysis = analysis_store.get_analysis(analysis_id)
    if not analysis:
        raise HTTPException(status_code=404, detail=f"Analysis '{analysis_id}' not found.")
    
    pdf_path = analysis_store.get_file_path(analysis_id, "report.pdf")
    if not pdf_path or not pdf_path.exists():
        # Generate on-demand if not pre-generated
        analysis_dir = analysis_store.get_analysis_dir(analysis_id)
        pdf_path = report_service.generate_pdf_report(analysis, analysis_dir)
        
    return FileResponse(
        pdf_path,
        media_type="application/pdf",
        filename=f"DentalAI_Report_{analysis_id}.pdf",
    )


@router.get("/llm/status", response_model=LLMStatusResponse)
def get_llm_status() -> LLMStatusResponse:
    """Report whether a live LLM provider is configured for the Worker Copilot."""
    return copilot_service.get_status()


@router.get("/analysis/{analysis_id}/triage", response_model=WorkerTriageSummary)
async def get_worker_triage(
    analysis_id: str,
    language: str = Query("English", max_length=40),
    refresh: bool = Query(False),
) -> WorkerTriageSummary:
    """Return plain-language triage briefing & screening checklist for frontline workers."""
    analysis = analysis_store.get_analysis(analysis_id)
    if not analysis:
        raise HTTPException(status_code=404, detail=f"Analysis '{analysis_id}' not found.")

    lang_slug = re.sub(r"[^a-z0-9]+", "_", language.lower()).strip("_") or "english"
    cache_filename = f"triage_{lang_slug}.json"
    current_mode_prefix = "llm:" if copilot_service.get_status().active else "clinical_rules_fallback"

    if not refresh:
        cached = analysis_store.load_json_artifact(analysis_id, cache_filename)
        if (
            cached
            and str(cached.get("generation_mode", "")).startswith(current_mode_prefix)
            and cached.get("prevention_advice")
        ):
            return WorkerTriageSummary.model_validate(cached)

    summary = await copilot_service.generate_worker_triage(analysis, language=language)
    analysis_store.save_json_artifact(analysis_id, cache_filename, summary.model_dump())
    return summary


@router.post("/analysis/{analysis_id}/copilot", response_model=CopilotResponse)
async def ask_worker_copilot(
    analysis_id: str,
    payload: CopilotRequest,
) -> CopilotResponse:
    """Interactive AI copilot grounded in the scan's detections and patient symptoms."""
    analysis = analysis_store.get_analysis(analysis_id)
    if not analysis:
        raise HTTPException(status_code=404, detail=f"Analysis '{analysis_id}' not found.")
    return await copilot_service.chat_with_copilot(analysis, payload)


@router.post("/assistant", response_model=AssistantResponse)
async def ask_global_assistant(payload: AssistantRequest) -> AssistantResponse:
    """Global AI Assistant across all pages; auto-grounds to a scan if analysis_id exists."""
    analysis = analysis_store.get_analysis(payload.analysis_id) if payload.analysis_id else None
    review = workflow_service.get_review(analysis.analysis_id) if analysis else None
    return await copilot_service.chat_with_assistant(payload, analysis=analysis, review=review)


@router.post("/analysis/{analysis_id}/handoff", response_model=EscalationHandoffResponse)
async def create_dentist_handoff(
    analysis_id: str,
    payload: EscalationHandoffRequest,
) -> EscalationHandoffResponse:
    """Generate and persist a structured SBAR dentist referral handoff note."""
    analysis = analysis_store.get_analysis(analysis_id)
    if not analysis:
        raise HTTPException(status_code=404, detail=f"Analysis '{analysis_id}' not found.")

    handoff = await copilot_service.create_dentist_handoff(analysis, payload)
    analysis_store.save_json_artifact(analysis_id, f"{handoff.handoff_id}.json", handoff.model_dump())
    return handoff


@router.get("/analysis/{analysis_id}/review", response_model=Optional[DentistReviewResponse])
def get_dentist_review(analysis_id: str) -> Optional[DentistReviewResponse]:
    """Return the dentist's review of this scan, or null if it has not been reviewed yet."""
    if not analysis_store.get_analysis(analysis_id):
        raise HTTPException(status_code=404, detail=f"Analysis '{analysis_id}' not found.")
    return workflow_service.get_review(analysis_id)


@router.post("/analysis/{analysis_id}/review", response_model=DentistReviewResponse)
def save_dentist_review(analysis_id: str, payload: DentistReviewRequest) -> DentistReviewResponse:
    """Store a dentist's confirm / correct verdicts on the AI findings and urgency."""
    analysis = analysis_store.get_analysis(analysis_id)
    if not analysis:
        raise HTTPException(status_code=404, detail=f"Analysis '{analysis_id}' not found.")
    try:
        return workflow_service.save_review(analysis, payload)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


@router.get("/queue", response_model=QueueResponse)
def get_patient_queue(
    since: Optional[str] = Query(None, max_length=64, description="ISO timestamp; defaults to the last 24 hours"),
) -> QueueResponse:
    """Scans since a given time, sorted urgent -> prompt -> routine, with dentist-review status."""
    return workflow_service.build_queue(since)
