"""
Clinic workflow features built on top of stored analyses:

- Dentist review: a licensed dentist confirms or corrects each AI finding and the
  urgency level. Reviews are stored per scan as review.json and summarised into
  agreement statistics (evidence for "does the worker + AI do it well?").
- Patient queue: the day's scans sorted urgent -> prompt -> routine, combining the
  rule-based scan urgency with any symptom escalation recorded in a handoff.
"""
import logging
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional

from backend.app.schemas.analysis import (
    AnalysisResponse,
    DentistReviewRequest,
    DentistReviewResponse,
    QueueItem,
    QueueResponse,
    ReviewStats,
)
from backend.app.services.copilot_service import URGENCY_LABELS, copilot_service
from backend.app.storage.analysis_store import analysis_store

logger = logging.getLogger("dental_ai.workflow_service")

REVIEW_FILENAME = "review.json"
URGENCY_RANK: Dict[str, int] = {"urgent": 0, "prompt": 1, "routine": 2}


def _parse_ts(value: str) -> Optional[datetime]:
    try:
        ts = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (ValueError, AttributeError):
        return None
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=timezone.utc)
    return ts


def _max_urgency(a: str, b: str) -> str:
    return a if URGENCY_RANK.get(a, 2) <= URGENCY_RANK.get(b, 2) else b


class WorkflowService:
    # ── Dentist review ────────────────────────────────────────────────────
    def get_review(self, analysis_id: str) -> Optional[DentistReviewResponse]:
        data = analysis_store.load_json_artifact(analysis_id, REVIEW_FILENAME)
        if not data:
            return None
        try:
            return DentistReviewResponse.model_validate(data)
        except Exception as exc:
            logger.warning(f"Ignoring malformed review for {analysis_id}: {exc}")
            return None

    def save_review(
        self, analysis: AnalysisResponse, req: DentistReviewRequest
    ) -> DentistReviewResponse:
        valid_ids = {d.id for d in analysis.disease_analysis.diseases}
        unknown = [r.finding_id for r in req.finding_reviews if r.finding_id not in valid_ids]
        if unknown:
            raise ValueError(f"Unknown finding id(s) for this scan: {', '.join(unknown[:5])}")

        # Keep the last verdict per finding
        by_id = {r.finding_id: r for r in req.finding_reviews}
        reviews = list(by_id.values())
        ai_urgency = copilot_service._compute_baseline_urgency(analysis)

        response = DentistReviewResponse(
            reviewer_name=req.reviewer_name.strip() or "Reviewing Dentist",
            finding_reviews=reviews,
            agreed_urgency=req.agreed_urgency,
            missed_findings=req.missed_findings.strip(),
            notes=req.notes.strip(),
            analysis_id=analysis.analysis_id,
            reviewed_at=datetime.now(timezone.utc).isoformat(),
            ai_urgency=ai_urgency,
            urgency_agreed=req.agreed_urgency == ai_urgency,
            confirmed_count=sum(1 for r in reviews if r.verdict == "confirmed"),
            rejected_count=sum(1 for r in reviews if r.verdict == "rejected"),
            unsure_count=sum(1 for r in reviews if r.verdict == "unsure"),
        )
        analysis_store.save_json_artifact(analysis.analysis_id, REVIEW_FILENAME, response.model_dump())
        return response

    def review_stats(self) -> ReviewStats:
        stats = ReviewStats()
        for analysis_id in analysis_store.list_analysis_ids():
            review = self.get_review(analysis_id)
            if not review:
                continue
            stats.reviewed_scans += 1
            stats.findings_reviewed += len(review.finding_reviews)
            stats.findings_confirmed += review.confirmed_count
            stats.findings_rejected += review.rejected_count
            stats.findings_unsure += review.unsure_count
            stats.urgency_agreed_count += 1 if review.urgency_agreed else 0
        return stats

    # ── Patient queue ─────────────────────────────────────────────────────
    def _latest_handoff(self, analysis_id: str) -> Optional[dict]:
        handoffs = analysis_store.list_json_artifacts(analysis_id, "handoff_")
        if not handoffs:
            return None
        return max(handoffs, key=lambda h: str(h.get("created_at", "")))

    def _queue_item(self, analysis: AnalysisResponse) -> QueueItem:
        scan_urgency = copilot_service._compute_baseline_urgency(analysis)
        affected = copilot_service._build_affected_teeth_plain(analysis)
        affected.sort(key=lambda a: (URGENCY_RANK[a.urgency], -a.confidence))

        top_finding = None
        if affected:
            top_finding = f"{affected[0].plain_location}: {affected[0].condition_plain}"
        elif analysis.disease_analysis.detections_count:
            top_finding = f"{analysis.disease_analysis.detections_count} area(s) flagged, tooth not identified"

        handoff = self._latest_handoff(analysis.analysis_id)
        urgency = scan_urgency
        escalated = False
        if handoff and handoff.get("urgency_level") in URGENCY_RANK:
            combined = _max_urgency(scan_urgency, handoff["urgency_level"])
            escalated = combined != scan_urgency
            urgency = combined

        review = self.get_review(analysis.analysis_id)
        clinic = (handoff or {}).get("clinic_location") or None

        return QueueItem(
            analysis_id=analysis.analysis_id,
            created_at=analysis.created_at,
            urgency_level=urgency,
            urgency_label=URGENCY_LABELS[urgency],
            scan_urgency=scan_urgency,
            escalated_by_symptoms=escalated,
            top_finding=top_finding,
            flagged_teeth_count=len(affected),
            lesion_count=analysis.disease_analysis.detections_count,
            teeth_detected=analysis.enumeration.detections_count,
            handoff_created=handoff is not None,
            clinic_location=clinic,
            review_status="reviewed" if review else "pending",
            review_urgency=review.agreed_urgency if review else None,
            reviewer_name=review.reviewer_name if review else None,
        )

    def build_queue(self, since: Optional[str] = None) -> QueueResponse:
        now = datetime.now(timezone.utc)
        since_dt = _parse_ts(since) if since else None
        if since_dt is None:
            since_dt = now - timedelta(hours=24)

        items: List[QueueItem] = []
        for analysis_id in analysis_store.list_analysis_ids():
            analysis = analysis_store.get_analysis(analysis_id)
            if not analysis:
                continue
            created = _parse_ts(analysis.created_at)
            if created is None or created < since_dt:
                continue
            try:
                items.append(self._queue_item(analysis))
            except Exception as exc:
                logger.warning(f"Skipping {analysis_id} in queue: {exc}")

        # Urgent first; within a level, not-yet-reviewed first, then whoever has waited longest
        items.sort(
            key=lambda it: (
                URGENCY_RANK[it.urgency_level],
                it.review_status == "reviewed",
                it.created_at,
            )
        )
        counts = {level: sum(1 for it in items if it.urgency_level == level) for level in URGENCY_RANK}
        return QueueResponse(
            generated_at=now.isoformat(),
            since=since_dt.isoformat(),
            items=items,
            counts=counts,
            review_stats=self.review_stats(),
        )


workflow_service = WorkflowService()
