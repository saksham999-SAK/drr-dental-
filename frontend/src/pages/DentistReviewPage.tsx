import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  HelpCircle,
  ListOrdered,
  Stethoscope,
  X,
} from 'lucide-react';
import { apiClient, ApiError } from '../api/client';
import type {
  AnalysisResponse,
  DentistReviewResponse,
  ReviewVerdict,
  UrgencyLevel,
} from '../types/api';
import { ImageViewer } from '../components/analysis/ImageViewer';
import { LoadingState } from '../components/common/LoadingState';
import { ErrorState } from '../components/common/ErrorState';
import {
  conditionInfo,
  formatDateTime,
  plainToothName,
  ruleBasedUrgency,
  URGENCY_META,
} from '../lib/screening';

const VERDICTS: { key: ReviewVerdict; label: string; Icon: React.FC<{ className?: string }>; on: string }[] = [
  { key: 'confirmed', label: 'Correct', Icon: Check, on: 'bg-emerald-600 text-white border-emerald-700' },
  { key: 'rejected', label: 'Wrong', Icon: X, on: 'bg-red-600 text-white border-red-700' },
  { key: 'unsure', label: 'Unsure', Icon: HelpCircle, on: 'bg-slate-600 text-white border-slate-700' },
];

const LEVELS: UrgencyLevel[] = ['urgent', 'prompt', 'routine'];

export const DentistReviewPage: React.FC = () => {
  const { analysisId } = useParams<{ analysisId: string }>();
  const [analysis, setAnalysis] = useState<AnalysisResponse | null>(null);
  const [existing, setExisting] = useState<DentistReviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [reviewerName, setReviewerName] = useState('');
  const [verdicts, setVerdicts] = useState<Record<string, ReviewVerdict>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [agreedUrgency, setAgreedUrgency] = useState<UrgencyLevel | null>(null);
  const [missed, setMissed] = useState('');
  const [generalNotes, setGeneralNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  const [selectedToothFdi, setSelectedToothFdi] = useState<string | null>(null);
  const [selectedDiseaseId, setSelectedDiseaseId] = useState<string | null>(null);

  useEffect(() => {
    if (!analysisId) return;
    setLoading(true);
    Promise.all([apiClient.getAnalysis(analysisId), apiClient.getReview(analysisId)])
      .then(([a, r]) => {
        setAnalysis(a);
        setExisting(r);
        if (r) {
          setReviewerName(r.reviewer_name);
          setVerdicts(Object.fromEntries(r.finding_reviews.map((f) => [f.finding_id, f.verdict])));
          setNotes(Object.fromEntries(r.finding_reviews.map((f) => [f.finding_id, f.note])));
          setAgreedUrgency(r.agreed_urgency);
          setMissed(r.missed_findings);
          setGeneralNotes(r.notes);
        }
        setLoading(false);
      })
      .catch((err: unknown) => {
        setLoadError(err instanceof ApiError ? err.message : 'Could not load this scan.');
        setLoading(false);
      });
  }, [analysisId]);

  const findings = useMemo(
    () => (analysis ? [...analysis.disease_analysis.diseases].sort((a, b) => b.confidence - a.confidence) : []),
    [analysis]
  );

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16">
        <LoadingState message="Loading scan for dentist review…" />
      </div>
    );
  }
  if (loadError || !analysis) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16">
        <ErrorState title="Scan Not Found" message={loadError || 'Scan not found.'} backTo="/queue" />
      </div>
    );
  }

  const aiUrgency = ruleBasedUrgency(
    findings.map((d) => d.disease_name),
    analysis.alignment_screening?.flagged_count || 0
  );
  const toothNames = Object.fromEntries(analysis.enumeration.teeth.map((t) => [t.fdi_number, t.anatomical_name]));
  const markedCount = findings.filter((d) => verdicts[d.id]).length;

  const baseUrl = apiClient.getBaseUrl();
  const fmt = (url?: string | null) => (!url ? '' : url.startsWith('http') ? url : `${baseUrl}${url}`);
  const imageUrls = {
    original: fmt(analysis.image_urls.original),
    annotated: fmt(analysis.image_urls.annotated),
    teeth_only: fmt(analysis.image_urls.teeth_only),
    diseases_only: fmt(analysis.image_urls.diseases_only),
  };

  const markAll = (verdict: ReviewVerdict) =>
    setVerdicts(Object.fromEntries(findings.map((d) => [d.id, verdict])));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agreedUrgency) {
      setSaveError('Choose the urgency you agree with before saving.');
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await apiClient.saveReview(analysis.analysis_id, {
        reviewer_name: reviewerName.trim() || 'Reviewing Dentist',
        finding_reviews: findings
          .filter((d) => verdicts[d.id])
          .map((d) => ({ finding_id: d.id, verdict: verdicts[d.id], note: (notes[d.id] || '').trim() })),
        agreed_urgency: agreedUrgency,
        missed_findings: missed,
        notes: generalNotes,
      });
      setExisting(saved);
      setJustSaved(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: unknown) {
      setSaveError(err instanceof ApiError ? err.message : 'Could not save the review.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-[1300px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm px-6 py-5 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <Link to="/queue" className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 font-medium">
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to queue
          </Link>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2">
            <Stethoscope className="w-6 h-6 text-teal-600" />
            Dentist Review
          </h1>
          <p className="text-sm text-slate-500 max-w-2xl">
            Mark each AI finding as correct or wrong, then set the urgency you would give. Your answers are saved
            with the scan and counted in the clinic&rsquo;s AI agreement score.
          </p>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
            <span className="font-mono">{analysis.analysis_id}</span>
            <span>Screened {formatDateTime(analysis.created_at)}</span>
            <Link to={`/results/${encodeURIComponent(analysis.analysis_id)}`} className="text-teal-700 font-semibold hover:underline">
              Open worker view
            </Link>
          </div>
        </div>
        <div className="space-y-2 text-right">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">AI urgency (rule-based)</div>
          <span className={`inline-block text-xs font-bold px-3 py-1 rounded-full ${URGENCY_META[aiUrgency].badge}`}>
            {URGENCY_META[aiUrgency].label.toUpperCase()}
          </span>
          <div className="text-[11px] text-slate-500">{URGENCY_META[aiUrgency].deadline}</div>
        </div>
      </div>

      {existing && (
        <div className={`rounded-2xl border p-4 flex flex-wrap items-center gap-3 text-sm ${justSaved ? 'bg-emerald-50 border-emerald-200' : 'bg-white border-slate-200'}`}>
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span className="font-semibold text-slate-900">
            {justSaved ? 'Review saved.' : 'Already reviewed.'} {existing.reviewer_name}, {formatDateTime(existing.reviewed_at)}:
          </span>
          <span className="text-slate-700">
            {existing.confirmed_count} correct, {existing.rejected_count} wrong, {existing.unsure_count} unsure ·
            urgency {existing.urgency_agreed ? 'agrees with the AI' : `changed to ${URGENCY_META[existing.agreed_urgency].label.toLowerCase()}`}
          </span>
          <Link to="/queue" className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline">
            <ListOrdered className="w-3.5 h-3.5" />
            Next patient in queue
          </Link>
        </div>
      )}

      <ImageViewer
        imageUrls={imageUrls}
        imageInfo={analysis.image_info}
        teeth={analysis.enumeration.teeth}
        diseases={analysis.disease_analysis.diseases}
        selectedToothFdi={selectedToothFdi}
        onSelectTooth={setSelectedToothFdi}
        selectedDiseaseId={selectedDiseaseId}
        onSelectDisease={setSelectedDiseaseId}
      />

      <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">AI findings ({findings.length})</h2>
            <p className="text-xs text-slate-500">Click a row to highlight it on the X-ray.</p>
          </div>
          {findings.length > 0 && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500">Mark all:</span>
              <button type="button" onClick={() => markAll('confirmed')} className="px-2.5 py-1 rounded-lg border border-slate-300 hover:bg-slate-50 font-semibold text-emerald-700">
                Correct
              </button>
              <button type="button" onClick={() => markAll('rejected')} className="px-2.5 py-1 rounded-lg border border-slate-300 hover:bg-slate-50 font-semibold text-red-700">
                Wrong
              </button>
            </div>
          )}
        </div>

        {findings.length === 0 ? (
          <p className="px-6 py-6 text-sm text-slate-500">
            The AI flagged no cavities, root-tip lesions or impacted teeth on this scan. Use the fields below if it missed something.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {findings.map((d) => {
              const info = conditionInfo(d.disease_name);
              const selected = selectedDiseaseId === d.id;
              return (
                <div
                  key={d.id}
                  onClick={() => {
                    setSelectedDiseaseId(selected ? null : d.id);
                    setSelectedToothFdi(d.associated_tooth || null);
                  }}
                  className={`px-6 py-3.5 grid grid-cols-1 md:grid-cols-12 gap-3 items-center cursor-pointer transition ${selected ? 'bg-teal-50' : 'hover:bg-slate-50'}`}
                >
                  <div className="md:col-span-4 space-y-0.5">
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <span className={`w-2 h-2 rounded-full ${URGENCY_META[info.urgency].dot}`} />
                      {d.disease_name.replace(/_/g, ' ')}
                    </div>
                    <div className="text-xs text-slate-500">
                      {plainToothName(d.associated_tooth, d.associated_tooth ? toothNames[d.associated_tooth] : undefined)}
                      {' · '}AI score {Math.round(d.confidence * 100)}%
                    </div>
                  </div>
                  <div className="md:col-span-4 flex gap-1.5" onClick={(e) => e.stopPropagation()}>
                    {VERDICTS.map(({ key, label, Icon, on }) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setVerdicts((v) => ({ ...v, [d.id]: key }))}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-semibold transition ${
                          verdicts[d.id] === key ? on : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="md:col-span-4" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="text"
                      value={notes[d.id] || ''}
                      onChange={(e) => setNotes((n) => ({ ...n, [d.id]: e.target.value }))}
                      placeholder="Optional note (e.g., actually #47, cervical burnout)"
                      maxLength={500}
                      className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="px-6 py-5 border-t border-slate-200 bg-slate-50/60 space-y-4">
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-700">Urgency you would give *</label>
            <div className="flex flex-wrap gap-2">
              {LEVELS.map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setAgreedUrgency(level)}
                  className={`px-4 py-2 rounded-xl border text-xs font-bold transition ${
                    agreedUrgency === level ? `${URGENCY_META[level].badge} border-transparent` : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {URGENCY_META[level].label} · {URGENCY_META[level].deadline.replace('See a dentist ', '')}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500">Not pre-filled, so the agreement score is not biased toward the AI.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Anything the AI missed?</label>
              <textarea
                rows={3}
                value={missed}
                onChange={(e) => setMissed(e.target.value)}
                maxLength={2000}
                placeholder="e.g., periapical lesion on #36 not flagged"
                className="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Notes / plan</label>
              <textarea
                rows={3}
                value={generalNotes}
                onChange={(e) => setGeneralNotes(e.target.value)}
                maxLength={2000}
                placeholder="e.g., Book for pulp vitality test this week"
                className="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="w-full sm:w-72">
              <label className="block text-xs font-bold text-slate-700 mb-1">Your name</label>
              <input
                type="text"
                value={reviewerName}
                onChange={(e) => setReviewerName(e.target.value)}
                maxLength={120}
                placeholder="Dr. …"
                className="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <div className="flex items-center gap-3">
              {saveError && <span className="text-xs text-red-600 font-medium">{saveError}</span>}
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-sm font-bold shadow"
              >
                <CheckCircle2 className="w-4 h-4" />
                {saving ? 'Saving…' : `Save review (${markedCount}/${findings.length} marked)`}
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
};
