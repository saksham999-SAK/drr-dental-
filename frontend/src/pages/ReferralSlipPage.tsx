import React, { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { ArrowLeft, Printer } from 'lucide-react';
import { apiClient, ApiError } from '../api/client';
import type { AnalysisResponse, UrgencyLevel, WorkerTriageSummary } from '../types/api';
import { formatDateTime, moreUrgent, URGENCY_META } from '../lib/screening';

const LEVELS: UrgencyLevel[] = ['urgent', 'prompt', 'routine'];

/** A one-page referral slip the patient carries to the dentist. Printed, not stored with any name. */
export const ReferralSlipPage: React.FC = () => {
  const { analysisId } = useParams<{ analysisId: string }>();
  const [searchParams] = useSearchParams();
  const language = searchParams.get('language') || 'English';
  const urgencyParam = searchParams.get('urgency') as UrgencyLevel | null;

  const [analysis, setAnalysis] = useState<AnalysisResponse | null>(null);
  const [triage, setTriage] = useState<WorkerTriageSummary | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const reviewUrl = `${window.location.origin}/review/${encodeURIComponent(analysisId || '')}`;

  useEffect(() => {
    if (!analysisId) return;
    Promise.all([apiClient.getAnalysis(analysisId), apiClient.getWorkerTriage(analysisId, language)])
      .then(([a, t]) => {
        setAnalysis(a);
        setTriage(t);
      })
      .catch((err: unknown) => setError(err instanceof ApiError ? err.message : 'Could not load this scan.'));
    QRCode.toDataURL(reviewUrl, { margin: 1, width: 220, errorCorrectionLevel: 'M' })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [analysisId, language, reviewUrl]);

  useEffect(() => {
    document.title = 'Dental Referral Slip — Doctor Dental';
  }, []);

  if (error) {
    return <div className="max-w-xl mx-auto p-10 text-sm text-red-700">{error}</div>;
  }
  if (!analysis || !triage) {
    return <div className="max-w-xl mx-auto p-10 text-sm text-slate-500 animate-pulse">Preparing referral slip…</div>;
  }

  // The slip can only raise urgency above the scan's rule-based level (e.g., after red-flag symptoms)
  const urgency: UrgencyLevel =
    urgencyParam && LEVELS.includes(urgencyParam) ? moreUrgent(triage.urgency_level, urgencyParam) : triage.urgency_level;
  const meta = URGENCY_META[urgency];
  const affected = triage.affected_teeth_plain.slice(0, 6);
  const tips = triage.prevention_advice || [];

  return (
    <div className="min-h-screen bg-slate-100 print:bg-white py-6 print:py-0">
      <style>{`@page { size: A4; margin: 12mm; }`}</style>

      {/* Toolbar (not printed) */}
      <div className="max-w-[720px] mx-auto mb-4 flex items-center justify-between print:hidden px-2">
        <Link
          to={`/results/${encodeURIComponent(analysis.analysis_id)}`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to results
        </Link>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow"
        >
          <Printer className="w-4 h-4" />
          Print slip
        </button>
      </div>

      <article className="max-w-[720px] mx-auto bg-white shadow-lg print:shadow-none border border-slate-200 print:border-0 p-8 print:p-0 space-y-5 text-slate-900">
        {/* Header */}
        <header className="flex items-start justify-between gap-4 border-b-2 border-slate-900 pb-3">
          <div>
            <h1 className="text-2xl font-black tracking-tight">Dental Referral Slip</h1>
            <p className="text-xs text-slate-600">Doctor Dental · AI-assisted X-ray screening by a health worker</p>
          </div>
          <div className="text-right text-xs text-slate-600 space-y-0.5">
            <div>{formatDateTime(analysis.created_at)}</div>
            <div className="font-mono">{analysis.analysis_id}</div>
          </div>
        </header>

        {/* Patient details: handwritten, never stored */}
        <section className="grid grid-cols-6 gap-x-4 gap-y-3 text-sm">
          <div className="col-span-4">Patient name: <span className="inline-block w-[70%] border-b border-slate-400">&nbsp;</span></div>
          <div className="col-span-2">Age: <span className="inline-block w-[60%] border-b border-slate-400">&nbsp;</span></div>
          <div className="col-span-4">Phone: <span className="inline-block w-[78%] border-b border-slate-400">&nbsp;</span></div>
          <div className="col-span-2 text-[10px] text-slate-500 self-end">Filled in by hand. The app does not store names.</div>
        </section>

        {/* Urgency */}
        <section className={`rounded-xl border-2 p-4 flex items-center justify-between gap-4 ${meta.soft}`}>
          <div>
            <div className={`text-xs font-bold uppercase tracking-wider ${meta.text}`}>Priority</div>
            <div className="text-2xl font-black">{meta.label.toUpperCase()}</div>
            <div className="text-sm font-semibold">{meta.deadline}</div>
          </div>
          <div className="text-right text-xs text-slate-600 max-w-[45%]">
            {urgency !== triage.urgency_level
              ? 'Raised by the health worker because of the symptoms the patient reported.'
              : 'Set by fixed clinical rules from the X-ray findings.'}
          </div>
        </section>

        {/* Findings */}
        <section className="space-y-1.5">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-700">What the screening found</h2>
          {affected.length > 0 ? (
            <ul className="text-sm space-y-1">
              {affected.map((a) => (
                <li key={a.tooth_number} className="flex items-start gap-2">
                  <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${URGENCY_META[a.urgency].dot}`} />
                  <span>
                    <b>{a.plain_location}</b>: {a.condition_plain}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm">{triage.headline}</p>
          )}
          {triage.affected_teeth_plain.length > affected.length && (
            <p className="text-xs text-slate-500">
              +{triage.affected_teeth_plain.length - affected.length} more area(s) on the full report.
            </p>
          )}
        </section>

        {/* For the patient (in their language) */}
        <section className="space-y-1.5">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-700">
            For the patient{language !== 'English' ? ` (${language})` : ''}
          </h2>
          <p className="text-sm leading-relaxed" dir="auto">{triage.patient_explanation}</p>
        </section>

        <div className="grid grid-cols-2 gap-5">
          <section className="space-y-1.5">
            <h2 className="text-sm font-bold uppercase tracking-wider text-red-700">Go to a dentist today if</h2>
            <ul className="text-xs space-y-1 list-disc pl-4" dir="auto">
              {triage.escalation_criteria.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          </section>
          {tips.length > 0 && (
            <section className="space-y-1.5">
              <h2 className="text-sm font-bold uppercase tracking-wider text-emerald-700">Home care until your visit</h2>
              <ul className="text-xs space-y-1 list-disc pl-4" dir="auto">
                {tips.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* Dentist QR + signature */}
        <section className="border-t-2 border-dashed border-slate-300 pt-4 flex items-center gap-5">
          {qrDataUrl && (
            <img src={qrDataUrl} alt="QR code linking to the dentist review page" className="w-32 h-32 shrink-0" />
          )}
          <div className="space-y-2 text-sm flex-1">
            <p className="font-bold">For the dentist</p>
            <p className="text-xs text-slate-700">
              Scan the code to open the X-ray with the AI&rsquo;s markings and confirm or correct each finding.
            </p>
            <p className="text-[10px] text-slate-500 break-all font-mono">{reviewUrl}</p>
            <div className="pt-3 text-xs">
              Screened by: <span className="inline-block w-48 border-b border-slate-400">&nbsp;</span>
            </div>
          </div>
        </section>

        <footer className="text-[10px] text-slate-500 border-t border-slate-200 pt-2">
          AI screening aid, not a diagnosis. Findings must be confirmed by a licensed dentist through clinical examination.
        </footer>
      </article>
    </div>
  );
};
