import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  AlertTriangle,
  RotateCcw,
  Send,
  Sparkles,
  Stethoscope,
  X,
} from 'lucide-react';
import { apiClient, ApiError } from '../../api/client';
import {
  AssistantResponse,
  CopilotChatMessage,
  LLMStatusResponse,
} from '../../types/api';

interface AssistantEntry extends CopilotChatMessage {
  meta?: Pick<
    AssistantResponse,
    'provider' | 'should_escalate' | 'escalation_reason' | 'suggested_follow_ups' | 'has_scan_context'
  >;
}

const GENERAL_STARTERS = [
  'How do I triage urgent vs routine X-rays?',
  'What red-flag symptoms require same-day escalation?',
  'How does FDI tooth numbering work?',
  'Walk me through screening a patient in Doctor Dental',
];

const SCAN_STARTERS = [
  'Summarize the key findings and urgency for this scan',
  'What chairside questions should I ask this patient?',
  'Explain these X-ray findings in plain language',
  'Does this scan need urgent dentist escalation?',
];

/** Render plain text with simple **bold** spans and line breaks without raw HTML injection. */
function renderFormattedText(text: string): React.ReactNode {
  return text.split('\n').map((line, lineIdx) => {
    const tokens = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <p key={lineIdx} className={lineIdx > 0 ? 'mt-1.5' : ''}>
        {tokens.map((token, tokIdx) => {
          if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
            return (
              <strong key={tokIdx} className="font-semibold text-slate-900">
                {token.slice(2, -2)}
              </strong>
            );
          }
          return <React.Fragment key={tokIdx}>{token}</React.Fragment>;
        })}
      </p>
    );
  });
}

function extractScanId(pathname: string): string | null {
  const match = pathname.match(/^\/(?:results|review)\/([^/]+)/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export const GlobalAssistant: React.FC = () => {
  const location = useLocation();
  const activeAnalysisId = useMemo(() => extractScanId(location.pathname), [location.pathname]);

  const [isOpen, setIsOpen] = useState(false);
  const [llmStatus, setLlmStatus] = useState<LLMStatusResponse | null>(null);
  const [messages, setMessages] = useState<AssistantEntry[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    apiClient
      .getLlmStatus()
      .then(setLlmStatus)
      .catch(() => setLlmStatus(null));
  }, []);

  useEffect(() => {
    if (isOpen) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
      inputRef.current?.focus();
    }
  }, [isOpen, messages, isLoading]);

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isLoading) return;

    const historyPayload: CopilotChatMessage[] = messages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, { role: 'user', content: trimmed }]);
    setInput('');
    setError(null);
    setIsLoading(true);

    try {
      const res = await apiClient.askAssistant({
        message: trimmed,
        language: 'English',
        current_path: location.pathname,
        analysis_id: activeAnalysisId,
        history: historyPayload,
      });

      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: res.reply,
          meta: {
            provider: res.provider,
            should_escalate: res.should_escalate,
            escalation_reason: res.escalation_reason,
            suggested_follow_ups: res.suggested_follow_ups,
            has_scan_context: res.has_scan_context,
          },
        },
      ]);
    } catch (err: unknown) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to reach the AI assistant right now.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  };

  const handleClear = () => {
    setMessages([]);
    setError(null);
  };

  const starters = activeAnalysisId ? SCAN_STARTERS : GENERAL_STARTERS;
  const providerLabel = llmStatus?.active
    ? `${llmStatus.provider.charAt(0).toUpperCase()}${llmStatus.provider.slice(1)} Live`
    : 'Clinical Rules';

  if (!isOpen) {
    return (
      <div className="fixed bottom-5 right-5 z-[999] print:hidden">
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Open Doctor Dental AI Assistant"
          className="group relative flex flex-col items-center focus:outline-none cursor-pointer select-none"
        >
          <span className="relative block w-36 h-36 sm:w-40 sm:h-40 rounded-full overflow-hidden ring-4 ring-white/95 shadow-[0_20px_50px_rgba(15,23,42,0.4)] transition-all duration-200 group-hover:scale-105 group-hover:ring-teal-300 group-active:scale-95 bg-teal-900 pointer-events-none">
            <img
              src="/assistant-avatar.svg"
              alt="Doctor Dental AI Assistant"
              draggable={false}
              className="w-full h-full object-cover pointer-events-none select-none"
            />
          </span>
          <span className="absolute top-2.5 right-3 w-5 h-5 rounded-full bg-emerald-400 ring-[3px] ring-white shadow pointer-events-none" />
          <span className="-mt-4 z-10 inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-slate-900/95 group-hover:bg-teal-700 text-white text-xs font-bold tracking-tight shadow-lg border border-white/25 transition-colors pointer-events-none">
            AI Assistant
            {activeAnalysisId && (
              <span className="w-2 h-2 rounded-full bg-teal-300" title="Scan Linked" />
            )}
          </span>
        </button>
      </div>
    );
  }

  return (
    <div className="fixed bottom-5 right-5 z-[999] print:hidden">
      <section
          aria-label="Doctor Dental AI Assistant"
          className="w-[min(420px,calc(100vw-2rem))] h-[min(600px,calc(100vh-5rem))] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <header className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/assistant-avatar.svg"
                alt="Doctor Dental AI Assistant"
                className="w-10 h-10 rounded-full object-cover ring-2 ring-teal-400/50 shrink-0 shadow-sm"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold tracking-tight truncate">
                    Doctor Dental AI Assistant
                  </h2>
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-teal-500/20 text-teal-200 border border-teal-400/30 shrink-0">
                    <Sparkles className="w-2.5 h-2.5" />
                    {providerLabel}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-slate-300 truncate mt-0.5">
                  <Stethoscope className="w-3 h-3 text-teal-400 shrink-0" />
                  {activeAnalysisId ? (
                    <span className="truncate">
                      Grounded to scan <span className="font-mono text-teal-200">{activeAnalysisId}</span>
                    </span>
                  ) : (
                    <span>Health worker triage &amp; workflow guide</span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleClear}
                  title="New conversation"
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close AI Assistant"
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Messages Body */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50">
            {messages.length === 0 ? (
              <div className="space-y-4">
                <div className="bg-white border border-slate-200 rounded-xl p-3.5 text-xs text-slate-700 leading-relaxed shadow-xs">
                  <p className="font-semibold text-slate-900 mb-1">
                    {activeAnalysisId
                      ? 'Active Scan Linked'
                      : 'How can I help with dental screening today?'}
                  </p>
                  <p>
                    {activeAnalysisId
                      ? `I can inspect scan ${activeAnalysisId}, summarize flagged teeth and urgency, suggest chairside questions, or draft plain-language explanations.`
                      : 'Ask me about triage urgency levels, red-flag symptoms, FDI tooth numbering, or navigating Doctor Dental. Open any scan to link its X-ray findings automatically.'}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-1">
                    Quick prompts
                  </p>
                  <div className="grid grid-cols-1 gap-1.5">
                    {starters.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void sendMessage(prompt)}
                        className="text-left text-xs px-3 py-2 rounded-xl bg-white hover:bg-teal-50 border border-slate-200 hover:border-teal-300 text-slate-700 hover:text-teal-900 transition shadow-2xs"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              messages.map((msg, idx) => {
                const isUser = msg.role === 'user';
                const isLastAssistant =
                  !isUser && idx === messages.length - 1 && !isLoading;

                return (
                  <div key={idx} className="space-y-2">
                    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-2xs ${
                          isUser
                            ? 'bg-teal-600 text-white rounded-br-sm'
                            : 'bg-white border border-slate-200 text-slate-700 rounded-bl-sm'
                        }`}
                      >
                        {isUser ? (
                          <p className="whitespace-pre-wrap">{msg.content}</p>
                        ) : (
                          <>
                            {msg.meta?.should_escalate && msg.meta.escalation_reason && (
                              <div className="mb-2 p-2 rounded-lg bg-red-50 border border-red-200 text-red-900 flex items-start gap-1.5 text-[11px] font-medium">
                                <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                                <span>{msg.meta.escalation_reason}</span>
                              </div>
                            )}
                            <div>{renderFormattedText(msg.content)}</div>
                          </>
                        )}
                      </div>
                    </div>

                    {isLastAssistant &&
                      msg.meta?.suggested_follow_ups &&
                      msg.meta.suggested_follow_ups.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pl-1">
                          {msg.meta.suggested_follow_ups.map((followUp) => (
                            <button
                              key={followUp}
                              type="button"
                              onClick={() => void sendMessage(followUp)}
                              className="text-[11px] px-2.5 py-1 rounded-full bg-white hover:bg-teal-50 border border-slate-200 hover:border-teal-300 text-slate-600 hover:text-teal-800 transition text-left"
                            >
                              {followUp}
                            </button>
                          ))}
                        </div>
                      )}
                  </div>
                );
              })
            )}

            {isLoading && (
              <div className="flex justify-start">
                <div className="bg-white border border-slate-200 rounded-2xl rounded-bl-sm px-3.5 py-2.5 text-xs text-slate-500 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-teal-500 animate-ping" />
                  Thinking…
                </div>
              </div>
            )}

            {error && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                {error}
              </div>
            )}

            <div ref={endRef} />
          </div>

          {/* Input Bar */}
          <footer className="bg-white border-t border-slate-200 p-3 space-y-1.5 shrink-0">
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  activeAnalysisId
                    ? 'Ask about this scan or symptoms…'
                    : 'Ask about triage, FDI teeth, or workflow…'
                }
                className="flex-1 resize-none rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent max-h-24"
              />
              <button
                type="button"
                disabled={!input.trim() || isLoading}
                onClick={() => void sendMessage(input)}
                aria-label="Send message"
                className="p-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:bg-slate-200 disabled:text-slate-400 text-white transition shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[10px] text-slate-400 text-center">
              Clinical decision support only — not a diagnosis or prescription.
            </p>
          </footer>
        </section>
    </div>
  );
};
