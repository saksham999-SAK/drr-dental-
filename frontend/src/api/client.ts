import {
  AnalysisResponse,
  AssistantRequest,
  AssistantResponse,
  CopilotRequest,
  CopilotResponse,
  DentistReviewRequest,
  DentistReviewResponse,
  EscalationHandoffRequest,
  EscalationHandoffResponse,
  HealthResponse,
  LLMStatusResponse,
  ModelsInfoResponse,
  QueueResponse,
  WorkerTriageSummary,
} from '../types/api';

function isLocalHost(value: string): boolean {
  return /localhost|127\.0\.0\.1/i.test(value);
}

function normalizeApiBaseUrl(raw: string): string {
  let url = raw.trim();
  url = url.replace(/\/+$/, '');
  // Allow pasting a full endpoint like https://host/api/analyze
  url = url.replace(/\/api(?:\/analyze)?$/i, '');
  if (!/^https?:\/\//i.test(url)) {
    const isLocal = url.startsWith('localhost') || url.startsWith('127.0.0.1');
    url = `${isLocal ? 'http' : 'https'}://${url}`;
  }
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return url.replace(/\/+$/, '');
  }
}

function isRailwayHost(value: string): boolean {
  return /up\.railway\.app/i.test(value);
}

function resolveApiBaseUrl(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || '';
  const pageHost = typeof window !== 'undefined' ? window.location.hostname : '';
  const pageIsLocal = !pageHost || isLocalHost(pageHost);

  // On Vercel, call same-origin `/api`. vercel.json rewrites that to Railway
  // (server-to-server), which avoids Railway hikari blocking the browser
  // Origin with "Disallowed CORS origin" / Failed to fetch.
  if (!pageIsLocal) {
    if (raw && !isLocalHost(raw) && !isRailwayHost(raw)) {
      return normalizeApiBaseUrl(raw);
    }
    return '';
  }
  return normalizeApiBaseUrl(raw || 'http://localhost:8005');
}

const API_BASE_URL = resolveApiBaseUrl();

function apiUrl(path: string): string {
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${suffix}`;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number = 500) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function fetchApi(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (err) {
    const target = API_BASE_URL || window.location.origin;
    throw new ApiError(
      `Cannot reach the analysis engine at ${target}. ${err instanceof Error ? err.message : ''}`.trim(),
      0,
    );
  }
}

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let errorDetail = `Request failed with status ${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson && errJson.detail) {
        errorDetail = typeof errJson.detail === 'string' ? errJson.detail : JSON.stringify(errJson.detail);
      }
    } catch {
      // Ignore JSON parse error and use status message
    }
    throw new ApiError(errorDetail, res.status);
  }
  return res.json() as Promise<T>;
}

export const apiClient = {
  getBaseUrl(): string {
    return API_BASE_URL;
  },

  async getHealth(): Promise<HealthResponse> {
    const res = await fetchApi(apiUrl('/api/health'));
    return handleResponse<HealthResponse>(res);
  },

  async getModelsInfo(): Promise<ModelsInfoResponse> {
    const res = await fetchApi(apiUrl('/api/models/info'));
    return handleResponse<ModelsInfoResponse>(res);
  },

  async uploadAndAnalyze(
    file: File | Blob,
    filename: string = 'scan.jpg',
    enumerationConf?: number,
    diseaseConf?: number
  ): Promise<AnalysisResponse> {
    const formData = new FormData();
    formData.append('file', file, filename);
    if (enumerationConf !== undefined) {
      formData.append('enumeration_conf', enumerationConf.toString());
    }
    if (diseaseConf !== undefined) {
      formData.append('disease_conf', diseaseConf.toString());
    }

    const res = await fetchApi(apiUrl('/api/analyze'), {
      method: 'POST',
      body: formData,
    });
    return handleResponse<AnalysisResponse>(res);
  },

  async getAnalysis(analysisId: string): Promise<AnalysisResponse> {
    const res = await fetchApi(apiUrl(`/api/analysis/${encodeURIComponent(analysisId)}`));
    return handleResponse<AnalysisResponse>(res);
  },

  getOriginalImageUrl(analysisId: string): string {
    return apiUrl(`/api/analysis/${encodeURIComponent(analysisId)}/image/original`);
  },

  getAnnotatedImageUrl(analysisId: string): string {
    return apiUrl(`/api/analysis/${encodeURIComponent(analysisId)}/image/annotated`);
  },

  getTeethOnlyImageUrl(analysisId: string): string {
    return apiUrl(`/api/analysis/${encodeURIComponent(analysisId)}/image/teeth_only`);
  },

  getDiseasesOnlyImageUrl(analysisId: string): string {
    return apiUrl(`/api/analysis/${encodeURIComponent(analysisId)}/image/diseases_only`);
  },

  getReportDownloadUrl(analysisId: string): string {
    return apiUrl(`/api/analysis/${encodeURIComponent(analysisId)}/report`);
  },

  async getLlmStatus(): Promise<LLMStatusResponse> {
    const res = await fetchApi(apiUrl('/api/llm/status'));
    return handleResponse<LLMStatusResponse>(res);
  },

  async getWorkerTriage(
    analysisId: string,
    language: string = 'English',
    refresh: boolean = false
  ): Promise<WorkerTriageSummary> {
    const params = new URLSearchParams({ language });
    if (refresh) params.set('refresh', 'true');
    const res = await fetchApi(
      apiUrl(`/api/analysis/${encodeURIComponent(analysisId)}/triage?${params.toString()}`)
    );
    return handleResponse<WorkerTriageSummary>(res);
  },

  async askCopilot(analysisId: string, payload: CopilotRequest): Promise<CopilotResponse> {
    const res = await fetchApi(apiUrl(`/api/analysis/${encodeURIComponent(analysisId)}/copilot`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return handleResponse<CopilotResponse>(res);
  },

  async askAssistant(payload: AssistantRequest): Promise<AssistantResponse> {
    const res = await fetchApi(apiUrl('/api/assistant'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return handleResponse<AssistantResponse>(res);
  },

  async createHandoff(
    analysisId: string,
    payload: EscalationHandoffRequest
  ): Promise<EscalationHandoffResponse> {
    const res = await fetchApi(apiUrl(`/api/analysis/${encodeURIComponent(analysisId)}/handoff`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return handleResponse<EscalationHandoffResponse>(res);
  },

  async getReview(analysisId: string): Promise<DentistReviewResponse | null> {
    const res = await fetchApi(apiUrl(`/api/analysis/${encodeURIComponent(analysisId)}/review`));
    return handleResponse<DentistReviewResponse | null>(res);
  },

  async saveReview(
    analysisId: string,
    payload: DentistReviewRequest
  ): Promise<DentistReviewResponse> {
    const res = await fetchApi(apiUrl(`/api/analysis/${encodeURIComponent(analysisId)}/review`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return handleResponse<DentistReviewResponse>(res);
  },

  async getQueue(sinceIso?: string): Promise<QueueResponse> {
    const params = new URLSearchParams();
    if (sinceIso) params.set('since', sinceIso);
    const query = params.toString();
    const res = await fetchApi(apiUrl(`/api/queue${query ? `?${query}` : ''}`));
    return handleResponse<QueueResponse>(res);
  },
};
