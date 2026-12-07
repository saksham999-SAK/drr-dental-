import React from 'react';
import { Link } from 'react-router-dom';
import {
  Lock,
  Cpu,
  CheckCircle2,
  ShieldCheck,
  Users,
  Eye,
  MessageSquareText,
  ArrowRight,
} from 'lucide-react';
import { Disclaimer } from '../components/common/Disclaimer';

export const AboutPage: React.FC = () => {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-10">

      {/* Header */}
      <div className="space-y-3">
        <span className="text-xs uppercase font-bold text-teal-700 tracking-wider">
          Hackathon Track C1 · The $15-an-hour expert
        </span>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight leading-tight">
          Turning a Frontline Health Worker into a Safe Dental X-ray Screener
        </h1>
        <p className="text-base text-slate-600 leading-relaxed">
          Reading a panoramic dental X-ray, naming the affected teeth and deciding how urgent a case is
          normally takes a dentist or oral radiologist. Doctor Dental packages that skill into an app, so a
          community health worker or clinic assistant can screen patients, explain the findings, and send
          the right cases to a dentist at the right time.
        </p>
      </div>

      {/* The problem */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
            <Users className="w-5 h-5" />
          </div>
          <h2 className="text-xl font-bold text-slate-900">The Problem</h2>
        </div>
        <p className="text-sm text-slate-600 leading-relaxed">
          Many clinics and community health programmes can take a panoramic X-ray (OPG) but have no dentist on
          site to read it. Scans wait, patients with a spreading root infection are not told it is urgent, and
          patients who only need a routine check-up take referral slots. The bottleneck is not the X-ray
          machine. It is the specialist who interprets the image.
        </p>
      </div>

      {/* How it closes the gap */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-3">
          <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-600">
            <Eye className="w-5 h-5" />
          </div>
          <h3 className="text-base font-bold text-slate-900">The AI Reads the X-ray</h3>
          <ul className="space-y-2 text-xs text-slate-600">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-px" />
              <span><b>Tooth numbering:</b> a YOLO11m model trained on DENTEX labels each tooth with its FDI number (11–48)</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-px" />
              <span><b>Four conditions:</b> a second YOLO11m model flags cavities, deep cavities, root-tip lesions and impacted teeth</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-px" />
              <span><b>Linked to teeth:</b> each finding is matched to the tooth it overlaps</span>
            </li>
          </ul>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-3">
          <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-600">
            <MessageSquareText className="w-5 h-5" />
          </div>
          <h3 className="text-base font-bold text-slate-900">The Copilot Explains It</h3>
          <ul className="space-y-2 text-xs text-slate-600">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-px" />
              <span><b>Urgency light:</b> urgent (24–48 hrs), prompt (1–2 weeks) or routine</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-px" />
              <span><b>Plain language, six languages:</b> English, Hindi, Bengali, Spanish, Arabic, French, with read-aloud</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-px" />
              <span><b>Red-flag checklist:</b> what to ask the patient, and which answers mean escalate now</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-px" />
              <span><b>Dentist handoff:</b> a structured SBAR referral note, copied or downloaded as PDF</span>
            </li>
          </ul>
        </div>
      </div>

      {/* Safety by design */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-600">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <h2 className="text-xl font-bold text-slate-900">Safe for a Non-Specialist, by Design</h2>
        </div>
        <ul className="space-y-2.5 text-sm text-slate-600 leading-relaxed">
          <li className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-1" />
            <span><b>Urgency is rule-based.</b> The urgent / prompt / routine level comes from fixed clinical rules applied to the detections, not from the language model.</span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-1" />
            <span><b>The LLM is grounded.</b> It only sees the detected findings and is instructed never to mention teeth that were not flagged, never to give a final diagnosis, and never to suggest medicines or doses.</span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-1" />
            <span><b>Symptoms can only raise urgency.</b> Red flags such as swelling, fever, pus or severe pain escalate the case to a dentist.</span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-1" />
            <span><b>Works without the LLM.</b> If no API key is configured or the LLM is unreachable, the app falls back to deterministic rule-based triage.</span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-1" />
            <span><b>Every path ends with a dentist.</b> The health worker screens and refers; the diagnosis and treatment stay with a licensed professional.</span>
          </li>
        </ul>
      </div>

      {/* Inputs + Privacy */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-3">
          <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-600">
            <Cpu className="w-5 h-5" />
          </div>
          <h3 className="text-base font-bold text-slate-900">Supported Input Formats</h3>
          <ul className="space-y-2 text-xs text-slate-600">
            <li className="flex items-center space-x-2">
              <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
              <span><b>Formats:</b> Standard JPG, JPEG, and PNG images</span>
            </li>
            <li className="flex items-center space-x-2">
              <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
              <span><b>Modality:</b> Panoramic radiographs (OPG)</span>
            </li>
            <li className="flex items-center space-x-2">
              <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
              <span><b>Resolution:</b> 128px to 4096px (auto-normalized to 640px for inference)</span>
            </li>
            <li className="flex items-center space-x-2">
              <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
              <span><b>Size limit:</b> Configurable up to 10 MB per scan</span>
            </li>
          </ul>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-3">
          <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-600">
            <Lock className="w-5 h-5" />
          </div>
          <h3 className="text-base font-bold text-slate-900">Privacy</h3>
          <ul className="space-y-2 text-xs text-slate-600">
            <li className="flex items-start space-x-2">
              <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-px" />
              <span><b>X-ray stays with our models:</b> the image is analysed by our own YOLO11m models and is never sent to the LLM</span>
            </li>
            <li className="flex items-start space-x-2">
              <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-px" />
              <span><b>Minimal LLM data:</b> only tooth numbers, condition types and confidence scores, plus what the worker types in chat</span>
            </li>
            <li className="flex items-start space-x-2">
              <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-px" />
              <span><b>No patient identity:</b> the app does not ask for or store patient names or records</span>
            </li>
            <li className="flex items-start space-x-2">
              <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-px" />
              <span><b>Path-traversal safe:</b> random UUID filenames for every scan</span>
            </li>
          </ul>
        </div>
      </div>

      {/* Clinical Limitations */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-4">
        <h2 className="text-xl font-bold text-slate-900">Intended Use & Clinical Limitations</h2>
        <div className="space-y-3 text-sm text-slate-600 leading-relaxed">
          <p>
            Doctor Dental is a screening and triage aid and a hackathon research prototype. It is <b>not</b> certified by the FDA, CE, or CDSCO as a medical diagnostic device.
          </p>
          <ul className="list-disc list-inside space-y-2 text-xs text-slate-600 pl-2">
            <li>
              <b>Probabilistic nature:</b> AI detections reflect learned patterns from training data and may produce false positives (e.g., cervical burnout mistaken for cervical caries) or false negatives (e.g., incipient enamel demineralization).
            </li>
            <li>
              <b>Language output:</b> plain-language and translated explanations are generated by an LLM and can be imperfect, especially outside English. The urgency level itself is always rule-based.
            </li>
            <li>
              <b>Chairside verification:</b> tactile probing, pulp vitality tests and periodontal charting cannot be replaced by radiograph analysis alone.
            </li>
            <li>
              <b>Treatment decisions:</b> software prompts are informational, not prescriptions for fillings, root canals, extractions or medication.
            </li>
          </ul>
        </div>
      </div>

      <div className="text-center">
        <Link
          to="/analyze"
          className="inline-flex items-center gap-2 bg-teal-600 hover:bg-teal-700 text-white font-bold text-sm px-6 py-3 rounded-xl shadow-md transition-all active:scale-[0.97]"
        >
          Try a Screening
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>

      <Disclaimer />
    </div>
  );
};
