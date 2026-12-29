/**
 * SANAD v1.8 — Core Domain Types
 * Implements Section 7.1–7.5, Section 11.2–11.4, and Rule 1 (no hardcoded Quran text).
 */

export type RiwayaId = 'hafs' | 'warsh';

export type RiwayaActivationStatus = 'PREPARING' | 'APPROVED_INACTIVE' | 'ACTIVE';

export interface RiwayaDescriptor {
  id: RiwayaId;
  arabicName: string;
  englishName: string;
  status: RiwayaActivationStatus;
  layoutVersion: string;
  sourceId: string;
  contentVersion: string;
  note: string;
}

/**
 * Composite identifier (Section 11.3 item 1).
 * No ayah is ever identified without riwayaId.
 */
export interface AyahKey {
  riwayaId: RiwayaId;
  surahNumber: number;
  ayahNumber: number;
}

export function ayahKeyToString(key: AyahKey): string {
  return `${key.riwayaId}:${key.surahNumber}:${key.ayahNumber}`;
}

export function sameAyahKey(a: AyahKey, b: AyahKey): boolean {
  return (
    a.riwayaId === b.riwayaId &&
    a.surahNumber === b.surahNumber &&
    a.ayahNumber === b.ayahNumber
  );
}

/** ISO local date string YYYY-MM-DD */
export type LocalDateStr = string;

export enum MasteryLevel {
  NEW = 'NEW',
  LEARNING = 'LEARNING',
  WEAK = 'WEAK',
  INTERMEDIATE = 'INTERMEDIATE',
  GOOD = 'GOOD',
  MASTERED = 'MASTERED',
}

export const MASTERY_LABELS_AR: Record<MasteryLevel, string> = {
  [MasteryLevel.NEW]: 'جديد',
  [MasteryLevel.LEARNING]: 'قيد التعلم',
  [MasteryLevel.WEAK]: 'ضعيف',
  [MasteryLevel.INTERMEDIATE]: 'متوسط',
  [MasteryLevel.GOOD]: 'جيد',
  [MasteryLevel.MASTERED]: 'متقن',
};

export enum ReviewOutcome {
  SUCCESS = 'SUCCESS',
  CONSOLIDATE = 'CONSOLIDATE',
  FAILED = 'FAILED',
  UNASSESSED = 'UNASSESSED',
}

export const OUTCOME_LABELS_AR: Record<ReviewOutcome, string> = {
  [ReviewOutcome.SUCCESS]: 'ناجحة',
  [ReviewOutcome.CONSOLIDATE]: 'تثبيت',
  [ReviewOutcome.FAILED]: 'غير ناجحة',
  [ReviewOutcome.UNASSESSED]: 'غير مقيّمة',
};

export enum HintLevel {
  NONE = 'NONE',
  TOPIC = 'TOPIC',               // لا يؤثر
  KEYWORD = 'KEYWORD',           // لا يؤثر
  AYAH_START = 'AYAH_START',     // تثبيت
  FORGOTTEN_PART = 'FORGOTTEN_PART', // تثبيت
  FULL_REVEAL = 'FULL_REVEAL',   // غير ناجحة
}

export const HINT_LABELS_AR: Record<HintLevel, string> = {
  [HintLevel.NONE]: 'بدون تلميح',
  [HintLevel.TOPIC]: 'تذكير بالموضوع العام',
  [HintLevel.KEYWORD]: 'عرض الكلمة المفتاحية',
  [HintLevel.AYAH_START]: 'عرض بداية الآية',
  [HintLevel.FORGOTTEN_PART]: 'عرض الجزء المنسي',
  [HintLevel.FULL_REVEAL]: 'كشف النص كاملاً',
};

export const HINT_SEVERITY: Record<HintLevel, number> = {
  [HintLevel.NONE]: 0,
  [HintLevel.TOPIC]: 1,
  [HintLevel.KEYWORD]: 2,
  [HintLevel.AYAH_START]: 3,
  [HintLevel.FORGOTTEN_PART]: 4,
  [HintLevel.FULL_REVEAL]: 5,
};

export enum AdaptationLevel {
  A = 'A', // متابعة المقدار المخطط
  B = 'B', // تقليص الجديد 50% وزيادة المراجعة
  C = 'C', // تعليق الجديد مؤقتاً
}

export const ADAPTATION_LABELS_AR: Record<AdaptationLevel, string> = {
  [AdaptationLevel.A]: 'المستوى أ · متابعة',
  [AdaptationLevel.B]: 'المستوى ب · تقليص الجديد ٥٠٪',
  [AdaptationLevel.C]: 'المستوى ج · تعليق الجديد مؤقتاً',
};

export enum SessionStatus {
  INCOMPLETE = 'INCOMPLETE',
  COMPLETED_WITH_PENDING = 'COMPLETED_WITH_PENDING',
  COMPLETED = 'COMPLETED',
}

export const SESSION_STATUS_LABELS_AR: Record<SessionStatus, string> = {
  [SessionStatus.INCOMPLETE]: 'غير مكتملة',
  [SessionStatus.COMPLETED_WITH_PENDING]: 'مكتملة مع مواضع معلّقة',
  [SessionStatus.COMPLETED]: 'مكتملة',
};

export type SessionItemType = 'NEW' | 'REVIEW';
export type SessionItemCompletion = 'NOT_REACHED' | 'PARTIAL' | 'COMPLETED';
export type SessionItemJudgment = 'UNASSESSED' | 'PENDING' | 'DECIDED';

/** ayah_progress row (Section 11.2 + q-01 + q-13) */
export interface ReviewState {
  key: AyahKey;
  level: MasteryLevel;
  intervalDays: number; // 1 | 3 | 7 | 14 | 30
  dueDate: LocalDateStr;
  lastReviewDate: LocalDateStr | null;
  lastEvaluatedAtIso: string | null;
  consecutiveConsolidations: number;
  weakExitSuccesses: number;
  totalConfirmedErrors: number;
  memorizedDate: LocalDateStr;
  wordCount: number;
  lastOutcome: ReviewOutcome | null;
  sourceId: string;
  contentVersion: string;
}

/** session_items row (Section 11.2 + q-10 + q-11) */
export interface SessionItem {
  sessionUuid: string;
  key: AyahKey;
  type: SessionItemType;
  completion: SessionItemCompletion;
  judgment: SessionItemJudgment;
  confirmedErrors: number;
  pendingCount: number;
  highestHint: HintLevel;
  wordCount: number;
  evaluatedLocalDate: LocalDateStr | null;
  evaluatedAtIso: string | null;
  appliedAtIso: string | null;
  retrievalMs: number | null;
}

export type PendingDecision =
  | 'UNDECIDED'
  | 'CONFIRMED_ERROR'
  | 'READ_CORRECTLY'
  | 'REJECTED'
  | 'CORRECTED'
  | 'CLOSED_UNASSESSED_FINAL';

/** recitation_errors row (Section 11.2 + 11.4) */
export interface RecitationError {
  id: string;
  sessionUuid: string;
  key: AyahKey;
  wordPosition: number;
  errorType: 'SUBSTITUTION' | 'DELETION' | 'REPETITION' | 'UNCLEAR' | 'SELF_REPORTED';
  expectedToken: string | null;   // purged after 30 days on pending expiry
  recognizedToken: string | null; // purged after 30 days on pending expiry
  confidence: number | null;      // purged after 30 days on pending expiry
  decision: PendingDecision;
  createdAtIso: string;
  createdLocalDate: LocalDateStr;
  decidedAtIso: string | null;
  decidedLocalDate: LocalDateStr | null;
  /** Original review_history entry id if this was tied to a review */
  reviewHistoryId: string | null;
  /** Whether the effect has already been applied (EVAL-008 idempotency) */
  appliedAtIso: string | null;
}

/** recitation_sessions row (Section 11.2 + 11.4) */
export interface RecitationSession {
  sessionUuid: string;
  riwayaId: RiwayaId;
  mode: 'SELF' | 'AUTO';
  engineVersion: string;
  status: SessionStatus;
  startedAtIso: string;
  startedLocalDate: LocalDateStr;
  endedAtIso: string | null;
  appliedAtIso: string | null;
  durationSec: number;
  targetKeys: AyahKey[];
  isNewOnly: boolean;
  isRecoveryClosure: boolean;
  confirmedErrorCount: number;
  pendingCount: number;
}

/** review_history row (Section 11.2 + q-02 + q-13) */
export interface ReviewHistoryEntry {
  id: string;
  sessionUuid: string;
  key: AyahKey;
  reviewLocalDate: LocalDateStr;
  evaluatedAtIso: string;
  outcome: ReviewOutcome;
  confirmedErrors: number;
  pendingCount: number;
  highestHint: HintLevel;
  stateBefore: ReviewState | null;
  stateAfter: ReviewState | null;
  adaptationLevelApplied: AdaptationLevel;
  adaptationReason: string;
  decisionNote: string;
  isLateResolutionRecord: boolean;
  originalHistoryId: string | null;
}

/** adaptation_state singleton (Section 11.2 + q-12) */
export interface AdaptationState {
  riwayaId: RiwayaId;
  level: AdaptationLevel;
  reason: string;
  liftProgressSteps: number; // 0..1 when lifting C -> B -> A
  causingKeys: AyahKey[];
  updatedLocalDate: LocalDateStr;
}

/** daily_stats row (Section 11.2 + 8.4) */
export interface DailyStats {
  riwayaId: RiwayaId;
  date: LocalDateStr;
  learningMinutes: number;
  newAyahsCount: number;
  reviewedAyahsCount: number;
  sessionsCount: number;
  isRestDay: boolean;
  isCompletedDay: boolean;
}

/** user_corrections row (Section 8.5 + q-13) */
export interface UserCorrection {
  id: string;
  key: AyahKey;
  engineResult: string;
  userCorrection: string;
  confidence: number | null;
  differenceType: string;
  createdAtIso: string;
}

export interface LearningDayChange {
  effectiveFrom: LocalDateStr;
  /** 0=Sunday .. 6=Saturday */
  restWeekdays: number[];
}

export interface UserSettings {
  activeRiwaya: RiwayaId; // Always 'hafs' in v1.8
  sessionDurationMinutes: 20 | 30 | 45 | 60;
  plannedNewAyahsPerDay: number;
  secPerWord: number; // Calibrated from actual sessions; starts at ~2 min/page (~130 words => ~0.92s)
  restWeekdays: number[]; // e.g., [5] for Friday review-only/rest
  learningDayHistory: LearningDayChange[];
  pendingRetentionDays: number; // Default 30
  theme: 'light' | 'dark';
  recitationMode: 'SELF'; // Default & only approved mode in v1.8 until 9.7 passes
  fridayReviewOnly: boolean;
  monthEndReviewOnly: boolean;
  learningPath: 'START_ZERO' | 'GRADUAL' | 'SELECTED_SURAHS' | 'GRADUAL_KHATMA';
  reciterId?: string;
  selectedSurahs?: number[];
  tafsirFontSize?: 'sm' | 'md' | 'lg';
  goalTitle?: string;
  goalTargetAyahs?: number;
  goalTargetDate?: string;
}

export interface SyntheticAyahUnit {
  key: AyahKey;
  surahLabelAr: string;
  pageNumber: number;
  lineNumber: number;
  wordTokens: string[]; // Strictly non-Quranic synthetic tokens unless user imports a licensed file
  topicLabelAr: string;
  keywordToken: string;
  briefMeaningNoteAr: string;
  isImportedText: boolean;
}

export interface ImportedContentMeta {
  fileName: string;
  sha256: string;
  surahCount: number;
  ayahCount: number;
  importedAtIso: string;
  sourceLabel: string;
  verifiedHafsCounts: boolean;
}

/** daily_plans row (Section 6.5 rule 3 & 11.2) */
export interface DailyPlanRecord {
  riwayaId: RiwayaId;
  date: LocalDateStr;
  plannedKeys: AyahKey[];
  plannedCount: number;
  createdAtIso: string;
}

export interface SanadAppState {
  schemaVersion: number;
  settings: UserSettings;
  progress: Record<string, ReviewState>; // keyed by ayahKeyToString
  sessions: RecitationSession[];
  sessionItems: SessionItem[];
  errors: RecitationError[];
  history: ReviewHistoryEntry[];
  adaptation: AdaptationState;
  dailyStats: Record<string, DailyStats>; // keyed by `${riwayaId}:${date}`
  dailyPlans?: Record<string, DailyPlanRecord>; // keyed by `${riwayaId}:${date}`
  corrections: UserCorrection[];
  importedMeta: ImportedContentMeta | null;
  importedAyahTexts: Record<string, string>; // keyed by `${surah}:${ayah}` (stored locally only)
}

export const RIWAYAT_REGISTRY: RiwayaDescriptor[] = [
  {
    id: 'hafs',
    arabicName: 'حفص عن عاصم',
    englishName: 'Hafs an Asim',
    status: 'ACTIVE',
    layoutVersion: 'hafs-visual-v1',
    sourceId: 'tanzil-hafs-local-bundle',
    contentVersion: 'sha256-99770ce16dd1',
    note: 'الرواية الوحيدة المفعّلة في الإصدار الأول 1.8 (مدمجة محلياً للاستخدام الشخصي).',
  },
  {
    id: 'warsh',
    arabicName: 'ورش عن نافع',
    englishName: 'Warsh an Nafi',
    status: 'PREPARING',
    layoutVersion: 'pending-independent-package',
    sourceId: 'unlicensed-pending',
    contentVersion: '0.0.0',
    note: 'مؤجلة إلى ما بعد الإطلاق الأول وتتطلب حزمة مستقلة ومراجعة مختص في القراءات (القسم 15.1).',
  },
];

export const MANDATORY_RECITATION_DISCLAIMER_AR =
  'هذا الإصدار لا يقيّم الحركات أو أحكام التجويد، ولا تمثل نتيجة التسميع الآلي حكماً بصحة التلاوة كاملة. يُرجى مراجعة النص والاستعانة بمعلم مؤهل عند الحاجة.';
