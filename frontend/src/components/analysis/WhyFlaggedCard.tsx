import React from 'react';
import { HelpCircle, Search, X } from 'lucide-react';
import { apiClient } from '../../api/client';
import type { AnalysisResponse, BoundingBox } from '../../types/api';
import { certaintyBand, conditionInfo, plainToothName, URGENCY_META } from '../../lib/screening';

interface WhyFlaggedCardProps {
  analysis: AnalysisResponse;
  toothFdi: string;
  onClose: () => void;
}

const STROKE: Record<string, string> = {
  urgent: '#ef4444',
  prompt: '#f59e0b',
  routine: '#10b981',
};

/** Zoomed view of one flagged tooth with a plain-language "why" for each finding. */
export const WhyFlaggedCard: React.FC<WhyFlaggedCardProps> = ({ analysis, toothFdi, onClose }) => {
  const diseases = analysis.disease_analysis.diseases
    .filter((d) => d.associated_tooth === toothFdi)
    .sort((a, b) => b.confidence - a.confidence);
  if (diseases.length === 0) return null;

  const tooth = analysis.enumeration.teeth
    .filter((t) => t.fdi_number === toothFdi)
    .sort((a, b) => b.confidence - a.confidence)[0];

  const { width: imgW, height: imgH } = analysis.image_info;
  const boxes: BoundingBox[] = [...diseases.map((d) => d.box), ...(tooth ? [tooth.box] : [])];
  const x1 = Math.min(...boxes.map((b) => b.x1));
  const y1 = Math.min(...boxes.map((b) => b.y1));
  const x2 = Math.max(...boxes.map((b) => b.x2));
  const y2 = Math.max(...boxes.map((b) => b.y2));
  // Pad generously so the worker sees the neighbouring teeth for orientation
  const pad = Math.max(x2 - x1, y2 - y1) * 0.6;
  const minSize = imgW * 0.12;
  let vx = x1 - pad;
  let vy = y1 - pad;
  let vw = Math.max(x2 - x1 + 2 * pad, minSize);
  let vh = Math.max(y2 - y1 + 2 * pad, minSize * 0.6);
  vx = Math.max(0, Math.min(vx, imgW - vw));
  vy = Math.max(0, Math.min(vy, imgH - vh));
  vw = Math.min(vw, imgW);
  vh = Math.min(vh, imgH);

  const imageUrl = apiClient.getOriginalImageUrl(analysis.analysis_id);
  const toothLabel = plainToothName(toothFdi, tooth?.anatomical_name);

  return (
    <div className="rounded-xl border border-teal-200 bg-teal-50/40 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 bg-white border-b border-teal-100">
        <div className="flex items-center gap-2">
          <HelpCircle className="w-4 h-4 text-teal-700" />
          <h4 className="text-sm font-bold text-slate-900">Why was this flagged?</h4>
          <span className="text-xs text-slate-500">{toothLabel}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close explanation"
          className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-5 gap-0">
        <div className="sm:col-span-2 bg-slate-950 relative">
          <svg
            viewBox={`${vx} ${vy} ${vw} ${vh}`}
            preserveAspectRatio="xMidYMid meet"
            className="w-full h-48 sm:h-full min-h-[12rem] block"
            role="img"
            aria-label={`Zoomed X-ray around ${toothLabel}`}
          >
            <image href={imageUrl} x={0} y={0} width={imgW} height={imgH} preserveAspectRatio="none" />
            {tooth && (
              <rect
                x={tooth.box.x1}
                y={tooth.box.y1}
                width={tooth.box.width}
                height={tooth.box.height}
                fill="none"
                stroke="#5eead4"
                strokeWidth={1.5}
                strokeDasharray="6 4"
                vectorEffect="non-scaling-stroke"
              />
            )}
            {diseases.map((d) => (
              <rect
                key={d.id}
                x={d.box.x1}
                y={d.box.y1}
                width={d.box.width}
                height={d.box.height}
                fill="none"
                stroke={STROKE[conditionInfo(d.disease_name).urgency]}
                strokeWidth={2.5}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          <div className="absolute bottom-2 left-2 flex items-center gap-1 text-[10px] text-slate-300 bg-slate-900/70 px-2 py-0.5 rounded">
            <Search className="w-3 h-3" />
            Coloured box = finding · dashed = tooth
          </div>
        </div>

        <div className="sm:col-span-3 p-4 space-y-3">
          {diseases.map((d) => {
            const info = conditionInfo(d.disease_name);
            const band = certaintyBand(d.confidence);
            return (
              <div key={d.id} className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${URGENCY_META[info.urgency].dot}`} />
                  <span className="text-sm font-bold text-slate-900">{info.plainName}</span>
                  <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${band.pill}`}>
                    {band.label}
                  </span>
                  <span className="text-[11px] text-slate-500">AI score {Math.round(d.confidence * 100)}%</span>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  <span className="font-semibold">What the AI saw: </span>
                  {info.whatAiSaw}
                </p>
                <p className="text-xs text-slate-700 leading-relaxed">
                  <span className="font-semibold">What to check: </span>
                  {info.whatToCheck}
                </p>
                <p className="text-[11px] text-slate-500 italic">{band.explanation}</p>
              </div>
            );
          })}
          <p className="text-[10px] text-slate-400 pt-1 border-t border-teal-100">
            The certainty label comes from the AI&rsquo;s own confidence score. It is a reading aid, not a diagnosis.
          </p>
        </div>
      </div>
    </div>
  );
};
