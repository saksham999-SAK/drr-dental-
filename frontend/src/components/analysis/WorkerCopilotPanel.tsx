import React, { useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileDown,
  Globe,
  Leaf,
  Mic,
  Printer,
  Send,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  UserCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { apiClient, ApiError } from '../../api/client';
import {
  AnalysisResponse,
  CopilotChatMessage,
  CopilotResponse,
  EscalationHandoffResponse,
  LLMStatusResponse,
  UrgencyLevel,
  WorkerTriageSummary,
} from '../../types/api';
import { WhyFlaggedCard } from './WhyFlaggedCard';

interface WorkerCopilotPanelProps {
  analysis: AnalysisResponse;
  selectedToothFdi: string | null;
  onSelectTooth: (fdi: string | null) => void;
  reportUrl: string;
}

const SUPPORTED_LANGUAGES = [
  'English',
  'Bengali',
  'Hindi',
  'Spanish',
  'Arabic',
  'French',
];

const SPEECH_LANG_CODES: Record<string, string> = {
  English: 'en-US',
  Bengali: 'bn-IN',
  Hindi: 'hi-IN',
  Spanish: 'es-ES',
  Arabic: 'ar-SA',
  French: 'fr-FR',
};

const URGENCY_STYLES: Record<
  UrgencyLevel,
  { container: string; badge: string; iconBg: string; label: string }
> = {
  urgent: {
    container: 'bg-red-50/90 border-red-200 text-red-950',
    badge: 'bg-red-600 text-white',
    iconBg: 'bg-red-100 text-red-700',
    label: 'URGENT REFERRAL',
  },
  prompt: {
    container: 'bg-amber-50/90 border-amber-200 text-amber-950',
    badge: 'bg-amber-600 text-white',
    iconBg: 'bg-amber-100 text-amber-700',
    label: 'PROMPT VISIT',
  },
  routine: {
    container: 'bg-emerald-50/90 border-emerald-200 text-emerald-950',
    badge: 'bg-emerald-600 text-white',
    iconBg: 'bg-emerald-100 text-emerald-700',
    label: 'ROUTINE CARE',
  },
};

export const WorkerCopilotPanel: React.FC<WorkerCopilotPanelProps> = ({
  analysis,
  selectedToothFdi,
  onSelectTooth,
  reportUrl,
}) => {
  const [audience, setAudience] = useState<'health_worker' | 'patient'>('health_worker');
  const [language, setLanguage] = useState<string>('English');
  const [llmStatus, setLlmStatus] = useState<LLMStatusResponse | null>(null);
  const [triage, setTriage] = useState<WorkerTriageSummary | null>(null);
  const [triageLoading, setTriageLoading] = useState<boolean>(true);
  const [triageError, setTriageError] = useState<string | null>(null);

  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [chatHistory, setChatHistory] = useState<CopilotChatMessage[]>([]);
  const [latestCopilotMeta, setLatestCopilotMeta] = useState<CopilotResponse | null>(null);
  const [inputMessage, setInputMessage] = useState<string>('');
  const [chatLoading, setChatLoading] = useState<boolean>(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const [isListening, setIsListening] = useState<boolean>(false);

  /* Handoff modal state */
  const [showHandoffModal, setShowHandoffModal] = useState<boolean>(false);
  const [workerName, setWorkerName] = useState<string>('Community Health Worker');
  const [clinicLocation, setClinicLocation] = useState<string>('Primary Screening Clinic');
  const [patientSymptoms, setPatientSymptoms] = useState<string>('');
  const [handoffLoading, setHandoffLoading] = useState<boolean>(false);
  const [handoffResult, setHandoffResult] = useState<EscalationHandoffResponse | null>(null);
  const [handoffError, setHandoffError] = useState<string | null>(null);
  const [copiedHandoff, setCopiedHandoff] = useState<boolean>(false);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const speechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const recognitionSupported =
    typeof window !== 'undefined' &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  useEffect(() => {
    apiClient
      .getLlmStatus()
      .then(setLlmStatus)
      .catch(() => setLlmStatus(null));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setTriageLoading(true);
    setTriageError(null);
    apiClient
      .getWorkerTriage(analysis.analysis_id, language)
      .then((res) => {
        if (!cancelled) {
          setTriage(res);
          setTriageLoading(false);
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setTriageError(err instanceof ApiError ? err.message : 'Unable to load AI triage briefing.');
          setTriageLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [analysis.analysis_id, language]);

  useEffect(() => {
    return () => {
      if (speechSupported) {
        window.speechSynthesis.cancel();
      }
    };
  }, [speechSupported]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory, chatLoading]);

  const toggleChecklistItem = (question: string) => {
    setCheckedIds((prev) =>
      prev.includes(question) ? prev.filter((item) => item !== question) : [...prev, question]
    );
  };

  const handleSpeak = (text: string) => {
    if (!speechSupported || !text) return;
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = SPEECH_LANG_CODES[language] || 'en-US';
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    setIsSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  const handleDictate = () => {
    if (!recognitionSupported || isListening) return;
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const recognition = new SpeechRec();
    recognition.lang = SPEECH_LANG_CODES[language] || 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onstart = () => setIsListening(true);
    recognition.onresult = (event: any) => {
      const transcript = event?.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setInputMessage((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);
    recognition.start();
  };

  const sendCopilotQuery = async (messageText: string) => {
    const trimmed = messageText.trim();
    if (!trimmed || chatLoading) return;

    const updatedHistory: CopilotChatMessage[] = [
      ...chatHistory,
      { role: 'user', content: trimmed },
    ];
    setChatHistory(updatedHistory);
    setInputMessage('');
    setChatLoading(true);
    setChatError(null);

    try {
      const response = await apiClient.askCopilot(analysis.analysis_id, {
        message: trimmed,
        language,
        audience,
        checked_items: checkedIds,
        patient_notes: patientSymptoms || undefined,
        history: chatHistory,
      });
      setLatestCopilotMeta(response);
      setChatHistory([...updatedHistory, { role: 'assistant', content: response.reply }]);
    } catch (err: any) {
      setChatError(err instanceof ApiError ? err.message : 'Copilot request failed.');
    } finally {
      setChatLoading(false);
    }
  };

  const handleGenerateHandoff = async (e: React.FormEvent) => {
    e.preventDefault();
    setHandoffLoading(true);
    setHandoffError(null);
    try {
      const result = await apiClient.createHandoff(analysis.analysis_id, {
        worker_name: workerName.trim() || 'Community Health Worker',
        clinic_location: clinicLocation.trim() || 'Primary Screening Clinic',
        patient_symptoms: patientSymptoms.trim(),
        checked_red_flags: checkedIds,
        language,
        review_url: reviewPageUrl,
      });
      setHandoffResult(result);
    } catch (err: any) {
      setHandoffError(err instanceof ApiError ? err.message : 'Failed to generate dentist handoff.');
    } finally {
      setHandoffLoading(false);
    }
  };

  const handleCopyHandoff = async () => {
    if (!handoffResult) return;
    try {
      await navigator.clipboard.writeText(handoffResult.handoff_note_text);
      setCopiedHandoff(true);
      setTimeout(() => setCopiedHandoff(false), 2000);
    } catch {
      // Clipboard may be blocked in non-HTTPS contexts
    }
  };

  const defaultQuickPrompts =
    latestCopilotMeta?.suggested_follow_ups?.length
      ? latestCopilotMeta.suggested_follow_ups
      : analysis.combined_findings.length > 0
      ? [
          `Explain tooth #${analysis.combined_findings[0].tooth_number} to the patient simply`,
          'Patient has lingering pain on cold drinks — can this wait?',
          'What red flags mean I must escalate today?',
        ]
      : [
          'Explain these scan results to the patient simply',
          'Patient still reports toothache — what should I ask?',
          'What preventive advice should I share?',
        ];

  const effectiveUrgency: UrgencyLevel =
    latestCopilotMeta?.recommended_urgency || triage?.urgency_level || 'routine';
  const urgencyStyle = URGENCY_STYLES[effectiveUrgency];
  const activeNarrative =
    audience === 'patient'
      ? triage?.patient_explanation || ''
      : triage?.plain_language_summary || '';
  const reviewPageUrl = `${window.location.origin}/review/${encodeURIComponent(analysis.analysis_id)}`;
  const slipUrl = `/slip/${encodeURIComponent(analysis.analysis_id)}?${new URLSearchParams({
    language,
    urgency: effectiveUrgency,
  }).toString()}`;
  const preventionTips = triage?.prevention_advice || [];
  const selectedIsFlagged =
    !!selectedToothFdi &&
    !!triage?.affected_teeth_plain.some((item) => item.tooth_number === selectedToothFdi);

  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      {/* ── Top Bar: Role Switcher, Language, LLM Status, Escalation CTA ── */}
      <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-slate-800 to-teal-900 text-white flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-500/20 border border-teal-400/30 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5 text-teal-300" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-bold tracking-tight">
                AI Screening Copilot
              </h2>
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                  llmStatus?.active
                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30'
                    : 'bg-amber-500/20 text-amber-200 border-amber-400/30'
                }`}
              >
                {llmStatus?.active
                  ? `LLM Active (${llmStatus.provider})`
                  : 'Clinical Rules Mode'}
              </span>
            </div>
            <p className="text-xs text-slate-300">
              Guided dental triage &amp; plain-language briefing for frontline screeners
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Audience Toggle */}
          <div className="inline-flex rounded-xl bg-slate-950/50 p-1 border border-white/10">
            <button
              type="button"
              onClick={() => setAudience('health_worker')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
                audience === 'health_worker'
                  ? 'bg-teal-500 text-white shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Stethoscope className="w-3.5 h-3.5" />
              Health Worker
            </button>
            <button
              type="button"
              onClick={() => setAudience('patient')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
                audience === 'patient'
                  ? 'bg-teal-500 text-white shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              Patient View
            </button>
          </div>

          {/* Language Selector */}
          <label className="inline-flex items-center gap-1.5 bg-slate-950/50 border border-white/15 rounded-xl px-2.5 py-1.5 text-xs text-slate-200">
            <Globe className="w-3.5 h-3.5 text-teal-300" />
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              aria-label="Copilot language"
              className="bg-transparent text-xs font-medium text-white focus:outline-none cursor-pointer"
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang} value={lang} className="text-slate-900">
                  {lang}
                </option>
              ))}
            </select>
          </label>

          {/* Printable referral slip */}
          <a
            href={slipUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-950/50 border border-white/15 hover:bg-slate-950/70 text-white text-xs font-semibold transition"
          >
            <Printer className="w-3.5 h-3.5 text-teal-300" />
            Referral Slip
          </a>

          {/* Escalate CTA */}
          <button
            type="button"
            onClick={() => {
              setHandoffResult(null);
              setHandoffError(null);
              setShowHandoffModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-slate-900 hover:bg-teal-50 text-xs font-bold shadow transition"
          >
            <ClipboardCheck className="w-3.5 h-3.5 text-teal-700" />
            Escalate to Dentist
          </button>
        </div>
      </div>

      {/* ── Body ─────────────────────────────────────────────────────────── */}
      <div className="p-6 space-y-6">
        {triageError && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{triageError}</span>
          </div>
        )}

        {/* 1. Urgency Traffic-Light Banner */}
        <div className={`rounded-2xl border p-4 sm:p-5 transition-colors ${urgencyStyle.container}`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2 flex-1 min-w-[240px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${urgencyStyle.badge}`}>
                  {urgencyStyle.label}
                </span>
                <span className="text-xs font-semibold opacity-80">
                  {triage?.urgency_label || 'Evaluating scan priority...'}
                </span>
                {checkedIds.length > 0 && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-600/15 text-red-800 border border-red-300">
                    {checkedIds.length} Red Flag(s) Marked
                  </span>
                )}
              </div>

              {triageLoading ? (
                <p className="text-sm font-medium opacity-75 animate-pulse">
                  Preparing plain-language {language} triage briefing…
                </p>
              ) : (
                <>
                  <h3 className="text-base font-bold leading-snug">
                    {triage?.headline}
                  </h3>
                  <p className="text-sm leading-relaxed opacity-90">
                    {activeNarrative}
                  </p>
                </>
              )}
            </div>

            {speechSupported && activeNarrative && !triageLoading && (
              <button
                type="button"
                onClick={() => handleSpeak(`${triage?.headline}. ${activeNarrative}`)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/80 hover:bg-white border border-black/10 text-xs font-semibold text-slate-800 shadow-xs transition shrink-0"
              >
                {isSpeaking ? (
                  <>
                    <VolumeX className="w-3.5 h-3.5 text-red-600" />
                    Stop Audio
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5 text-teal-700" />
                    Read Aloud
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* 2. Two-Column Interactive Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Affected Teeth Chips + Worker Red-Flag Checklist */}
          <div className="lg:col-span-6 space-y-5">
            {/* Plain-language affected teeth */}
            {triage && triage.affected_teeth_plain.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Flagged Teeth (Click to Highlight on X-Ray)
                  </h4>
                  {selectedToothFdi && (
                    <button
                      type="button"
                      onClick={() => onSelectTooth(null)}
                      className="text-[11px] font-semibold text-teal-700 hover:underline"
                    >
                      Clear highlight
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {triage.affected_teeth_plain.map((item) => {
                    const isSelected = selectedToothFdi === item.tooth_number;
                    return (
                      <button
                        key={item.tooth_number}
                        type="button"
                        onClick={() =>
                          onSelectTooth(isSelected ? null : item.tooth_number)
                        }
                        className={`text-left px-3 py-2 rounded-xl border text-xs transition ${
                          isSelected
                            ? 'bg-teal-600 text-white border-teal-700 shadow-sm'
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-bold">
                          <span
                            className={`w-2 h-2 rounded-full ${
                              item.urgency === 'urgent'
                                ? 'bg-red-500'
                                : item.urgency === 'prompt'
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                            }`}
                          />
                          {item.plain_location}
                        </div>
                        <div className={`text-[11px] mt-0.5 ${isSelected ? 'text-teal-100' : 'text-slate-600'}`}>
                          {item.condition_plain}
                        </div>
                      </button>
                    );
                  })}
                </div>
                {selectedIsFlagged && selectedToothFdi && (
                  <WhyFlaggedCard
                    analysis={analysis}
                    toothFdi={selectedToothFdi}
                    onClose={() => onSelectTooth(null)}
                  />
                )}
              </div>
            )}

            {/* Chairside Screening Checklist */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-teal-700" />
                  <h4 className="text-sm font-bold text-slate-900">
                    Worker Symptom Checklist
                  </h4>
                </div>
                <span className="text-[11px] text-slate-500">
                  Check any &ldquo;Yes&rdquo; answers
                </span>
              </div>

              <div className="space-y-2">
                {(triage?.worker_checklist || []).map((item) => {
                  const checked = checkedIds.includes(item.question);
                  return (
                    <label
                      key={item.id}
                      className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition ${
                        checked
                          ? 'bg-red-50 border-red-300'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleChecklistItem(item.question)}
                        className="mt-0.5 rounded border-slate-300 text-red-600 focus:ring-red-500"
                      />
                      <div className="text-xs space-y-0.5">
                        <div className="font-semibold text-slate-900">{item.question}</div>
                        <div className="text-slate-600">{item.why_it_matters}</div>
                        {checked && (
                          <div className="text-[11px] font-semibold text-red-700">
                            Red flag marked: {item.red_flag_answer}
                          </div>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>

              {triage && triage.escalation_criteria.length > 0 && (
                <div className="pt-2 border-t border-slate-200">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-red-700 mb-1.5">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    Immediate Dentist Escalation Rules
                  </div>
                  <ul className="space-y-1 text-xs text-slate-700 list-disc list-inside">
                    {triage.escalation_criteria.map((rule, idx) => (
                      <li key={idx}>{rule}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Home care & prevention advice for the patient */}
            {!triageLoading && preventionTips.length > 0 && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Leaf className="w-4 h-4 text-emerald-700" />
                    <h4 className="text-sm font-bold text-slate-900">Home Care &amp; Prevention</h4>
                  </div>
                  {speechSupported && (
                    <button
                      type="button"
                      onClick={() => handleSpeak(preventionTips.join('. '))}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 hover:underline"
                    >
                      {isSpeaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      {isSpeaking ? 'Stop' : 'Read aloud'}
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-emerald-900/80">
                  Share these with the patient{audience === 'patient' ? '' : ' before they leave'}, whatever the urgency.
                </p>
                <ul className="space-y-1.5 text-xs text-slate-800">
                  {preventionTips.map((tip, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{tip}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Right: Grounded Interactive AI Copilot Chat */}
          <div className="lg:col-span-6 flex flex-col rounded-xl border border-slate-200 bg-slate-50/50 overflow-hidden min-h-[380px]">
            <div className="px-4 py-3 bg-white border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bot className="w-4 h-4 text-teal-600" />
                <span className="text-sm font-bold text-slate-900">
                  Ask the Screening Copilot
                </span>
              </div>
              <span className="text-[11px] text-slate-500">
                Grounded in scan {analysis.analysis_id}
              </span>
            </div>

            {/* Messages */}
            <div className="flex-1 p-4 space-y-3 overflow-y-auto max-h-[340px]">
              {chatHistory.length === 0 ? (
                <div className="text-xs text-slate-600 bg-white border border-slate-200 rounded-xl p-3.5 space-y-2">
                  <p className="font-semibold text-slate-800">
                    Need help explaining this scan or deciding urgency?
                  </p>
                  <p>
                    Ask a question below or tap a quick prompt. Responses automatically factor in
                    your checked red-flag symptoms and the YOLO tooth findings.
                  </p>
                </div>
              ) : (
                chatHistory.map((msg, idx) => (
                  <div
                    key={idx}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line ${
                        msg.role === 'user'
                          ? 'bg-teal-600 text-white rounded-br-sm'
                          : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm shadow-xs'
                      }`}
                    >
                      {msg.content}
                    </div>
                  </div>
                ))
              )}

              {latestCopilotMeta?.should_escalate && latestCopilotMeta.escalation_reason && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 flex items-start gap-2">
                  <AlertOctagon className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Escalation Triggered: </span>
                    {latestCopilotMeta.escalation_reason}
                  </div>
                </div>
              )}

              {chatLoading && (
                <div className="text-xs text-slate-500 italic">Copilot is reviewing findings…</div>
              )}
              {chatError && (
                <div className="text-xs text-red-600 font-medium">{chatError}</div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Quick Prompt Chips */}
            <div className="px-4 py-2 border-t border-slate-200 bg-white/80 flex flex-wrap gap-1.5">
              {defaultQuickPrompts.map((promptText, idx) => (
                <button
                  key={idx}
                  type="button"
                  disabled={chatLoading}
                  onClick={() => sendCopilotQuery(promptText)}
                  className="text-[11px] px-2.5 py-1 rounded-full bg-slate-100 hover:bg-teal-50 hover:text-teal-800 border border-slate-200 text-slate-700 transition disabled:opacity-50"
                >
                  {promptText}
                </button>
              ))}
            </div>

            {/* Input Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendCopilotQuery(inputMessage);
              }}
              className="p-3 bg-white border-t border-slate-200 flex items-center gap-2"
            >
              <input
                type="text"
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                placeholder={`Ask in ${language} (e.g., "Patient has pain on cold water")…`}
                className="flex-1 text-xs px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              {recognitionSupported && (
                <button
                  type="button"
                  onClick={handleDictate}
                  title="Dictate symptoms"
                  className={`p-2 rounded-xl border transition ${
                    isListening
                      ? 'bg-red-50 border-red-300 text-red-600 animate-pulse'
                      : 'border-slate-300 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Mic className="w-4 h-4" />
                </button>
              )}
              <button
                type="submit"
                disabled={!inputMessage.trim() || chatLoading}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-bold transition"
              >
                <Send className="w-3.5 h-3.5" />
                Ask
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* ── Dentist Escalation Handoff Modal ─────────────────────────────── */}
      {showHandoffModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-5 h-5 text-teal-600" />
                <h3 className="text-base font-bold text-slate-900">
                  Dentist Escalation Handoff (SBAR Note)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowHandoffModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {!handoffResult ? (
                <form onSubmit={handleGenerateHandoff} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Screener / Worker Name
                      </label>
                      <input
                        type="text"
                        value={workerName}
                        onChange={(e) => setWorkerName(e.target.value)}
                        className="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Clinic / Camp Location
                      </label>
                      <input
                        type="text"
                        value={clinicLocation}
                        onChange={(e) => setClinicLocation(e.target.value)}
                        className="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Patient Symptoms &amp; Notes
                    </label>
                    <textarea
                      rows={3}
                      value={patientSymptoms}
                      onChange={(e) => setPatientSymptoms(e.target.value)}
                      placeholder="e.g., Pain on lower right jaw for 3 days, sensitive to cold water..."
                      className="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>

                  <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3">
                    <span className="font-semibold text-slate-800">Included Red Flags: </span>
                    {checkedIds.length > 0 ? checkedIds.join('; ') : 'None marked'}
                  </div>

                  {handoffError && (
                    <div className="text-xs text-red-600 font-medium">{handoffError}</div>
                  )}

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowHandoffModal(false)}
                      className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={handoffLoading}
                      className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow disabled:opacity-50"
                    >
                      {handoffLoading ? 'Generating Handoff…' : 'Generate Dentist Handoff'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Handoff Saved ({handoffResult.handoff_id})
                    </span>
                    <span className="text-xs font-semibold text-slate-600">
                      {handoffResult.urgency_label}
                    </span>
                  </div>

                  <pre className="text-xs font-mono bg-slate-900 text-slate-100 rounded-xl p-4 whitespace-pre-wrap leading-relaxed">
                    {handoffResult.handoff_note_text}
                  </pre>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <button
                      type="button"
                      onClick={handleCopyHandoff}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold"
                    >
                      {copiedHandoff ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Copied to Clipboard
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy SBAR Note
                        </>
                      )}
                    </button>

                    <a
                      href={reportUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold"
                    >
                      <FileDown className="w-3.5 h-3.5 text-teal-700" />
                      Download Clinical PDF
                    </a>
                    <a
                      href={slipUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold"
                    >
                      <Printer className="w-3.5 h-3.5 text-teal-700" />
                      Print Referral Slip
                    </a>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    The note includes a link the dentist can open to confirm or correct each AI finding.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
