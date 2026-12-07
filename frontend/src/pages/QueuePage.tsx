import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  Clock,
  ListOrdered,
  Printer,
  RefreshCw,
  Send,
  Stethoscope,
} from 'lucide-react';
import { apiClient, ApiError } from '../api/client';
import type { QueueItem, QueueResponse, UrgencyLevel } from '../types/api';
import { formatTime, URGENCY_META } from '../lib/screening';

type RangeKey = 'today' | 'week';

function sinceFor(range: RangeKey): string {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (range === 'week') start.setDate(start.getDate() - 6);
  return start.toISOString();
}

const LEVELS: UrgencyLevel[] = ['urgent', 'prompt', 'routine'];

const QueueRow: React.FC<{ item: QueueItem; position: number }> = ({ item, position }) => {
  const meta = URGENCY_META[item.urgency_level];
  const id = encodeURIComponent(item.analysis_id);
  return (
    <div className={`bg-white rounded-2xl border shadow-sm overflow-hidden flex ${item.review_status === 'reviewed' ? 'opacity-80' : ''}`}>
      <div className={`w-1.5 shrink-0 ${meta.dot}`} />
      <div className="flex-1 p-4 sm:p-5 flex flex-wrap items-center gap-4 justify-between">
        <div className="flex items-start gap-4 min-w-0 flex-1">
          <div className="text-2xl font-black text-slate-300 w-8 text-right shrink-0 leading-none pt-1">
            {position}
          </div>
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${meta.badge}`}>
                {meta.label.toUpperCase()}
              </span>
              <span className="text-xs font-semibold text-slate-600">{meta.deadline}</span>
              <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                <Clock className="w-3.5 h-3.5" />
                {formatTime(item.created_at)}
              </span>
            </div>
            <p className="text-sm font-semibold text-slate-900 truncate">
              {item.top_finding || 'No cavities, root infections or impacted teeth flagged'}
            </p>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-slate-500 font-mono">{item.analysis_id}</span>
              {item.flagged_teeth_count > 1 && (
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                  +{item.flagged_teeth_count - 1} more tooth area(s)
                </span>
              )}
              {item.escalated_by_symptoms && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200 font-semibold">
                  <AlertOctagon className="w-3 h-3" />
                  Raised by symptoms
                </span>
              )}
              {item.handoff_created && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 font-semibold">
                  <Send className="w-3 h-3" />
                  Referral sent{item.clinic_location ? ` · ${item.clinic_location}` : ''}
                </span>
              )}
              {item.review_status === 'reviewed' ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                  <CheckCircle2 className="w-3 h-3" />
                  Reviewed by {item.reviewer_name || 'dentist'}
                  {item.review_urgency ? ` · ${URGENCY_META[item.review_urgency].label.toLowerCase()}` : ''}
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full bg-slate-50 text-slate-500 border border-slate-200">
                  Awaiting dentist review
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Link
            to={`/review/${id}`}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700"
          >
            <Stethoscope className="w-3.5 h-3.5 text-teal-700" />
            Dentist review
          </Link>
          <a
            href={`/slip/${id}?urgency=${item.urgency_level}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700"
          >
            <Printer className="w-3.5 h-3.5 text-teal-700" />
            Slip
          </a>
          <Link
            to={`/results/${id}`}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold"
          >
            Open
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
};

export const QueuePage: React.FC = () => {
  const [range, setRange] = useState<RangeKey>('today');
  const [queue, setQueue] = useState<QueueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    apiClient
      .getQueue(sinceFor(range))
      .then((data) => {
        setQueue(data);
        setLoading(false);
      })
      .catch((err: unknown) => {
        setError(err instanceof ApiError ? err.message : 'Could not load the patient queue.');
        setLoading(false);
      });
  }, [range]);

  useEffect(() => {
    setLoading(true);
    load();
    const timer = window.setInterval(load, 30000);
    return () => window.clearInterval(timer);
  }, [load]);

  const stats = queue?.review_stats;
  const confirmedPct =
    stats && stats.findings_reviewed > 0
      ? Math.round((stats.findings_confirmed / stats.findings_reviewed) * 100)
      : null;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-teal-700">
            <ListOrdered className="w-4 h-4" />
            Clinic Queue
          </div>
          <h1 className="text-3xl font-black text-slate-900 tracking-tight">
            {range === 'today' ? "Today's Patients" : 'Patients, Last 7 Days'}
          </h1>
          <p className="text-sm text-slate-500 max-w-xl">
            Urgent patients first. Within each level, patients not yet reviewed by a dentist come first,
            then whoever has waited longest. Updates every 30 seconds.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
            {(['today', 'week'] as RangeKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setRange(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  range === key ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {key === 'today' ? 'Today' : 'Last 7 days'}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 hover:bg-white text-xs font-semibold text-slate-700"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Counts + dentist agreement */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {LEVELS.map((level) => (
          <div key={level} className={`rounded-2xl border p-4 ${URGENCY_META[level].soft}`}>
            <div className={`text-xs font-bold uppercase tracking-wider ${URGENCY_META[level].text}`}>
              {URGENCY_META[level].label}
            </div>
            <div className="text-3xl font-black text-slate-900">{queue?.counts?.[level] ?? 0}</div>
            <div className="text-[11px] text-slate-600">{URGENCY_META[level].deadline}</div>
          </div>
        ))}
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500">Dentist agreement</div>
          {stats && stats.reviewed_scans > 0 ? (
            <>
              <div className="text-3xl font-black text-slate-900">
                {confirmedPct !== null ? `${confirmedPct}%` : '—'}
              </div>
              <div className="text-[11px] text-slate-600">
                {stats.findings_confirmed} of {stats.findings_reviewed} AI findings confirmed · urgency agreed in{' '}
                {stats.urgency_agreed_count} of {stats.reviewed_scans} scans
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-500 pt-2">
              No dentist reviews yet. Agreement appears here once dentists confirm or correct findings.
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>
      )}

      {loading && !queue ? (
        <div className="text-sm text-slate-500 animate-pulse">Loading queue…</div>
      ) : queue && queue.items.length > 0 ? (
        <div className="space-y-3">
          {queue.items.map((item, idx) => (
            <QueueRow key={item.analysis_id} item={item} position={idx + 1} />
          ))}
        </div>
      ) : (
        !error && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-700">
              No patients screened {range === 'today' ? 'today' : 'in the last 7 days'} yet.
            </p>
            <Link
              to="/analyze"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold"
            >
              Screen an X-ray
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        )
      )}
    </div>
  );
};
