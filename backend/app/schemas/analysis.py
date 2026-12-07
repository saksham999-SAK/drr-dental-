from typing import List, Optional, Dict, Any, Literal
from pydantic import BaseModel, Field

# Helper: FDI Tooth dictionary with standard clinical anatomy
FDI_TOOTH_NAMES: Dict[str, Dict[str, Any]] = {
    # Quadrant 1: Upper Right (Patient's Right, Viewer's Left on standard radiograph)
    "18": {"name": "Maxillary Right Third Molar", "type": "Molar", "quadrant": 1},
    "17": {"name": "Maxillary Right Second Molar", "type": "Molar", "quadrant": 1},
    "16": {"name": "Maxillary Right First Molar", "type": "Molar", "quadrant": 1},
    "15": {"name": "Maxillary Right Second Premolar", "type": "Premolar", "quadrant": 1},
    "14": {"name": "Maxillary Right First Premolar", "type": "Premolar", "quadrant": 1},
    "13": {"name": "Maxillary Right Canine", "type": "Canine", "quadrant": 1},
    "12": {"name": "Maxillary Right Lateral Incisor", "type": "Incisor", "quadrant": 1},
    "11": {"name": "Maxillary Right Central Incisor", "type": "Incisor", "quadrant": 1},
    
    # Quadrant 2: Upper Left (Patient's Left, Viewer's Right)
    "21": {"name": "Maxillary Left Central Incisor", "type": "Incisor", "quadrant": 2},
    "22": {"name": "Maxillary Left Lateral Incisor", "type": "Incisor", "quadrant": 2},
    "23": {"name": "Maxillary Left Canine", "type": "Canine", "quadrant": 2},
    "24": {"name": "Maxillary Left First Premolar", "type": "Premolar", "quadrant": 2},
    "25": {"name": "Maxillary Left Second Premolar", "type": "Premolar", "quadrant": 2},
    "26": {"name": "Maxillary Left First Molar", "type": "Molar", "quadrant": 2},
    "27": {"name": "Maxillary Left Second Molar", "type": "Molar", "quadrant": 2},
    "28": {"name": "Maxillary Left Third Molar", "type": "Molar", "quadrant": 2},

    # Quadrant 3: Lower Left (Patient's Left, Viewer's Right)
    "31": {"name": "Mandibular Left Central Incisor", "type": "Incisor", "quadrant": 3},
    "32": {"name": "Mandibular Left Lateral Incisor", "type": "Incisor", "quadrant": 3},
    "33": {"name": "Mandibular Left Canine", "type": "Canine", "quadrant": 3},
    "34": {"name": "Mandibular Left First Premolar", "type": "Premolar", "quadrant": 3},
    "35": {"name": "Mandibular Left Second Premolar", "type": "Premolar", "quadrant": 3},
    "36": {"name": "Mandibular Left First Molar", "type": "Molar", "quadrant": 3},
    "37": {"name": "Mandibular Left Second Molar", "type": "Molar", "quadrant": 3},
    "38": {"name": "Mandibular Left Third Molar", "type": "Molar", "quadrant": 3},

    # Quadrant 4: Lower Right (Patient's Right, Viewer's Left)
    "41": {"name": "Mandibular Right Central Incisor", "type": "Incisor", "quadrant": 4},
    "42": {"name": "Mandibular Right Lateral Incisor", "type": "Incisor", "quadrant": 4},
    "43": {"name": "Mandibular Right Canine", "type": "Canine", "quadrant": 4},
    "44": {"name": "Mandibular Right First Premolar", "type": "Premolar", "quadrant": 4},
    "45": {"name": "Mandibular Right Second Premolar", "type": "Premolar", "quadrant": 4},
    "46": {"name": "Mandibular Right First Molar", "type": "Molar", "quadrant": 4},
    "47": {"name": "Mandibular Right Second Molar", "type": "Molar", "quadrant": 4},
    "48": {"name": "Mandibular Right Third Molar", "type": "Molar", "quadrant": 4},
}

ALL_32_FDI_TEETH = sorted(list(FDI_TOOTH_NAMES.keys()))

class BoundingBox(BaseModel):
    x1: float
    y1: float
    x2: float
    y2: float
    width: float
    height: float

class ToothDetection(BaseModel):
    id: str
    fdi_number: str
    anatomical_name: str
    quadrant: int
    tooth_type: str
    confidence: float
    box: BoundingBox
    associated_diseases: List[str] = Field(default_factory=list)

class DiseaseDetection(BaseModel):
    id: str
    disease_name: str
    confidence: float
    box: BoundingBox
    associated_tooth: Optional[str] = None
    overlap_ratio: Optional[float] = None

class EnumerationResult(BaseModel):
    model_name: str = "dentex_yolo11m"
    detections_count: int
    teeth: List[ToothDetection]
    missing_teeth_fdi: List[str]

class DiseaseAnalysisResult(BaseModel):
    model_name: str = "yolo11m_disease"
    detections_count: int
    diseases: List[DiseaseDetection]
    summary_counts: Dict[str, int]

class CombinedFinding(BaseModel):
    tooth_number: str
    anatomical_name: str
    quadrant: int
    findings: List[str]
    highest_severity: str = "Normal"  # Normal, Low, Moderate, High
    confidence: float
    details: str

# ---------------------------------------------------------------------------
# Enhanced RestorationPlanningGuidance — replaces chairside question lists
# with concise, structured clinical guidance sections.
# ---------------------------------------------------------------------------
class RestorationPlanningGuidance(BaseModel):
    tooth_number: str
    anatomical_name: str
    condition: str
    # Plain-language explanation of what the AI finding suggests
    clinical_interpretation: str
    # What type of clinical assessment/follow-up is needed
    recommended_next_step: str
    # Possible treatment categories (not prescriptions); empty string if N/A
    treatment_considerations: str
    # Legacy field kept for backward compatibility with any stored analyses
    # New analyses will have empty list; field will be removed in a future version
    evaluation_questions: List[str] = Field(default_factory=list)
    disclaimer: str = (
        "Informational decision-support only. Not a clinical diagnosis or treatment prescription. "
        "Requires comprehensive clinical examination by a licensed dental professional."
    )

# ---------------------------------------------------------------------------
# Tooth Alignment Screening — geometric analysis of detected tooth positions
# ---------------------------------------------------------------------------
class AlignmentFinding(BaseModel):
    """A single region or tooth flagged during alignment screening."""
    region: str                    # e.g. "Upper arch — region near tooth T13-T15"
    tooth_fdi: Optional[str]       # specific tooth FDI if identifiable, else None
    deviation_px: Optional[float]  # deviation from estimated arch curve in pixels
    deviation_normalized: Optional[float]  # deviation as fraction of avg tooth width
    description: str               # plain-language explanation of the finding
    requires_assessment: bool      # whether clinical orthodontic assessment is suggested

class AlignmentScreeningResult(BaseModel):
    """Result of the geometric tooth alignment screening module."""
    sufficient_data: bool          # False if <4 teeth detected per arch
    arch: str                      # "upper", "lower", or "both"
    teeth_analyzed: int
    flagged_count: int
    findings: List[AlignmentFinding]
    # Points along estimated arch curve: list of [x, y] pairs
    arch_curve_points: List[List[float]] = Field(default_factory=list)
    # Tooth centers used in the analysis: list of {fdi, cx, cy}
    tooth_centers: List[Dict[str, Any]] = Field(default_factory=list)
    # Spacing ratios between adjacent teeth (normalized by avg tooth width)
    spacing_ratios: List[Dict[str, Any]] = Field(default_factory=list)
    limitation_note: str = (
        "This is a preliminary 2D geometric screening based on panoramic X-ray bounding-box detections only. "
        "It does not constitute a validated orthodontic diagnostic assessment. "
        "Panoramic radiographs have inherent distortion and do not support reliable measurement of "
        "crowding, rotation, crossbite, overbite, or overjet. All findings require evaluation by a "
        "qualified dental or orthodontic professional."
    )
    insufficient_data_reason: Optional[str] = None

# ---------------------------------------------------------------------------

class ImageInfo(BaseModel):
    filename: str
    width: int
    height: int
    file_size_bytes: int

class ImageUrls(BaseModel):
    original: str
    annotated: str
    teeth_only: Optional[str] = None
    diseases_only: Optional[str] = None

class ModelMetadata(BaseModel):
    model_type: str
    architecture: str
    classes: List[str]
    input_size: int
    device: str
    ready: bool
    path: str

class ModelsInfoResponse(BaseModel):
    status: str
    enumeration: ModelMetadata
    disease: ModelMetadata
    device: str

class HealthResponse(BaseModel):
    status: str
    app_name: str
    version: str
    device: str
    enumeration_model_ready: bool
    disease_model_ready: bool

class AnalysisResponse(BaseModel):
    analysis_id: str
    created_at: str
    image_info: ImageInfo
    image_urls: ImageUrls
    enumeration: EnumerationResult
    disease_analysis: DiseaseAnalysisResult
    combined_findings: List[CombinedFinding]
    restoration_guidance: List[RestorationPlanningGuidance]
    # New optional field — None for old stored analyses, populated for new ones
    alignment_screening: Optional[AlignmentScreeningResult] = None
    model_metadata: Dict[str, Any]
    warnings: List[str]
    disclaimer: str = (
        "DentalAI is a computer-assisted decision support prototype for research and educational purposes. "
        "Predictions are probabilistic and not clinical diagnoses. All findings require comprehensive evaluation by a licensed dental professional."
    )


# ---------------------------------------------------------------------------
# C1 Health Worker Copilot & Triage Schemas ("$15-an-hour expert" workflow)
# ---------------------------------------------------------------------------
class ChecklistItem(BaseModel):
    """Actionable chairside question/check for a non-specialist health worker."""
    id: str
    question: str
    why_it_matters: str
    red_flag_answer: str


class AffectedToothPlain(BaseModel):
    """Plain-language summary of an affected tooth for workers & patients."""
    tooth_number: str
    plain_location: str
    condition_plain: str
    urgency: Literal["routine", "prompt", "urgent"]
    confidence: float


class WorkerTriageSummary(BaseModel):
    """Structured triage briefing enabling a non-specialist worker to screen & escalate."""
    analysis_id: str
    language: str = "English"
    urgency_level: Literal["routine", "prompt", "urgent"]
    urgency_label: str
    headline: str
    plain_language_summary: str
    patient_explanation: str
    worker_checklist: List[ChecklistItem] = Field(default_factory=list)
    escalation_criteria: List[str] = Field(default_factory=list)
    affected_teeth_plain: List[AffectedToothPlain] = Field(default_factory=list)
    # Home-care & prevention tips for the patient (no medicine names or doses)
    prevention_advice: List[str] = Field(default_factory=list)
    generation_mode: str


class CopilotChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class CopilotRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)
    language: str = "English"
    audience: Literal["health_worker", "patient"] = "health_worker"
    checked_items: List[str] = Field(default_factory=list)
    patient_notes: Optional[str] = None
    history: List[CopilotChatMessage] = Field(default_factory=list)


class CopilotResponse(BaseModel):
    reply: str
    recommended_urgency: Literal["routine", "prompt", "urgent"]
    should_escalate: bool
    escalation_reason: Optional[str] = None
    suggested_follow_ups: List[str] = Field(default_factory=list)
    provider: str


class EscalationHandoffRequest(BaseModel):
    worker_name: str = "Community Health Worker"
    clinic_location: str = "Primary Screening Desk"
    patient_symptoms: str = ""
    checked_red_flags: List[str] = Field(default_factory=list)
    language: str = "English"
    # Optional link to the dentist review page, supplied by the frontend
    review_url: Optional[str] = Field(default=None, max_length=500)


class EscalationHandoffResponse(BaseModel):
    handoff_id: str
    analysis_id: str
    created_at: str
    urgency_level: Literal["routine", "prompt", "urgent"]
    urgency_label: str
    sbar_summary: str
    handoff_note_text: str
    report_pdf_url: str
    provider: str
    worker_name: Optional[str] = None
    clinic_location: Optional[str] = None


class LLMStatusResponse(BaseModel):
    active: bool
    provider: str
    model: Optional[str] = None
    supported_providers: List[str] = Field(default_factory=lambda: ["gemini", "openai", "groq", "anthropic"])


class AssistantRequest(BaseModel):
    """Global AI Assistant chat request, optionally grounded to an open scan."""
    message: str = Field(..., min_length=1, max_length=2000)
    language: str = Field(default="English", max_length=40)
    current_path: Optional[str] = Field(default=None, max_length=200)
    analysis_id: Optional[str] = Field(default=None, max_length=120)
    history: List[CopilotChatMessage] = Field(default_factory=list)


class AssistantResponse(BaseModel):
    """Global AI Assistant response with optional scan-linked triage signals."""
    reply: str
    suggested_follow_ups: List[str] = Field(default_factory=list)
    provider: str
    has_scan_context: bool = False
    analysis_id: Optional[str] = None
    recommended_urgency: Optional[Literal["routine", "prompt", "urgent"]] = None
    should_escalate: bool = False
    escalation_reason: Optional[str] = None


# ---------------------------------------------------------------------------
# Dentist review (confirm / correct the AI) and clinic patient queue
# ---------------------------------------------------------------------------
UrgencyLiteral = Literal["routine", "prompt", "urgent"]


class FindingReview(BaseModel):
    """A dentist's verdict on one AI disease detection."""
    finding_id: str = Field(..., max_length=120)
    verdict: Literal["confirmed", "rejected", "unsure"]
    note: str = Field(default="", max_length=500)


class DentistReviewRequest(BaseModel):
    reviewer_name: str = Field(default="Reviewing Dentist", max_length=120)
    finding_reviews: List[FindingReview] = Field(default_factory=list)
    agreed_urgency: UrgencyLiteral
    missed_findings: str = Field(default="", max_length=2000)
    notes: str = Field(default="", max_length=2000)


class DentistReviewResponse(DentistReviewRequest):
    analysis_id: str
    reviewed_at: str
    ai_urgency: UrgencyLiteral
    urgency_agreed: bool
    confirmed_count: int
    rejected_count: int
    unsure_count: int


class QueueItem(BaseModel):
    analysis_id: str
    created_at: str
    urgency_level: UrgencyLiteral
    urgency_label: str
    scan_urgency: UrgencyLiteral
    escalated_by_symptoms: bool = False
    top_finding: Optional[str] = None
    flagged_teeth_count: int = 0
    lesion_count: int = 0
    teeth_detected: int = 0
    handoff_created: bool = False
    clinic_location: Optional[str] = None
    review_status: Literal["pending", "reviewed"] = "pending"
    review_urgency: Optional[UrgencyLiteral] = None
    reviewer_name: Optional[str] = None


class ReviewStats(BaseModel):
    """Agreement between dentists and the AI across all stored reviews."""
    reviewed_scans: int = 0
    findings_reviewed: int = 0
    findings_confirmed: int = 0
    findings_rejected: int = 0
    findings_unsure: int = 0
    urgency_agreed_count: int = 0


class QueueResponse(BaseModel):
    generated_at: str
    since: str
    items: List[QueueItem] = Field(default_factory=list)
    counts: Dict[str, int] = Field(default_factory=dict)
    review_stats: ReviewStats = Field(default_factory=ReviewStats)
