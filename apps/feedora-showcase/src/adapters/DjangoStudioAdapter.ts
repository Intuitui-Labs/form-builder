import {
  StudioApiError,
  type CreateSurveyPayload,
  type EditableSurvey,
  type ICreatorStudioPort,
  type StudioSurvey,
  type SurveyFeatureState,
  type UpdateSurveyPayload,
} from '../domain/ports/ICreatorStudioPort';

export class DjangoStudioAdapter implements ICreatorStudioPort {
  private csrfToken: string | null = null;

  constructor(
    private readonly baseUrl: string = 'http://localhost:8000',
    private readonly fetchImpl: typeof fetch = fetch.bind(globalThis),
  ) {}

  private url(path: string): string {
    return `${this.baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
  }

  private async mutationHeaders(): Promise<Record<string, string>> {
    if (!this.csrfToken) {
      try {
        const response = await this.fetchImpl(this.url('/api/v1/auth/me/'), { credentials: 'include' });
        const data = await response.json();
        this.csrfToken = data?.csrfToken ?? null;
      } catch {
        // The mutation will return its normal network/authentication error.
      }
    }
    return {
      'Content-Type': 'application/json',
      ...(this.csrfToken ? { 'X-CSRFToken': this.csrfToken } : {}),
    };
  }

  async listSurveys(): Promise<StudioSurvey[]> {
    try {
      // 1. Try listing creator's owned surveys
      const res = await this.fetchImpl(this.url('/api/v1/surveys/mine/'), {
        method: 'GET',
        credentials: 'include',
      });
      if (res.ok) {
        const data = await res.json();
        if (data.ok && Array.isArray(data.surveys)) {
          return data.surveys;
        }
      }
    } catch {
      // Network or offline fallback
    }

    try {
      // 2. Fallback to public active surveys if unauthenticated or error
      const publicRes = await this.fetchImpl(this.url('/api/v1/surveys/'), {
        method: 'GET',
      });
      if (publicRes.ok) {
        const data = await publicRes.json();
        if (data.ok && Array.isArray(data.surveys)) {
          return data.surveys.map((s: any) => ({
            id: s.id,
            uuid: s.uuid,
            accessCode: s.accessCode || '',
            title: s.title,
            description: s.description || '',
            isHmsam: Boolean(s.isHmsam),
            isActive: true,
            isDraft: false,
            questionsCount: s.questionsCount || 0,
            responsesCount: 0,
            createdAt: new Date().toISOString(),
            scopeId: s.scopeId,
            scopeKind: s.scopeKind,
          }));
        }
      }
    } catch {
      // Return empty array if backend unreachable
    }

    return [];
  }

  async createSurvey(payload: CreateSurveyPayload): Promise<{
    ok: boolean;
    uuid: string;
    accessCode: string;
    surveyId: number;
    questionsCount: number;
    isDraft?: boolean;
    isActive?: boolean;
  }> {
    const res = await this.fetchImpl(this.url('/api/v1/surveys/create/'), {
      method: 'POST',
      headers: await this.mutationHeaders(),
      body: JSON.stringify(payload),
      credentials: 'include',
    });

    const data = await res.json().catch(() => null);

    if (!res.ok || !data?.ok) {
      const msg = data?.error || `Failed to create survey (HTTP ${res.status})`;
      throw new Error(msg);
    }

    return {
      ok: true,
      uuid: data.uuid,
      accessCode: data.accessCode,
      surveyId: data.surveyId,
      questionsCount: data.questionsCount || payload.questions.length,
      isDraft: data.isDraft,
      isActive: data.isActive,
    };
  }

  async togglePublish(uuid: string, isDraft?: boolean): Promise<{
    ok: boolean;
    uuid: string;
    accessCode: string;
    isDraft: boolean;
    isActive: boolean;
    status: 'draft' | 'published';
  }> {
    const res = await this.fetchImpl(this.url(`/api/v1/surveys/${uuid}/publish/`), {
      method: 'POST',
      headers: await this.mutationHeaders(),
      body: JSON.stringify(isDraft !== undefined ? { is_draft: isDraft } : {}),
      credentials: 'include',
    });

    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || `Failed to update survey status (HTTP ${res.status})`);
    }

    return data;
  }

  async updateSurveyPolicy(uuid: string, features: Record<string, unknown>): Promise<void> {
    const res = await this.fetchImpl(this.url(`/api/v1/surveys/${uuid}/policy/`), {
      method: 'POST',
      headers: await this.mutationHeaders(),
      body: JSON.stringify({ features }),
      credentials: 'include',
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || `Failed to save survey access rules (HTTP ${res.status})`);
    }
  }

  private async json(path: string, init: RequestInit, fallback: string): Promise<any> {
    const res = await this.fetchImpl(this.url(path), { credentials: 'include', ...init });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      if (res.status === 403 && /csrf/i.test(String(data?.error ?? data?.detail ?? ''))) {
        this.csrfToken = null;
      }
      throw new StudioApiError(data?.error || `${fallback} (HTTP ${res.status})`, res.status, data?.code, data ?? undefined);
    }
    return data;
  }

  async getSurveyForEdit(uuid: string): Promise<EditableSurvey> {
    const data = await this.json(`/api/v1/surveys/${uuid}/edit/`, { method: 'GET' }, 'Failed to load survey');
    return data.survey as EditableSurvey;
  }

  async updateSurvey(uuid: string, payload: UpdateSurveyPayload): Promise<EditableSurvey> {
    const data = await this.json(
      `/api/v1/surveys/${uuid}/edit/`,
      { method: 'POST', headers: await this.mutationHeaders(), body: JSON.stringify(payload) },
      'Failed to save survey',
    );
    return data.survey as EditableSurvey;
  }

  async deleteSurvey(uuid: string): Promise<void> {
    await this.json(
      `/api/v1/surveys/${uuid}/delete/`,
      { method: 'POST', headers: await this.mutationHeaders(), body: '{}' },
      'Failed to delete survey',
    );
  }

  async getSurveyFeatures(uuid: string): Promise<SurveyFeatureState> {
    const data = await this.json(`/api/v1/surveys/${uuid}/features/`, { method: 'GET' }, 'Failed to load survey features');
    return {
      uuid: data.uuid, features: data.features ?? {}, isDraft: Boolean(data.isDraft), isActive: Boolean(data.isActive),
      rewardProgram: data.rewardProgram ?? null, rewardPrograms: data.rewardPrograms ?? [],
    };
  }

  async updateSurveyFeatures(uuid: string, features: Record<string, unknown>): Promise<SurveyFeatureState> {
    const data = await this.json(
      `/api/v1/surveys/${uuid}/features/`,
      { method: 'POST', headers: await this.mutationHeaders(), body: JSON.stringify({ action: 'save', features }) },
      'Failed to save survey features',
    );
    return {
      uuid: data.uuid, features: data.features ?? {}, isDraft: Boolean(data.isDraft), isActive: Boolean(data.isActive),
      rewardProgram: data.rewardProgram ?? null, rewardPrograms: data.rewardPrograms ?? [],
    };
  }

  async exportResponsesCsv(uuid: string): Promise<{ filename: string; csv: string }> {
    const res = await this.fetchImpl(this.url(`/api/v1/surveys/${uuid}/export.csv`), {
      method: 'GET',
      credentials: 'include',
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new StudioApiError(data?.error || `Failed to export responses (HTTP ${res.status})`, res.status, data?.code);
    }
    const disposition = res.headers.get('Content-Disposition') ?? '';
    const match = /filename="?([^";]+)"?/i.exec(disposition);
    return { filename: match?.[1] ?? `feedora_${uuid}_export.csv`, csv: await res.text() };
  }
}
