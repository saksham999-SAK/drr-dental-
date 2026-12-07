"""
Health Worker Clinical Copilot Service (C1 — "$15-an-hour expert")
====================================================================
Transforms raw YOLO11m tooth enumeration and pathology detections into:
  1. Plain-language worker triage briefings & patient scripts (multilingual)
  2. Guided chairside screening checklists with red-flag escalation triggers
  3. Grounded interactive Q&A for frontline workers and patients
  4. Structured SBAR Dentist Escalation Handoff notes

Supports Gemini, OpenAI, Groq, and Anthropic via environment variables
(via httpx, requiring no extra SDK dependencies) and automatically falls back
to deterministic clinical triage rules if no API key is configured.
"""

import json
import logging
import os
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional, Tuple

import httpx

from backend.app.config import settings
from backend.app.schemas.analysis import (
    AffectedToothPlain,
    AnalysisResponse,
    AssistantRequest,
    AssistantResponse,
    ChecklistItem,
    CombinedFinding,
    CopilotRequest,
    CopilotResponse,
    DentistReviewResponse,
    EscalationHandoffRequest,
    EscalationHandoffResponse,
    LLMStatusResponse,
    WorkerTriageSummary,
)

logger = logging.getLogger("dental_ai.copilot_service")

UrgencyLevel = Literal["routine", "prompt", "urgent"]

URGENCY_LABELS: Dict[UrgencyLevel, str] = {
    "urgent": "Urgent Dentist Referral (24–48 hrs)",
    "prompt": "Prompt Dentist Visit (Within 1–2 Weeks)",
    "routine": "Routine Checkup / Preventive Care",
}

QUADRANT_PLAIN_SIDE: Dict[int, str] = {
    1: "Upper Right",
    2: "Upper Left",
    3: "Lower Left",
    4: "Lower Right",
}

PLAIN_CONDITION_MAP: Dict[str, Dict[str, Any]] = {
    "Deep_Caries": {
        "label": "Deep cavity near the tooth nerve",
        "urgency": "urgent",
        "weight": 3,
        "risk_note": "Decay may be close to the inner pulp, risking infection or severe pain if delayed.",
    },
    "Periapical_Lesion": {
        "label": "Possible root-tip inflammation / hidden infection",
        "urgency": "urgent",
        "weight": 3,
        "risk_note": "Dark spot around the root tip often signals nerve involvement or localized infection.",
    },
    "Caries": {
        "label": "Tooth decay (cavity)",
        "urgency": "prompt",
        "weight": 2,
        "risk_note": "Early-to-moderate cavity that usually needs a filling before it deepens.",
    },
    "Impacted": {
        "label": "Trapped / impacted tooth",
        "urgency": "prompt",
        "weight": 2,
        "risk_note": "Tooth angle or blocked path can press on neighbors or trap food and bacteria.",
    },
}

RED_FLAG_KEYWORDS = (
    "swelling",
    "swollen",
    "fever",
    "pus",
    "abscess",
    "bleeding",
    "throbbing",
    "unbearable",
    "severe pain",
    "can't sleep",
    "cannot sleep",
    "numb",
    "numbness",
    "difficulty swallowing",
    "jaw lock",
    "trismus",
)

# Whole-word matching, so "tooth number 46" does not trip "numb" and
# "pushing" does not trip "pus".
RED_FLAG_PATTERN = re.compile(
    r"\b(" + "|".join(re.escape(kw) for kw in RED_FLAG_KEYWORDS) + r")\b"
)


def _find_red_flags(text: str) -> List[str]:
    """Return red-flag keywords found as whole words, in keyword-list order."""
    found = {m.group(1) for m in RED_FLAG_PATTERN.finditer(text.lower())}
    return [kw for kw in RED_FLAG_KEYWORDS if kw in found]


def _friendly_tooth_location(tooth_number: str, anatomical_name: str, quadrant: int) -> str:
    """Convert clinical anatomical name into plain-language location."""
    side = QUADRANT_PLAIN_SIDE.get(quadrant, "")
    lower = anatomical_name.lower()
    if "third molar" in lower:
        kind = "wisdom tooth (backmost molar)"
    elif "molar" in lower:
        kind = "back chewing tooth (molar)"
    elif "premolar" in lower:
        kind = "side chewing tooth (premolar)"
    elif "canine" in lower:
        kind = "pointed tooth (canine)"
    elif "incisor" in lower:
        kind = "front tooth (incisor)"
    else:
        kind = "tooth"
    prefix = f"{side} " if side else ""
    return f"{prefix}{kind} (#{tooth_number})".strip()


def _extract_json_block(text: str) -> Optional[Dict[str, Any]]:
    """Parse JSON from an LLM response, tolerating markdown code fences."""
    cleaned = text.strip()
    fence_match = re.search(r"```(?:json)?\s*(\{.*\})\s*```", cleaned, re.DOTALL)
    if fence_match:
        cleaned = fence_match.group(1)
    else:
        brace_match = re.search(r"\{.*\}", cleaned, re.DOTALL)
        if brace_match:
            cleaned = brace_match.group(0)
    try:
        parsed = json.loads(cleaned)
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        return None


class CopilotService:
    """LLM-powered clinical triage copilot with deterministic clinical fallback."""

    def get_active_provider(self) -> Tuple[str, Optional[str], Optional[str]]:
        """Return (provider_name, api_key, model_name) based on env configuration."""
        preferred = (os.getenv("LLM_PROVIDER") or settings.LLM_PROVIDER or "auto").lower()
        candidates = [
            ("gemini", os.getenv("GEMINI_API_KEY") or settings.GEMINI_API_KEY, os.getenv("GEMINI_MODEL") or settings.GEMINI_MODEL),
            ("openai", os.getenv("OPENAI_API_KEY") or settings.OPENAI_API_KEY, os.getenv("OPENAI_MODEL") or settings.OPENAI_MODEL),
            ("groq", os.getenv("GROQ_API_KEY") or settings.GROQ_API_KEY, os.getenv("GROQ_MODEL") or settings.GROQ_MODEL),
            ("anthropic", os.getenv("ANTHROPIC_API_KEY") or settings.ANTHROPIC_API_KEY, os.getenv("ANTHROPIC_MODEL") or settings.ANTHROPIC_MODEL),
        ]
        if preferred != "auto":
            for name, key, model in candidates:
                if name == preferred and key:
                    return name, key, model
            return "fallback", None, None

        for name, key, model in candidates:
            if key:
                return name, key, model
        return "fallback", None, None

    def get_status(self) -> LLMStatusResponse:
        provider, key, model = self.get_active_provider()
        return LLMStatusResponse(
            active=bool(key),
            provider=provider,
            model=model if key else None,
        )

    def _compute_baseline_urgency(self, analysis: AnalysisResponse) -> UrgencyLevel:
        """Compute deterministic urgency strictly from detected conditions."""
        max_weight = 0
        for finding in analysis.combined_findings:
            for disease in finding.findings:
                meta = PLAIN_CONDITION_MAP.get(disease)
                if meta:
                    max_weight = max(max_weight, meta["weight"])
        for disease in analysis.disease_analysis.diseases:
            meta = PLAIN_CONDITION_MAP.get(disease.disease_name)
            if meta:
                max_weight = max(max_weight, meta["weight"])

        if max_weight >= 3:
            return "urgent"
        if max_weight >= 2:
            return "prompt"
        if analysis.alignment_screening and analysis.alignment_screening.flagged_count > 0:
            return "prompt"
        return "routine"

    def _build_affected_teeth_plain(self, analysis: AnalysisResponse) -> List[AffectedToothPlain]:
        items: List[AffectedToothPlain] = []
        for finding in analysis.combined_findings:
            best_urgency: UrgencyLevel = "routine"
            plain_parts: List[str] = []
            for d in finding.findings:
                meta = PLAIN_CONDITION_MAP.get(d)
                if meta:
                    plain_parts.append(meta["label"])
                    if meta["urgency"] == "urgent":
                        best_urgency = "urgent"
                    elif meta["urgency"] == "prompt" and best_urgency != "urgent":
                        best_urgency = "prompt"
                else:
                    plain_parts.append(d.replace("_", " "))

            items.append(
                AffectedToothPlain(
                    tooth_number=finding.tooth_number,
                    plain_location=_friendly_tooth_location(
                        finding.tooth_number, finding.anatomical_name, finding.quadrant
                    ),
                    condition_plain=", ".join(plain_parts) if plain_parts else "Area flagged for review",
                    urgency=best_urgency,
                    confidence=round(finding.confidence, 2),
                )
            )
        return items

    def _build_grounding_context(self, analysis: AnalysisResponse) -> Dict[str, Any]:
        """Build compact, strictly grounded context from YOLO outputs for LLM prompts."""
        affected = self._build_affected_teeth_plain(analysis)
        unmapped_diseases = [
            {
                "disease": d.disease_name,
                "confidence": round(d.confidence, 2),
            }
            for d in analysis.disease_analysis.diseases
            if not d.associated_tooth
        ]
        alignment_summary = None
        if analysis.alignment_screening:
            alignment_summary = {
                "sufficient_data": analysis.alignment_screening.sufficient_data,
                "flagged_count": analysis.alignment_screening.flagged_count,
                "flagged_regions": [f.region for f in analysis.alignment_screening.findings[:5]],
            }
        return {
            "analysis_id": analysis.analysis_id,
            "teeth_detected_count": analysis.enumeration.detections_count,
            "missing_teeth_fdi": analysis.enumeration.missing_teeth_fdi[:12],
            "disease_counts": analysis.disease_analysis.summary_counts,
            "affected_teeth": [a.model_dump() for a in affected],
            "unmapped_lesions": unmapped_diseases,
            "alignment_screening": alignment_summary,
            "baseline_urgency": self._compute_baseline_urgency(analysis),
        }

    def _build_deterministic_checklist(self, analysis: AnalysisResponse) -> List[ChecklistItem]:
        diseases = {
            d.disease_name for d in analysis.disease_analysis.diseases
        } | {
            f for cf in analysis.combined_findings for f in cf.findings
        }
        checklist: List[ChecklistItem] = [
            ChecklistItem(
                id="chk_swelling_fever",
                question="Does the patient have facial or gum swelling, pus, or fever?",
                why_it_matters="Swelling or fever indicates infection may be spreading beyond the tooth.",
                red_flag_answer="Yes — visible swelling, pus, fever, or difficulty swallowing",
            ),
            ChecklistItem(
                id="chk_sleep_pain",
                question="Is there severe throbbing pain that wakes the patient at night?",
                why_it_matters="Spontaneous night pain strongly suggests deep nerve inflammation.",
                red_flag_answer="Yes — constant throbbing or pain disturbing sleep",
            ),
        ]
        if "Deep_Caries" in diseases or "Caries" in diseases:
            checklist.append(
                ChecklistItem(
                    id="chk_thermal_lingering",
                    question="Does pain linger for more than 10 seconds after hot or cold drinks?",
                    why_it_matters="Lingering cold/heat pain helps distinguish reversible decay from nerve involvement.",
                    red_flag_answer="Yes — sharp pain that lingers after stimulus is removed",
                )
            )
        if "Periapical_Lesion" in diseases:
            checklist.append(
                ChecklistItem(
                    id="chk_bite_tenderness",
                    question="Does the tooth hurt sharply when biting down or tapping gently?",
                    why_it_matters="Biting tenderness near a root-tip spot points to active inflammation around the root.",
                    red_flag_answer="Yes — pain on biting or localized gum bump",
                )
            )
        if "Impacted" in diseases:
            checklist.append(
                ChecklistItem(
                    id="chk_jaw_trismus",
                    question="Is there pain at the back of the jaw or trouble opening the mouth fully?",
                    why_it_matters="Impacted molars can cause gum-flap infections (pericoronitis) or jaw stiffness.",
                    red_flag_answer="Yes — jaw stiffness, swollen back gum, or ear/jaw pain",
                )
            )
        return checklist

    def _build_prevention_advice(self, analysis: AnalysisResponse) -> List[str]:
        """Rule-based home-care and prevention tips. Never names medicines or doses."""
        diseases = {
            d.disease_name for d in analysis.disease_analysis.diseases
        } | {
            f for cf in analysis.combined_findings for f in cf.findings
        }
        tips: List[str] = [
            "Brush twice a day for two minutes with a fluoride toothpaste, including the back teeth.",
            "Keep sweets, sugary tea and soft drinks to mealtimes instead of sipping or snacking all day.",
            "Rinse the mouth with plain water after eating.",
        ]
        if "Deep_Caries" in diseases or "Periapical_Lesion" in diseases:
            tips.append(
                "Until the dentist visit, chew on the other side and avoid very hot, cold or sweet food on the painful tooth."
            )
            tips.append(
                "Do not put tablets, tobacco or other remedies on the gum. If pain medicine is needed, ask a pharmacist or doctor."
            )
        elif "Caries" in diseases:
            tips.append("A small cavity can be filled simply if treated early, so do not wait until it hurts.")
        if "Impacted" in diseases:
            tips.append(
                "Clean gently around the back teeth; a warm salt-water rinse after meals can help keep the area clean."
            )
        tips.append("See a dentist for a check-up at least once a year, even without pain.")
        return tips

    def _deterministic_triage(self, analysis: AnalysisResponse, language: str) -> WorkerTriageSummary:
        urgency = self._compute_baseline_urgency(analysis)
        affected = self._build_affected_teeth_plain(analysis)
        checklist = self._build_deterministic_checklist(analysis)
        counts = analysis.disease_analysis.summary_counts

        if affected:
            top_list = ", ".join(f"{a.plain_location} ({a.condition_plain})" for a in affected[:3])
            more = f" plus {len(affected) - 3} more area(s)" if len(affected) > 3 else ""
            headline = (
                f"{len(affected)} tooth area(s) need attention — priority: {affected[0].plain_location}."
            )
            plain_summary = (
                f"The X-ray scan localized {analysis.enumeration.detections_count} teeth and flagged "
                f"{analysis.disease_analysis.detections_count} lesion(s): {top_list}{more}. "
                f"Use the checklist below to check for red-flag symptoms before scheduling care."
            )
            patient_script = (
                f"Your X-ray shows {len(affected)} spot(s) that a dentist should check, especially around "
                f"your {affected[0].plain_location.lower()} where we see signs of {affected[0].condition_plain.lower()}. "
                f"This screening helps us decide how quickly you should see the dentist—let me ask you a few quick pain questions."
            )
        elif counts:
            headline = "Suspicious dental regions detected on the X-ray requiring dentist review."
            plain_summary = (
                f"The scan detected {analysis.disease_analysis.detections_count} lesion(s) "
                f"({', '.join(f'{k.replace('_', ' ')} x{v}' for k, v in counts.items())}), "
                "though exact tooth mapping was partial. Ask the patient where discomfort is felt."
            )
            patient_script = (
                "Your scan highlighted an area that a dentist should examine closely. "
                "Let me note your symptoms so the dentist knows where to look first."
            )
        else:
            headline = "No cavities, root infections, or impacted teeth flagged on this scan."
            plain_summary = (
                f"All {analysis.enumeration.detections_count} detected teeth appeared clear of major lesions "
                "in the AI screening. Recommend routine dental hygiene and periodic checkups."
            )
            patient_script = (
                "Good news from the initial scan: no obvious deep cavities or root infections were flagged. "
                "If you aren't having pain, a routine dental checkup is still recommended."
            )

        escalation_criteria = [
            "Any visible facial swelling, gum boil/pus, or fever",
            "Severe throbbing pain preventing sleep or eating",
            "Deep cavity near the nerve or root-tip radiolucency confirmed with tenderness",
        ]

        if language.lower() != "english":
            plain_summary += f" (Note: Add an LLM API key in backend/.env for automatic {language} translation.)"

        return WorkerTriageSummary(
            analysis_id=analysis.analysis_id,
            language=language,
            urgency_level=urgency,
            urgency_label=URGENCY_LABELS[urgency],
            headline=headline,
            plain_language_summary=plain_summary,
            patient_explanation=patient_script,
            worker_checklist=checklist,
            escalation_criteria=escalation_criteria,
            affected_teeth_plain=affected,
            prevention_advice=self._build_prevention_advice(analysis),
            generation_mode="clinical_rules_fallback",
        )

    async def _invoke_llm(self, system_prompt: str, user_prompt: str, expect_json: bool = False) -> Tuple[Optional[str], str]:
        """Dispatch prompt to the first configured LLM provider via httpx."""
        provider, api_key, model = self.get_active_provider()
        if not api_key or not model or provider == "fallback":
            return None, "clinical_rules_fallback"

        timeout = settings.LLM_TIMEOUT_SECONDS
        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                if provider == "gemini":
                    url = (
                        f"https://generativelanguage.googleapis.com/v1beta/models/"
                        f"{model}:generateContent?key={api_key}"
                    )
                    payload: Dict[str, Any] = {
                        "system_instruction": {"parts": [{"text": system_prompt}]},
                        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
                        "generationConfig": {"temperature": 0.2},
                    }
                    if expect_json:
                        payload["generationConfig"]["responseMimeType"] = "application/json"
                    res = await client.post(url, json=payload)
                    res.raise_for_status()
                    data = res.json()
                    text = data["candidates"][0]["content"]["parts"][0]["text"]
                    return text, f"llm:{provider}"

                if provider in ("openai", "groq"):
                    url = (
                        "https://api.openai.com/v1/chat/completions"
                        if provider == "openai"
                        else "https://api.groq.com/openai/v1/chat/completions"
                    )
                    payload = {
                        "model": model,
                        "temperature": 0.2,
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": user_prompt},
                        ],
                    }
                    if expect_json:
                        payload["response_format"] = {"type": "json_object"}
                    res = await client.post(
                        url,
                        headers={"Authorization": f"Bearer {api_key}"},
                        json=payload,
                    )
                    res.raise_for_status()
                    data = res.json()
                    text = data["choices"][0]["message"]["content"]
                    return text, f"llm:{provider}"

                if provider == "anthropic":
                    res = await client.post(
                        "https://api.anthropic.com/v1/messages",
                        headers={
                            "x-api-key": api_key,
                            "anthropic-version": "2023-06-01",
                            "content-type": "application/json",
                        },
                        json={
                            "model": model,
                            "max_tokens": 1200,
                            "temperature": 0.2,
                            "system": system_prompt,
                            "messages": [{"role": "user", "content": user_prompt}],
                        },
                    )
                    res.raise_for_status()
                    data = res.json()
                    text = data["content"][0]["text"]
                    return text, f"llm:{provider}"
        except Exception as exc:
            logger.warning(f"LLM call to '{provider}' failed, using fallback: {exc}")
        return None, "clinical_rules_fallback"

    async def generate_worker_triage(
        self,
        analysis: AnalysisResponse,
        language: str = "English",
    ) -> WorkerTriageSummary:
        """Generate a plain-language triage briefing & worker checklist."""
        baseline = self._deterministic_triage(analysis, language)
        context = self._build_grounding_context(analysis)

        system_prompt = (
            "You are a clinical dental triage copilot empowering a non-specialist community health worker "
            "($15/hr frontline screener) to interpret an AI-annotated panoramic dental X-ray safely.\n"
            "STRICT RULES:\n"
            "1. Only reference teeth, FDI numbers, and conditions present in the provided JSON findings.\n"
            "2. Never invent lesions, never prescribe medications/antibiotics, and never claim a final diagnosis.\n"
            "3. Translate all dental jargon into clear, empathetic plain language.\n"
            f"4. Write all user-facing strings in {language}.\n"
            "5. prevention_advice is practical home care and prevention for the patient until and after the dentist "
            "visit: brushing, diet, what to avoid, when to come back. Never name a medicine, dose or home remedy "
            "to put on the gum.\n"
            "6. Return ONLY valid JSON with keys: headline (string), plain_language_summary (string), "
            "patient_explanation (string), escalation_criteria (array of 3-4 short strings), "
            "worker_checklist (array of 3-4 objects each with id, question, why_it_matters, red_flag_answer), "
            "prevention_advice (array of 4-5 short strings)."
        )
        user_prompt = f"Grounded X-ray findings JSON:\n{json.dumps(context, ensure_ascii=False)}"

        raw_text, mode = await self._invoke_llm(system_prompt, user_prompt, expect_json=True)
        if not raw_text:
            return baseline

        parsed = _extract_json_block(raw_text)
        if not parsed:
            return baseline

        try:
            checklist_raw = parsed.get("worker_checklist") or []
            checklist = [
                ChecklistItem(
                    id=str(item.get("id") or f"chk_{i+1}"),
                    question=str(item["question"]),
                    why_it_matters=str(item.get("why_it_matters") or ""),
                    red_flag_answer=str(item.get("red_flag_answer") or "Yes"),
                )
                for i, item in enumerate(checklist_raw)
                if isinstance(item, dict) and item.get("question")
            ] or baseline.worker_checklist

            escalation_raw = parsed.get("escalation_criteria")
            escalation = (
                [str(x) for x in escalation_raw if x]
                if isinstance(escalation_raw, list) and escalation_raw
                else baseline.escalation_criteria
            )

            prevention_raw = parsed.get("prevention_advice")
            prevention = (
                [str(x).strip() for x in prevention_raw if isinstance(x, str) and x.strip()][:6]
                if isinstance(prevention_raw, list)
                else []
            ) or baseline.prevention_advice

            return WorkerTriageSummary(
                analysis_id=analysis.analysis_id,
                language=language,
                urgency_level=baseline.urgency_level,
                urgency_label=baseline.urgency_label,
                headline=str(parsed.get("headline") or baseline.headline),
                plain_language_summary=str(parsed.get("plain_language_summary") or baseline.plain_language_summary),
                patient_explanation=str(parsed.get("patient_explanation") or baseline.patient_explanation),
                worker_checklist=checklist,
                escalation_criteria=escalation,
                affected_teeth_plain=baseline.affected_teeth_plain,
                prevention_advice=prevention,
                generation_mode=mode,
            )
        except Exception as exc:
            logger.warning(f"Failed validating LLM triage JSON, using fallback: {exc}")
            return baseline

    def _detect_symptom_escalation(
        self,
        analysis: AnalysisResponse,
        text_inputs: List[str],
        checked_items: List[str],
    ) -> Tuple[UrgencyLevel, bool, Optional[str]]:
        """Combine scan urgency with symptom red flags to decide escalation."""
        baseline_urgency = self._compute_baseline_urgency(analysis)
        combined_text = " ".join(text_inputs).lower()
        matched_keywords = _find_red_flags(combined_text)

        if matched_keywords:
            return (
                "urgent",
                True,
                f"Red-flag symptom reported ({', '.join(matched_keywords[:3])}) — escalate to a dentist promptly.",
            )
        if checked_items:
            return (
                "urgent" if baseline_urgency == "urgent" or len(checked_items) >= 2 else "prompt",
                True,
                f"{len(checked_items)} screening red-flag check(s) marked positive — dentist review recommended.",
            )
        if baseline_urgency == "urgent":
            return (
                "urgent",
                True,
                "High-priority X-ray finding (deep caries or periapical radiolucency) requires dentist evaluation.",
            )
        return baseline_urgency, False, None

    async def chat_with_copilot(
        self,
        analysis: AnalysisResponse,
        req: CopilotRequest,
    ) -> CopilotResponse:
        """Answer worker or patient questions grounded in the scan and symptom state."""
        context = self._build_grounding_context(analysis)
        urgency, should_escalate, esc_reason = self._detect_symptom_escalation(
            analysis,
            [req.message, req.patient_notes or ""],
            req.checked_items,
        )

        system_prompt = (
            "You are the DentalAI Screening Copilot assisting a frontline health worker or patient.\n"
            f"Target audience: {req.audience}. Target language: {req.language}.\n"
            "STRICT RULES:\n"
            "1. Stay strictly grounded in the scan JSON below. Do not invent findings on teeth not listed.\n"
            "2. Never prescribe antibiotics, painkillers, or exact dosages. Suggest only safe triage, "
            "chairside questions, and dentist referral timing.\n"
            "3. Be concise, practical, and clear (3–5 sentences or short bullets).\n"
            "4. Return ONLY valid JSON with keys: reply (string), suggested_follow_ups (array of 2-3 short questions)."
        )
        history_block = [m.model_dump() for m in req.history[-6:]]
        user_prompt = json.dumps(
            {
                "scan_findings": context,
                "checked_red_flags": req.checked_items,
                "patient_notes": req.patient_notes,
                "computed_escalation": {
                    "urgency": urgency,
                    "should_escalate": should_escalate,
                    "reason": esc_reason,
                },
                "recent_history": history_block,
                "user_question": req.message,
            },
            ensure_ascii=False,
        )

        raw_text, provider = await self._invoke_llm(system_prompt, user_prompt, expect_json=True)
        if raw_text:
            parsed = _extract_json_block(raw_text)
            if parsed and parsed.get("reply"):
                follow_ups = parsed.get("suggested_follow_ups") or []
                return CopilotResponse(
                    reply=str(parsed["reply"]),
                    recommended_urgency=urgency,
                    should_escalate=should_escalate,
                    escalation_reason=esc_reason,
                    suggested_follow_ups=[str(q) for q in follow_ups[:3] if q],
                    provider=provider,
                )

        # Deterministic grounded fallback reply
        reply = self._deterministic_copilot_reply(analysis, req, urgency, should_escalate, esc_reason)
        follow_ups = self._default_follow_ups(analysis)
        return CopilotResponse(
            reply=reply,
            recommended_urgency=urgency,
            should_escalate=should_escalate,
            escalation_reason=esc_reason,
            suggested_follow_ups=follow_ups,
            provider="clinical_rules_fallback",
        )

    def _deterministic_copilot_reply(
        self,
        analysis: AnalysisResponse,
        req: CopilotRequest,
        urgency: UrgencyLevel,
        should_escalate: bool,
        esc_reason: Optional[str],
    ) -> str:
        affected = self._build_affected_teeth_plain(analysis)
        q_lower = req.message.lower()

        parts: List[str] = []
        if should_escalate and esc_reason:
            parts.append(f"⚠️ **Escalation Alert:** {esc_reason}")

        # Check if user asked about a specific tooth number
        mentioned_teeth = [a for a in affected if a.tooth_number in q_lower]
        if mentioned_teeth:
            for item in mentioned_teeth:
                parts.append(
                    f"**Tooth #{item.tooth_number} ({item.plain_location}):** AI detected *{item.condition_plain}* "
                    f"(confidence {int(item.confidence * 100)}%)."
                )
        elif affected:
            summary_list = "; ".join(
                f"#{a.tooth_number} ({a.condition_plain})" for a in affected[:3]
            )
            parts.append(f"**Scan Findings:** Flagged {summary_list}.")
        else:
            parts.append(
                f"**Scan Findings:** No cavities, root lesions, or impactions were detected across "
                f"{analysis.enumeration.detections_count} localized teeth."
            )

        if "wait" in q_lower or "urgent" in q_lower or "when" in q_lower:
            parts.append(f"**Recommended Timing:** {URGENCY_LABELS[urgency]}.")
        elif "cold" in q_lower or "hot" in q_lower or "pain" in q_lower or "ache" in q_lower:
            parts.append(
                "**Chairside Guidance:** Ask whether the pain lingers >10 seconds after cold/hot contact or wakes the patient at night. "
                "Lingering or spontaneous pain points toward nerve involvement requiring prompt dentist care."
            )
        else:
            if req.audience == "patient":
                parts.append(
                    "In simple terms, this X-ray screening highlights areas a dentist should check in person "
                    "to confirm the exact treatment needed."
                )
            else:
                parts.append(
                    "**Next Step for Worker:** Complete the symptom checklist, avoid prescribing medication, "
                    "and generate a Dentist Handoff Note if any red flag is present."
                )

        if req.language.lower() != "english":
            parts.append(f"*(Tip: Configure an LLM key in `backend/.env` for fluent {req.language} responses.)*")

        return "\n\n".join(parts)

    def _default_follow_ups(self, analysis: AnalysisResponse) -> List[str]:
        if analysis.combined_findings:
            first = analysis.combined_findings[0]
            return [
                f"Explain tooth #{first.tooth_number} to the patient simply",
                "Patient has lingering pain on cold drinks — can this wait?",
                "What red flags mean I must escalate today?",
            ]
        return [
            "Explain these scan results to the patient simply",
            "Patient still has tooth pain despite a clear scan — what next?",
            "What preventive advice should I share?",
        ]

    async def chat_with_assistant(
        self,
        req: AssistantRequest,
        analysis: Optional[AnalysisResponse] = None,
        review: Optional[DentistReviewResponse] = None,
    ) -> AssistantResponse:
        """Global AI assistant for health workers & staff, auto-grounded when a scan is open."""
        history_block = [m.model_dump() for m in req.history[-8:]]
        if analysis is not None:
            context = self._build_grounding_context(analysis)
            urgency, should_escalate, esc_reason = self._detect_symptom_escalation(
                analysis, [req.message], []
            )
            review_summary = None
            if review is not None:
                review_summary = {
                    "reviewer_name": review.reviewer_name,
                    "agreed_urgency": review.agreed_urgency,
                    "confirmed_count": review.confirmed_count,
                    "rejected_count": review.rejected_count,
                    "unsure_count": review.unsure_count,
                    "missed_findings": review.missed_findings,
                    "notes": review.notes,
                }

            system_prompt = (
                "You are the Doctor Dental AI Assistant for health workers and clinical staff.\n"
                f"Target language: {req.language}.\n"
                "The user currently has a panoramic dental X-ray open. Answer their question accurately.\n"
                "STRICT RULES:\n"
                "1. Stay strictly grounded in scan_findings and dentist_review below. Never invent findings on teeth not listed.\n"
                "2. Never prescribe antibiotics, painkillers, or exact dosages. Suggest only safe triage, chairside checks, and dentist referral timing.\n"
                "3. Be concise, practical, and clear (3–5 sentences or short bullets).\n"
                "4. Return ONLY valid JSON with keys: reply (string), suggested_follow_ups (array of 2-3 short questions)."
            )
            user_prompt = json.dumps(
                {
                    "current_page": req.current_path,
                    "scan_findings": context,
                    "dentist_review": review_summary,
                    "computed_escalation": {
                        "urgency": urgency,
                        "should_escalate": should_escalate,
                        "reason": esc_reason,
                    },
                    "recent_history": history_block,
                    "user_question": req.message,
                },
                ensure_ascii=False,
            )
            raw_text, provider = await self._invoke_llm(system_prompt, user_prompt, expect_json=True)
            if raw_text:
                parsed = _extract_json_block(raw_text)
                if parsed and parsed.get("reply"):
                    follow_ups = parsed.get("suggested_follow_ups") or []
                    return AssistantResponse(
                        reply=str(parsed["reply"]),
                        suggested_follow_ups=[str(q) for q in follow_ups[:3] if q],
                        provider=provider,
                        has_scan_context=True,
                        analysis_id=analysis.analysis_id,
                        recommended_urgency=urgency,
                        should_escalate=should_escalate,
                        escalation_reason=esc_reason,
                    )

            copilot_req = CopilotRequest(
                message=req.message,
                language=req.language,
                audience="health_worker",
                history=req.history,
            )
            reply = self._deterministic_copilot_reply(
                analysis, copilot_req, urgency, should_escalate, esc_reason
            )
            return AssistantResponse(
                reply=reply,
                suggested_follow_ups=self._default_follow_ups(analysis),
                provider="clinical_rules_fallback",
                has_scan_context=True,
                analysis_id=analysis.analysis_id,
                recommended_urgency=urgency,
                should_escalate=should_escalate,
                escalation_reason=esc_reason,
            )

        # General mode (no open scan)
        matched_flags = _find_red_flags(req.message.lower())
        should_escalate = bool(matched_flags)
        esc_reason = (
            f"Red-flag symptom mentioned ({', '.join(matched_flags[:3])}) — escalate to a dentist promptly."
            if matched_flags
            else None
        )
        recommended_urgency: Optional[UrgencyLevel] = "urgent" if should_escalate else None

        system_prompt = (
            "You are the Doctor Dental AI Assistant helping community health workers and clinical staff.\n"
            f"Target language: {req.language}.\n"
            "PLATFORM CONTEXT:\n"
            "- Doctor Dental screens panoramic dental X-rays with two YOLO11m models: 32 adult FDI teeth (11–48) "
            "and 4 pathology classes (Caries, Deep_Caries, Periapical_Lesion, Impacted), plus arch alignment screening.\n"
            "- Urgency tiers: Urgent (24–48 hrs) for Deep_Caries, Periapical_Lesion, or red-flag symptoms "
            "(facial/gum swelling, fever, pus, difficulty swallowing, trismus, severe night pain); "
            "Prompt (1–2 weeks) for Caries, Impacted teeth, or alignment flags; Routine for clear scans.\n"
            "- Workflow pages: Analyze Scan (/analyze), Results & Worker Triage (/results/:id), "
            "Today's Queue (/queue), Dentist Review (/review/:id), Printable Referral Slip (/slip/:id), and PDF Clinical Report.\n"
            "STRICT RULES:\n"
            "1. Never prescribe antibiotics, painkillers, or exact dosages.\n"
            "2. Remind users when relevant that AI screening supports but does not replace a licensed dentist's exam.\n"
            "3. Be concise, practical, and well-structured (3–5 sentences or short bullets).\n"
            "4. Return ONLY valid JSON with keys: reply (string), suggested_follow_ups (array of 2-3 short questions)."
        )
        user_prompt = json.dumps(
            {
                "current_page": req.current_path,
                "red_flags_detected_in_message": matched_flags,
                "recent_history": history_block,
                "user_question": req.message,
            },
            ensure_ascii=False,
        )
        raw_text, provider = await self._invoke_llm(system_prompt, user_prompt, expect_json=True)
        if raw_text:
            parsed = _extract_json_block(raw_text)
            if parsed and parsed.get("reply"):
                follow_ups = parsed.get("suggested_follow_ups") or []
                return AssistantResponse(
                    reply=str(parsed["reply"]),
                    suggested_follow_ups=[str(q) for q in follow_ups[:3] if q],
                    provider=provider,
                    has_scan_context=False,
                    analysis_id=None,
                    recommended_urgency=recommended_urgency,
                    should_escalate=should_escalate,
                    escalation_reason=esc_reason,
                )

        reply = self._deterministic_assistant_reply(req.message, matched_flags, esc_reason)
        return AssistantResponse(
            reply=reply,
            suggested_follow_ups=self._default_assistant_follow_ups(),
            provider="clinical_rules_fallback",
            has_scan_context=False,
            analysis_id=None,
            recommended_urgency=recommended_urgency,
            should_escalate=should_escalate,
            escalation_reason=esc_reason,
        )

    def _deterministic_assistant_reply(
        self,
        message: str,
        matched_flags: List[str],
        esc_reason: Optional[str],
    ) -> str:
        q = message.lower()
        parts: List[str] = []
        if esc_reason:
            parts.append(f"⚠️ **Escalation Alert:** {esc_reason}")

        if "fdi" in q or "tooth number" in q or "quadrant" in q:
            parts.append(
                "**FDI Tooth Numbering:** Each tooth has a two-digit code: the first digit is the quadrant "
                "(1 = Upper Right, 2 = Upper Left, 3 = Lower Left, 4 = Lower Right) and the second digit runs "
                "1 (central incisor) to 8 (third molar / wisdom tooth)."
            )
        elif "urgent" in q or "triage" in q or "priority" in q or "red flag" in q or "escalat" in q:
            parts.append(
                "**Triage & Escalation Rules:**\n"
                "- **Urgent (24–48 hrs):** Deep Caries near the nerve, Periapical Lesion, or red-flag symptoms "
                "(facial/gum swelling, fever, pus, difficulty swallowing, jaw lock, or severe night pain).\n"
                "- **Prompt (1–2 weeks):** Moderate Caries, Impacted teeth, or arch alignment flags.\n"
                "- **Routine:** Clear scan with no flagged lesions or red-flag symptoms."
            )
        elif "upload" in q or "how" in q or "workflow" in q or "queue" in q or "review" in q or "slip" in q:
            parts.append(
                "**Doctor Dental Workflow:**\n"
                "1. Open **Analyze Scan** (`/analyze`) to upload a panoramic X-ray (JPG/PNG).\n"
                "2. Review AI findings, complete the **Worker Triage Checklist**, and print a **Referral Slip** or **PDF Report**.\n"
                "3. Track daily cases in **Today's Queue** (`/queue`) and send the scan link to a dentist for confirmation in **Dentist Review**."
            )
        else:
            parts.append(
                "**Doctor Dental AI Assistant:** I can help with triage priority rules, FDI tooth numbering, "
                "chairside red-flag screening, and navigating the screening workflow. Open any scan's Results or "
                "Dentist Review page and ask me to automatically inspect that patient's X-ray findings."
            )
        return "\n\n".join(parts)

    def _default_assistant_follow_ups(self) -> List[str]:
        return [
            "What red-flag symptoms require same-day escalation?",
            "How does FDI tooth numbering work?",
            "Walk me through screening a patient in Doctor Dental",
        ]

    async def create_dentist_handoff(
        self,
        analysis: AnalysisResponse,
        req: EscalationHandoffRequest,
    ) -> EscalationHandoffResponse:
        """Build an SBAR-formatted Dentist Referral Handoff Note."""
        handoff_id = f"handoff_{uuid.uuid4().hex[:10]}"
        created_at = datetime.now(timezone.utc).isoformat()
        urgency, _, esc_reason = self._detect_symptom_escalation(
            analysis,
            [req.patient_symptoms],
            req.checked_red_flags,
        )
        urgency_label = URGENCY_LABELS[urgency]
        context = self._build_grounding_context(analysis)

        # Fallback deterministic SBAR
        findings_text = (
            ", ".join(
                f"FDI #{f.tooth_number} ({', '.join(f.findings)}; sev: {f.highest_severity})"
                for f in analysis.combined_findings
            )
            or "No tooth-associated lesions flagged"
        )
        symptoms_text = req.patient_symptoms.strip() or "None documented at intake"
        review_url = (req.review_url or "").strip()
        if not re.match(r"^https?://[^\s]+$", review_url):
            review_url = ""
        flags_text = ", ".join(req.checked_red_flags) if req.checked_red_flags else "None checked"

        sbar_summary = (
            f"SITUATION: Screened at {req.clinic_location} by {req.worker_name}. Priority: {urgency_label}.\n"
            f"BACKGROUND: Panoramic X-ray ({analysis.analysis_id}) localized {analysis.enumeration.detections_count} teeth. "
            f"AI Findings: {findings_text}.\n"
            f"ASSESSMENT: Reported symptoms: {symptoms_text}. Positive red-flag checks: {flags_text}."
            + (f" Trigger: {esc_reason}" if esc_reason else "")
            + "\nRECOMMENDATION: Licensed dentist clinical exam, vitality/percussion testing, and targeted periapical imaging as indicated."
        )
        provider = "clinical_rules_fallback"

        system_prompt = (
            "Write a concise, professional SBAR dental referral handoff note (Situation, Background, Assessment, Recommendation) "
            "from a community health worker to a licensed dentist. Stay 100% faithful to the provided scan findings and worker notes. "
            f"Write in {req.language}. Output plain text only (no markdown code fences)."
        )
        user_prompt = json.dumps(
            {
                "worker_name": req.worker_name,
                "clinic_location": req.clinic_location,
                "urgency_label": urgency_label,
                "patient_symptoms": symptoms_text,
                "checked_red_flags": req.checked_red_flags,
                "scan_findings": context,
            },
            ensure_ascii=False,
        )
        llm_text, llm_provider = await self._invoke_llm(system_prompt, user_prompt, expect_json=False)
        if llm_text:
            sbar_summary = llm_text.strip()
            provider = llm_provider

        handoff_note_text = (
            f"DENTALAI — CLINICAL TRIAGE HANDOFF NOTE\n"
            f"Handoff ID: {handoff_id} | Scan ID: {analysis.analysis_id}\n"
            f"Timestamp: {created_at}\n"
            f"Screener: {req.worker_name} ({req.clinic_location})\n"
            f"Triage Level: {urgency_label}\n"
            f"{'-' * 56}\n"
            f"{sbar_summary}\n"
            f"{'-' * 56}\n"
            + (f"Dentist review (confirm/correct AI findings): {review_url}\n" if review_url else "")
            + "Note: AI screening support only — requires clinical examination by a licensed dentist."
        )

        return EscalationHandoffResponse(
            handoff_id=handoff_id,
            analysis_id=analysis.analysis_id,
            created_at=created_at,
            urgency_level=urgency,
            urgency_label=urgency_label,
            sbar_summary=sbar_summary,
            handoff_note_text=handoff_note_text,
            report_pdf_url=f"/api/analysis/{analysis.analysis_id}/report",
            provider=provider,
            worker_name=req.worker_name,
            clinic_location=req.clinic_location,
        )


copilot_service = CopilotService()
