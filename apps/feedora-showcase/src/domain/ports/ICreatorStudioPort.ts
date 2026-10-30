export interface StudioSurvey {
  readonly id: number;
  readonly uuid: string;
  readonly accessCode: string;
  readonly title: string;
  readonly description: string;
  readonly isHmsam: boolean;
  readonly isActive: boolean;
  readonly isDraft: boolean;
  readonly questionsCount: number;
  readonly responsesCount: number;
  readonly createdAt: string;
  readonly scopeId?: string;
  readonly scopeKind?: 'organization' | 'platform';
}

export interface StudioQuestionPayload {
  /** Server id when editing an existing question (ignored by create). */
  readonly id?: number;
  readonly text: string;
  readonly code?: string;
  readonly type: 'likert' | 'mcq' | 'checkbox' | 'dropdown' | 'short' | 'open' | 'rating' | 'date';
  readonly construct?: string;
  readonly required?: boolean;
  readonly ratingMax?: number;
  readonly ratingStyle?: string;
  readonly sectionTitle?: string;
  readonly options?: string[];
}

export interface CreateSurveyPayload {
  readonly title: string;
  readonly description?: string;
  readonly is_hmsam?: boolean;
  readonly is_draft?: boolean;
  readonly organizationId?: string;
  readonly features?: Record<string, unknown>;
  readonly questions: StudioQuestionPayload[];
}

/** Editable survey as returned by GET /api/v1/surveys/<uuid>/edit/ (M2.1). */
export interface EditableQuestionOption {
  readonly id?: number;
  readonly text: string;
  readonly answerCount?: number;
}

export interface EditableQuestion {
  readonly id?: number;
  readonly code?: string;
  readonly text: string;
  readonly type: StudioQuestionPayload['type'];
  readonly construct?: string;
  readonly required?: boolean;
  readonly ratingStyle?: string;
  readonly ratingMax?: number;
  readonly sectionTitle?: string;
  readonly sectionNum?: number;
  readonly answerCount?: number;
  readonly options: EditableQuestionOption[];
}

export interface SurveyTheme {
  readonly accent?: string;
  readonly background?: string;
  readonly submitLabel?: string;
  readonly buttonColor?: string;
  readonly buttonRadius?: string;
  readonly buttonPadding?: string;
  readonly buttonFontSize?: string;
  readonly questionFont?: string;
  readonly headerFont?: string;
  readonly headerImage?: string;
}

export interface EditableSurvey {
  readonly uuid: string;
  readonly accessCode: string;
  readonly title: string;
  readonly description: string;
  readonly isHmsam: boolean;
  readonly isDraft: boolean;
  readonly isActive: boolean;
  readonly scopeKind?: 'organization' | 'platform';
  readonly organizationId?: number | null;
  readonly responseCount: number;
  readonly theme: SurveyTheme;
  readonly features: Record<string, unknown>;
  readonly questions: EditableQuestion[];
}

export interface UpdateSurveyPayload {
  readonly title?: string;
  readonly description?: string;
  readonly theme?: SurveyTheme;
  /** Full question list; questions/options keep their id to be updated in place. */
  readonly questions?: EditableQuestion[];
}

/** Gamification and display features (mascot, progress, points, badges, voucher, …). */
export interface SurveyFeatureState {
  readonly uuid: string;
  /** The full features object; unknown and policy keys must be sent back unchanged. */
  readonly features: Record<string, unknown>;
  readonly isDraft: boolean;
  readonly isActive: boolean;
  /** The reward program this survey earns into, and the programs its scope offers (newer servers). */
  readonly rewardProgram?: string | null;
  readonly rewardPrograms?: ReadonlyArray<{ programKey: string; name: string; isDefault: boolean }>;
}

/** Error raised by studio calls; `code` mirrors the API's machine-readable code (e.g. survey_has_responses). */
export class StudioApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'StudioApiError';
  }
}

export interface ICreatorStudioPort {
  listSurveys(): Promise<StudioSurvey[]>;
  createSurvey(payload: CreateSurveyPayload): Promise<{
    ok: boolean;
    uuid: string;
    accessCode: string;
    surveyId: number;
    questionsCount: number;
    isDraft?: boolean;
    isActive?: boolean;
  }>;
  togglePublish?(uuid: string, isDraft?: boolean): Promise<{
    ok: boolean;
    uuid: string;
    accessCode: string;
    isDraft: boolean;
    isActive: boolean;
    status: 'draft' | 'published';
  }>;
  updateSurveyPolicy?(uuid: string, features: Record<string, unknown>): Promise<void>;
  getSurveyForEdit?(uuid: string): Promise<EditableSurvey>;
  updateSurvey?(uuid: string, payload: UpdateSurveyPayload): Promise<EditableSurvey>;
  deleteSurvey?(uuid: string): Promise<void>;
  /** Read the survey's display/gamification features (GET surveys/<uuid>/features/). */
  getSurveyFeatures?(uuid: string): Promise<SurveyFeatureState>;
  /** Save features; participation rules are refused here (409 policy_editor_required). */
  updateSurveyFeatures?(uuid: string, features: Record<string, unknown>): Promise<SurveyFeatureState>;
  /** Pseudonymised CSV of an active survey's responses. */
  exportResponsesCsv?(uuid: string): Promise<{ filename: string; csv: string }>;
}
