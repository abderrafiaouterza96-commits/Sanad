/**
 * SANAD v1.8 — Strictly Synthetic Non-Quranic Structural Dataset & Governance Registers
 * Complies with Strict Protocol Rule 1:
 * NO Quranic text is written in code, comments, or tests. Tokens are labeled كلمة_1, كلمة_2, etc.
 * Real Hafs text can be imported locally by the user via the JSON/TXT Importer (offline only).
 */

import {
  AdaptationLevel,
  ayahKeyToString,
  type DailyStats,
  HintLevel,
  MasteryLevel,
  type RecitationError,
  type RecitationSession,
  ReviewOutcome,
  type ReviewHistoryEntry,
  type ReviewState,
  type SanadAppState,
  SessionStatus,
  type SyntheticAyahUnit,
  type UserSettings,
} from './types';
import { addDays, todayLocalDate } from './dateUtils';

export interface SurahMetaDemo {
  number: number;
  labelAr: string;
  ayahCount: number;
  juz: number;
  topicAr: string;
}

/** Structural index demo (Hafs unit numbers & word-slot scaffolding, zero Quran text) */
export const DEMO_SECTIONS: SurahMetaDemo[] = [
  { number: 1, labelAr: 'المقطع ١ · نموذج تخطيطي', ayahCount: 7, juz: 1, topicAr: 'وحدة افتتاحية تأسيسية' },
  { number: 2, labelAr: 'المقطع ٢ · نموذج تخطيطي', ayahCount: 10, juz: 1, topicAr: 'وحدة الصفات والمنهج' },
  { number: 78, labelAr: 'المقطع ٧٨ · نموذج تخطيطي', ayahCount: 8, juz: 30, topicAr: 'وحدة المشاهد والتذكير' },
  { number: 112, labelAr: 'المقطع ١١٢ · نموذج تخطيطي', ayahCount: 4, juz: 30, topicAr: 'وحدة ختامية موجزة' },
];

export function buildSyntheticUnits(
  importedTexts: Record<string, string> = {}
): SyntheticAyahUnit[] {
  const units: SyntheticAyahUnit[] = [];
  let page = 1;
  let line = 1;

  for (const sec of DEMO_SECTIONS) {
    for (let ayah = 1; ayah <= sec.ayahCount; ayah++) {
      const imported = importedTexts[`${sec.number}:${ayah}`];
      const baseWordCount = sec.number === 112 ? 4 : sec.number === 1 ? 5 + (ayah % 4) : 7 + (ayah % 6);
      const tokens = imported
        ? imported.trim().split(/\s+/)
        : Array.from({ length: baseWordCount }, (_, i) => `كلمة_${ayah}_${i + 1}`);

      units.push({
        key: { riwayaId: 'hafs', surahNumber: sec.number, ayahNumber: ayah },
        surahLabelAr: sec.labelAr,
        pageNumber: page,
        lineNumber: line,
        wordTokens: tokens,
        topicLabelAr: sec.topicAr,
        keywordToken: tokens[Math.min(1, tokens.length - 1)] ?? 'مفتاح_١',
        briefMeaningNoteAr: imported
          ? 'نص مستورد محلياً من ملف المستخدم. لعرض التفسير يلزم استيراد «المختصر» المرخص.'
          : 'بيان توضيحي اصطناعي — يُستبدل ببيانات «المختصر في التفسير» بعد اجتياز بوابة الترخيص (3.2 / 15.1).',
        isImportedText: Boolean(imported),
      });

      line++;
      if (line > 6) {
        line = 1;
        page++;
      }
    }
  }
  return units;
}

export function createInitialSettings(): UserSettings {
  return {
    activeRiwaya: 'hafs',
    sessionDurationMinutes: 30,
    plannedNewAyahsPerDay: 5,
    secPerWord: 120 / 130,
    restWeekdays: [5], // Friday default rest / review day
    learningDayHistory: [{ effectiveFrom: '2026-01-01', restWeekdays: [5] }],
    pendingRetentionDays: 30,
    theme: 'light',
    recitationMode: 'SELF',
    fridayReviewOnly: true,
    monthEndReviewOnly: false,
    learningPath: 'START_ZERO',
    reciterId: 'alafasy',
    selectedSurahs: [1, 112, 113, 114],
    tafsirFontSize: 'md',
    goalTitle: 'إتقان جزء عمّ',
    goalTargetAyahs: 564,
    goalTargetDate: '',
  };
}

/**
 * Clean personal-use initial state (no fake demo progress or errors).
 */
export function createCleanPersonalAppState(now: Date = new Date()): SanadAppState {
  const today = todayLocalDate(now);
  return {
    schemaVersion: 1,
    settings: createInitialSettings(),
    progress: {},
    sessions: [],
    sessionItems: [],
    errors: [],
    history: [],
    adaptation: {
      riwayaId: 'hafs',
      level: AdaptationLevel.A,
      reason: 'بداية جديدة — استقرار في المستوى أ',
      liftProgressSteps: 0,
      causingKeys: [],
      updatedLocalDate: today,
    },
    dailyStats: {},
    dailyPlans: {},
    corrections: [],
    importedMeta: null,
    importedAyahTexts: {},
  };
}

export function createInitialAppState(now: Date = new Date()): SanadAppState {
  const today = todayLocalDate(now);
  const progress: Record<string, ReviewState> = {};

  const seed = (
    surah: number,
    ayah: number,
    level: MasteryLevel,
    intervalDays: number,
    dueOffset: number,
    lastOffset: number,
    wordCount: number,
    opts?: Partial<ReviewState>
  ) => {
    const key = { riwayaId: 'hafs' as const, surahNumber: surah, ayahNumber: ayah };
    progress[ayahKeyToString(key)] = {
      key,
      level,
      intervalDays,
      dueDate: addDays(today, dueOffset),
      lastReviewDate: addDays(today, lastOffset),
      lastEvaluatedAtIso: `${addDays(today, lastOffset)}T08:00:00.000Z`,
      consecutiveConsolidations: opts?.consecutiveConsolidations ?? 0,
      weakExitSuccesses: opts?.weakExitSuccesses ?? 0,
      totalConfirmedErrors: opts?.totalConfirmedErrors ?? 0,
      memorizedDate: addDays(today, -35),
      wordCount,
      lastOutcome: opts?.lastOutcome ?? ReviewOutcome.SUCCESS,
      sourceId: 'synthetic-demo-hafs',
      contentVersion: 'demo-1.8.0',
    };
  };

  // Section 1: mastered & strong examples
  seed(1, 1, MasteryLevel.MASTERED, 30, 8, -22, 6);
  seed(1, 2, MasteryLevel.MASTERED, 30, 5, -25, 7);
  seed(1, 3, MasteryLevel.GOOD, 14, 0, -14, 5);
  seed(1, 4, MasteryLevel.INTERMEDIATE, 14, -4, -18, 6);
  seed(1, 5, MasteryLevel.INTERMEDIATE, 7, -3, -10, 7, { consecutiveConsolidations: 1 });
  seed(1, 6, MasteryLevel.WEAK, 1, -1, -2, 8, { totalConfirmedErrors: 3, lastOutcome: ReviewOutcome.FAILED });
  seed(1, 7, MasteryLevel.LEARNING, 3, 0, -3, 9);

  // Section 2: mixed due queue showing weak, overdue ratios, and fresh items
  seed(2, 1, MasteryLevel.INTERMEDIATE, 7, -5, -12, 8);
  seed(2, 2, MasteryLevel.LEARNING, 3, -3, -6, 9);
  seed(2, 3, MasteryLevel.WEAK, 3, 0, -3, 10, { weakExitSuccesses: 1, totalConfirmedErrors: 2 });
  seed(2, 4, MasteryLevel.NEW, 1, 0, -1, 11, { lastOutcome: null });
  seed(2, 5, MasteryLevel.GOOD, 30, 12, -18, 8);

  // Section 78: unstarted/new mix (leaving 78:3..8 unstarted for heatmap clarity!)
  seed(78, 1, MasteryLevel.MASTERED, 30, 11, -19, 8);
  seed(78, 2, MasteryLevel.LEARNING, 1, -1, -2, 9);

  // Section 112: mastered short unit
  seed(112, 1, MasteryLevel.MASTERED, 30, 15, -15, 4);
  seed(112, 2, MasteryLevel.MASTERED, 30, 14, -16, 4);
  seed(112, 3, MasteryLevel.GOOD, 14, -2, -16, 5);
  seed(112, 4, MasteryLevel.INTERMEDIATE, 7, 1, -6, 5);

  const histId = 'hist-seed-pending-1';
  const pendingTargetKey = { riwayaId: 'hafs' as const, surahNumber: 2, ayahNumber: 1 };
  const stateBeforePending: ReviewState = {
    ...progress[ayahKeyToString(pendingTargetKey)],
    intervalDays: 7,
    dueDate: addDays(today, -5),
    lastOutcome: ReviewOutcome.SUCCESS,
  };

  const history: ReviewHistoryEntry[] = [
    {
      id: histId,
      sessionUuid: 'session-seed-001',
      key: pendingTargetKey,
      reviewLocalDate: addDays(today, -2),
      evaluatedAtIso: `${addDays(today, -2)}T09:15:00.000Z`,
      outcome: ReviewOutcome.CONSOLIDATE,
      confirmedErrors: 1,
      pendingCount: 1,
      highestHint: HintLevel.NONE,
      stateBefore: stateBeforePending,
      stateAfter: progress[ayahKeyToString(pendingTargetKey)],
      adaptationLevelApplied: AdaptationLevel.A,
      adaptationReason: 'استقرار في المستوى أ مع وجود موضع معلّق واحد للمراجعة لاحقاً',
      decisionNote: 'حفظ خطأ مؤكد واحد وموضع معلّق غير محسوم (مثال حي للحسم المتأخر)',
      isLateResolutionRecord: false,
      originalHistoryId: null,
    },
  ];

  // Seed 2 pending items to show the pending review flow safely (below the 5-item gentle notice threshold)
  const errors: RecitationError[] = [
    {
      id: 'err-seed-pending-1',
      sessionUuid: 'session-seed-001',
      key: pendingTargetKey,
      wordPosition: 3,
      errorType: 'UNCLEAR',
      expectedToken: 'كلمة_1_3',
      recognizedToken: 'كلمة_بديلة_غير_واضحة',
      confidence: 0.42,
      decision: 'UNDECIDED',
      createdAtIso: `${addDays(today, -2)}T09:15:00.000Z`,
      createdLocalDate: addDays(today, -2),
      decidedAtIso: null,
      decidedLocalDate: null,
      reviewHistoryId: histId,
      appliedAtIso: null,
    },
    {
      id: 'err-seed-pending-2',
      sessionUuid: 'session-seed-001',
      key: { riwayaId: 'hafs', surahNumber: 1, ayahNumber: 6 },
      wordPosition: 2,
      errorType: 'SUBSTITUTION',
      expectedToken: 'كلمة_6_2',
      recognizedToken: 'كلمة_مشتبهة_2',
      confidence: 0.56,
      decision: 'UNDECIDED',
      createdAtIso: `${addDays(today, -1)}T18:20:00.000Z`,
      createdLocalDate: addDays(today, -1),
      decidedAtIso: null,
      decidedLocalDate: null,
      reviewHistoryId: null,
      appliedAtIso: null,
    },
  ];

  const sessions: RecitationSession[] = [
    {
      sessionUuid: 'session-seed-001',
      riwayaId: 'hafs',
      mode: 'SELF',
      engineVersion: 'self-recitation-1.8',
      status: SessionStatus.COMPLETED_WITH_PENDING,
      startedAtIso: `${addDays(today, -2)}T09:00:00.000Z`,
      startedLocalDate: addDays(today, -2),
      endedAtIso: `${addDays(today, -2)}T09:22:00.000Z`,
      appliedAtIso: `${addDays(today, -2)}T09:22:00.000Z`,
      durationSec: 1320,
      targetKeys: [pendingTargetKey, { riwayaId: 'hafs', surahNumber: 1, ayahNumber: 6 }],
      isNewOnly: false,
      isRecoveryClosure: false,
      confirmedErrorCount: 1,
      pendingCount: 2,
    },
  ];

  const dailyStats: Record<string, DailyStats> = {};
  for (let i = 1; i <= 7; i++) {
    const d = addDays(today, -i);
    const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
    const isRest = wd === 5;
    dailyStats[`hafs:${d}`] = {
      riwayaId: 'hafs',
      date: d,
      learningMinutes: isRest ? 0 : 20 + ((i * 5) % 15),
      newAyahsCount: isRest ? 0 : (i % 3) + 1,
      reviewedAyahsCount: isRest ? 0 : 4 + (i % 5),
      sessionsCount: isRest ? 0 : 1,
      isRestDay: isRest,
      isCompletedDay: !isRest,
    };
  }

  return {
    schemaVersion: 1,
    settings: createInitialSettings(),
    progress,
    sessions,
    sessionItems: [],
    errors,
    history,
    adaptation: {
      riwayaId: 'hafs',
      level: AdaptationLevel.A,
      reason: 'استقرار في المستوى أ — لم تُسجل أخطاء أو انقطاعات تستوجب التقليص',
      liftProgressSteps: 0,
      causingKeys: [],
      updatedLocalDate: today,
    },
    dailyStats,
    corrections: [],
    importedMeta: null,
    importedAyahTexts: {},
  };
}

export interface LicensingRow {
  sourceId: string;
  name: string;
  type: string;
  owner: string;
  license: string;
  commercialUse: string;
  offlineStorage: string;
  status: 'APPROVED' | 'APPROVED WITH CONDITIONS' | 'PENDING REVIEW' | 'PERMISSION REQUIRED' | 'REJECTED';
  note: string;
}

export const LICENSING_REGISTER: LicensingRow[] = [
  {
    sourceId: 'TXT-HAFS-01',
    name: 'نص حفص عن عاصم (حزمة محلية)',
    type: 'نص قرآني',
    owner: 'api.alquran.cloud (مشتق من Tanzil)',
    license: 'استخدام شخصي فقط — يتطلب إذن مجمع الملك فهد للنشر العام',
    commercialUse: 'غير معتمد للتوزيع التجاري',
    offlineStorage: 'مدمج محلياً (SHA-256 موثق)',
    status: 'PERMISSION REQUIRED',
    note: 'البوابة قبل الإطلاق التجاري (15.1). مدمج حالياً للاستخدام الشخصي فقط مع إمكانية استيراد نسخة رسمية.',
  },
  {
    sourceId: 'TAF-MUKH-01',
    name: 'التفسير الميسّر (بديل مؤقت عن المختصر)',
    type: 'تفسير',
    owner: 'مجمع الملك فهد / api.alquran.cloud',
    license: 'استخدام شخصي فقط — يتطلب إذن المختصر للتوزيع',
    commercialUse: 'غير معتمد للتوزيع التجاري',
    offlineStorage: 'مدمج محلياً (SHA-256 موثق)',
    status: 'PERMISSION REQUIRED',
    note: 'الوثيقة المرجعية تطلب «المختصر في التفسير» للإصدار التجاري (3.2).',
  },
  {
    sourceId: 'FONT-AMIRI-01',
    name: 'خط Amiri العربي',
    type: 'خط',
    owner: 'Alif Type / خالد حسني',
    license: 'SIL Open Font License 1.1',
    commercialUse: 'مسموح',
    offlineStorage: 'مسموح',
    status: 'APPROVED WITH CONDITIONS',
    note: 'الاحتفاظ بملف الترخيص والنسبة (م-4.1).',
  },
  {
    sourceId: 'ASR-SHERPA-01',
    name: 'محرك sherpa-onnx',
    type: 'مكتبة / محرك صوت',
    owner: 'k2-fsa',
    license: 'Apache License 2.0',
    commercialUse: 'مسموح',
    offlineStorage: 'مسموح',
    status: 'APPROVED WITH CONDITIONS',
    note: 'يُعتمد المحرك منفصلاً عن ترخيص النموذج الصوتي واختبارات القبول 9.7.',
  },
  {
    sourceId: 'AUD-REC-01',
    name: 'التسجيلات الصوتية المحلية (حفص)',
    type: 'صوت',
    owner: 'القارئ / جهة الإنتاج',
    license: 'إذن مكتوب مطلوب',
    commercialUse: 'غير معتمد بعد',
    offlineStorage: 'غير معتمد بعد',
    status: 'PERMISSION REQUIRED',
    note: 'البوابة قبل المرحلة الثانية — لا تُدمج أي تلاوة دون إذن مكتوب (م-6).',
  },
  {
    sourceId: 'CORP-QAC-01',
    name: 'Quranic Arabic Corpus',
    type: 'تحليل لغوي',
    owner: 'جامعة ليدز',
    license: 'GPL',
    commercialUse: 'يتطلب مراجعة قانونية',
    offlineStorage: 'مؤجل',
    status: 'PENDING REVIEW',
    note: 'مؤجل لتفادي التزامات GPL في التطبيق التجاري (م-2.3).',
  },
  {
    sourceId: 'LIB-WEB-01',
    name: 'React / TypeScript / Tailwind CSS',
    type: 'مكتبات واجهة',
    owner: 'Meta / Microsoft / Tailwind Labs',
    license: 'MIT / Apache 2.0',
    commercialUse: 'مسموح',
    offlineStorage: 'مسموح',
    status: 'APPROVED',
    note: 'مستخدمة في هذا النموذج الهندسي التفاعلي.',
  },
];

export interface RoadmapTask {
  id: string;
  phase: string;
  title: string;
  refs: string;
  status: 'DONE_ENGINE' | 'IN_PROGRESS' | 'PENDING_LICENSE' | 'PLANNED';
}

export const ROADMAP_TASKS: RoadmapTask[] = [
  { id: 'T01', phase: 'المرحلة ٠', title: 'تجهيز بيئة العمل والمستودع', refs: '10.1، 14', status: 'DONE_ENGINE' },
  { id: 'T02', phase: 'المرحلة ٠', title: 'ملفات الحوكمة وسجل التراخيص 1.8', refs: '18، 20، م-10', status: 'DONE_ENGINE' },
  { id: 'T03', phase: 'المرحلة ٠', title: 'حسم القرارات المفتوحة (ق-01 إلى ق-22)', refs: 'ث-01 إلى ث-19', status: 'DONE_ENGINE' },
  { id: 'T05', phase: 'المرحلة ٠', title: 'الأنواع الأساسية والمفتاح المركب AyahKey', refs: '7.1–7.3، 11.3', status: 'DONE_ENGINE' },
  { id: 'T06', phase: 'المرحلة ٠', title: 'النتيجة وانتقال الإتقان (REV/HINT)', refs: '7.3، الملحق ت', status: 'DONE_ENGINE' },
  { id: 'T07', phase: 'المرحلة ٠', title: 'الفواصل والمواعيد والعدّادات (INT/WEAK/TIME/ADD)', refs: '7.3، 7.5', status: 'DONE_ENGINE' },
  { id: 'T08', phase: 'المرحلة ٠', title: 'ترتيب التراكم والحسم المتأخر (QUE/EVAL/LATE)', refs: '7.3، ق-02، ق-04', status: 'DONE_ENGINE' },
  { id: 'T09', phase: 'المرحلة ٠', title: 'مخطط الجلسة والعبء (LOAD/DEC)', refs: '6.5، ق-05', status: 'DONE_ENGINE' },
  { id: 'T10', phase: 'المرحلة ٠', title: 'التكيف مع الأخطاء والانقطاع (ADAPT)', refs: '7.4، ق-03، ق-06', status: 'DONE_ENGINE' },
  { id: 'T12', phase: 'المرحلة ٠', title: 'الحفظ التدريجي والمعلّقات (SES/PEND)', refs: '11.4', status: 'DONE_ENGINE' },
  { id: 'T13', phase: 'المرحلة ٠', title: 'استيراد المحتوى والتحقق بـ SHA-256', refs: '3.1، 11.1، 16', status: 'PENDING_LICENSE' },
  { id: 'T14', phase: 'المرحلة ٠', title: 'تصميم وتنفيذ النسخ المشفّر .sanadbackup', refs: '13.1، 13.2', status: 'DONE_ENGINE' },
  { id: 'T17', phase: 'المرحلة ١', title: 'صفحة المصحف البصري ثابتة الإحداثيات', refs: '4.3، 4.3.1', status: 'PENDING_LICENSE' },
  { id: 'T19', phase: 'المرحلة ١', title: 'التفسير (المختصر) مفصولاً عن النص', refs: '3.2', status: 'PENDING_LICENSE' },
  { id: 'T22', phase: 'المرحلة ٢', title: 'الإخفاء التدريجي ٣٠٪ / ٦٠٪ / ١٠٠٪', refs: '4.3', status: 'DONE_ENGINE' },
  { id: 'T25', phase: 'المرحلة ٢', title: 'التسميع الذاتي والتلميحات الأربعة', refs: '4.6، 9.5، 9.7', status: 'DONE_ENGINE' },
  { id: 'T27', phase: 'المرحلة ٢', title: 'دورة الورد اليومي الكاملة', refs: '5، 6.5', status: 'DONE_ENGINE' },
  { id: 'T28', phase: 'المرحلة ٣', title: 'شاشة المراجعة والمواضع المعلّقة', refs: '7.3', status: 'DONE_ENGINE' },
  { id: 'T30', phase: 'المرحلة ٣', title: 'لوحة التحكم وخريطة الإتقان', refs: '8.1، 8.2', status: 'DONE_ENGINE' },
  { id: 'T31', phase: 'المرحلة ٣', title: 'سلسلة الإنجاز واحترام يوم الراحة', refs: '8.4', status: 'DONE_ENGINE' },
  { id: 'T33', phase: 'المرحلة ٤', title: 'عينة الصوت وتقييم المحركات (حفص فقط)', refs: '9.1–9.7', status: 'PLANNED' },
  { id: 'T38', phase: 'المرحلة ٥', title: 'مختبر المتشابهات والويدجت', refs: '8.3، 8.6', status: 'PLANNED' },
  { id: 'T40', phase: 'المرحلة ٥', title: 'واجهة النسخ المشفّر والاستعادة (SEC)', refs: '13.2', status: 'DONE_ENGINE' },
  { id: 'T46', phase: 'المرحلة ٦', title: 'الإطلاق الأول بحفص عن عاصم', refs: '15.1، 17', status: 'PLANNED' },
];
