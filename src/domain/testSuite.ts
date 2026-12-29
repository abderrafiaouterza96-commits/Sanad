/**
 * SANAD v1.8 — Executable Appendix ت Test Suite (All 112 Cases)
 * 86 Core Cases + 12 Infrastructure/Security Cases + 14 Added Decision Cases = 112.
 * Runs directly against the live pure TypeScript SANAD domain engine!
 */

import {
  AdaptationLevel,
  HintLevel,
  MasteryLevel,
  ReviewOutcome,
  SessionStatus,
  type ReviewState,
  type AdaptationState,
  type ReviewHistoryEntry,
  type RecitationError,
} from './types';
import { addDays, shiftOffRestDay } from './dateUtils';
import {
  applyReview,
  createFirstMemorizationState,
  evaluateOutcome,
  resolveLateError,
  sortDueQueue,
  maxHint,
} from './spacedRepetition';
import {
  applyHalfReduction,
  planDailySession,
  updateAdaptationState,
} from './adaptation';
import {
  exportEncryptedBackup,
  importEncryptedBackup,
} from './backupCrypto';
import {
  purgeAllPendingErrorsManually,
  purgeExpiredPendingErrors,
  recoverOpenSessions,
} from './storage';
import { runAtomicStateTransaction } from './indexedDb';
import { createInitialAppState } from './syntheticData';

export type TestGroup =
  | 'REV'
  | 'INT'
  | 'WEAK'
  | 'HINT'
  | 'TIME'
  | 'QUE'
  | 'EVAL'
  | 'ADD'
  | 'DEC'
  | 'INC'
  | 'LOAD'
  | 'SES'
  | 'PEND'
  | 'SEC'
  | 'NEW'
  | 'LATE'
  | 'ADAPT'
  | 'DATE';

export interface TestResult {
  id: string;
  group: TestGroup;
  titleAr: string;
  expectedAr: string;
  actualAr: string;
  passed: boolean;
}

const D = '2026-06-01'; // Neutral baseline date

function mkState(
  level: MasteryLevel,
  intervalDays: number,
  overrides?: Partial<ReviewState>
): ReviewState {
  return {
    key: { riwayaId: 'hafs', surahNumber: 2, ayahNumber: 1 },
    level,
    intervalDays,
    dueDate: D,
    lastReviewDate: addDays(D, -intervalDays),
    lastEvaluatedAtIso: `${addDays(D, -intervalDays)}T10:00:00.000Z`,
    consecutiveConsolidations: 0,
    weakExitSuccesses: 0,
    totalConfirmedErrors: 0,
    memorizedDate: addDays(D, -40),
    wordCount: 10,
    lastOutcome: ReviewOutcome.SUCCESS,
    sourceId: 'test-synthetic',
    contentVersion: 'test-1',
    ...overrides,
  };
}

function mkAdapt(level: AdaptationLevel): AdaptationState {
  return {
    riwayaId: 'hafs',
    level,
    reason: 'test',
    liftProgressSteps: level === AdaptationLevel.B ? 1 : 0,
    causingKeys: [],
    updatedLocalDate: D,
  };
}

function fmt(s: ReviewState): string {
  return `${s.level} · فاصل ${s.intervalDays} · ${s.dueDate}`;
}

export async function runAllSanadTests(): Promise<TestResult[]> {
  const results: TestResult[] = [];
  const push = (
    id: string,
    group: TestGroup,
    titleAr: string,
    expectedAr: string,
    actualAr: string,
    passed: boolean
  ) => {
    results.push({ id, group, titleAr, expectedAr, actualAr, passed });
  };

  // --- REV-001..018 (18) ---
  const revCases: Array<{
    id: string;
    init: ReviewState;
    errs: number;
    expLevel: MasteryLevel;
    expInt: number;
    expDue: string;
    title: string;
  }> = [
    { id: 'REV-001', init: mkState(MasteryLevel.NEW, 1), errs: 0, expLevel: MasteryLevel.LEARNING, expInt: 3, expDue: addDays(D, 3), title: 'جديد ← ناجحة' },
    { id: 'REV-002', init: mkState(MasteryLevel.NEW, 1), errs: 1, expLevel: MasteryLevel.LEARNING, expInt: 1, expDue: addDays(D, 1), title: 'جديد ← خطأ واحد' },
    { id: 'REV-003', init: mkState(MasteryLevel.NEW, 1), errs: 2, expLevel: MasteryLevel.WEAK, expInt: 1, expDue: addDays(D, 1), title: 'جديد ← خطآن' },
    { id: 'REV-004', init: mkState(MasteryLevel.LEARNING, 3), errs: 0, expLevel: MasteryLevel.INTERMEDIATE, expInt: 7, expDue: addDays(D, 7), title: 'قيد التعلم (3) ← ناجحة' },
    { id: 'REV-005', init: mkState(MasteryLevel.LEARNING, 3), errs: 1, expLevel: MasteryLevel.LEARNING, expInt: 1, expDue: addDays(D, 1), title: 'قيد التعلم (3) ← خطأ واحد' },
    { id: 'REV-006', init: mkState(MasteryLevel.LEARNING, 3), errs: 2, expLevel: MasteryLevel.WEAK, expInt: 1, expDue: addDays(D, 1), title: 'قيد التعلم (3) ← خطآن' },
    { id: 'REV-007', init: mkState(MasteryLevel.INTERMEDIATE, 14), errs: 0, expLevel: MasteryLevel.GOOD, expInt: 30, expDue: addDays(D, 30), title: 'متوسط (14) ← ناجحة' },
    { id: 'REV-008', init: mkState(MasteryLevel.INTERMEDIATE, 14), errs: 1, expLevel: MasteryLevel.INTERMEDIATE, expInt: 7, expDue: addDays(D, 7), title: 'متوسط (14) ← خطأ واحد' },
    { id: 'REV-009', init: mkState(MasteryLevel.INTERMEDIATE, 14), errs: 2, expLevel: MasteryLevel.WEAK, expInt: 1, expDue: addDays(D, 1), title: 'متوسط (14) ← خطآن' },
    { id: 'REV-010', init: mkState(MasteryLevel.GOOD, 30), errs: 0, expLevel: MasteryLevel.MASTERED, expInt: 30, expDue: addDays(D, 30), title: 'جيد (30) ← ناجحة' },
    { id: 'REV-011', init: mkState(MasteryLevel.GOOD, 30), errs: 1, expLevel: MasteryLevel.INTERMEDIATE, expInt: 14, expDue: addDays(D, 14), title: 'جيد (30) ← خطأ واحد' },
    { id: 'REV-012', init: mkState(MasteryLevel.GOOD, 30), errs: 2, expLevel: MasteryLevel.WEAK, expInt: 1, expDue: addDays(D, 1), title: 'جيد (30) ← خطآن' },
    { id: 'REV-013', init: mkState(MasteryLevel.MASTERED, 30), errs: 0, expLevel: MasteryLevel.MASTERED, expInt: 30, expDue: addDays(D, 30), title: 'متقن (30) ← ناجحة' },
    { id: 'REV-014', init: mkState(MasteryLevel.MASTERED, 30), errs: 1, expLevel: MasteryLevel.GOOD, expInt: 14, expDue: addDays(D, 14), title: 'متقن (30) ← خطأ واحد' },
    { id: 'REV-015', init: mkState(MasteryLevel.MASTERED, 30), errs: 2, expLevel: MasteryLevel.WEAK, expInt: 1, expDue: addDays(D, 1), title: 'متقن (30) ← خطآن' },
    { id: 'REV-016', init: mkState(MasteryLevel.WEAK, 3, { weakExitSuccesses: 1 }), errs: 0, expLevel: MasteryLevel.INTERMEDIATE, expInt: 7, expDue: addDays(D, 7), title: 'ضعيف (نجاح سابق) ← ناجحة' },
    { id: 'REV-017', init: mkState(MasteryLevel.WEAK, 3, { weakExitSuccesses: 1 }), errs: 1, expLevel: MasteryLevel.WEAK, expInt: 1, expDue: addDays(D, 1), title: 'ضعيف (نجاح سابق) ← خطأ واحد' },
    { id: 'REV-018', init: mkState(MasteryLevel.WEAK, 3, { weakExitSuccesses: 1 }), errs: 2, expLevel: MasteryLevel.WEAK, expInt: 1, expDue: addDays(D, 1), title: 'ضعيف (نجاح سابق) ← خطآن' },
  ];
  for (const c of revCases) {
    const r = applyReview({ state: c.init, confirmedErrors: c.errs, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    const ok = r.nextState.level === c.expLevel && r.nextState.intervalDays === c.expInt && r.nextState.dueDate === c.expDue;
    push(c.id, 'REV', c.title, `${c.expLevel} · فاصل ${c.expInt} · ${c.expDue}`, fmt(r.nextState), ok);
  }

  // --- INT-001..007 (7) ---
  {
    const r1 = applyReview({ state: mkState(MasteryLevel.LEARNING, 1), confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('INT-001', 'INT', 'فاصل 1 ← 3', 'LEARNING · 3', `${r1.nextState.level} · ${r1.nextState.intervalDays}`, r1.nextState.level === MasteryLevel.LEARNING && r1.nextState.intervalDays === 3);
    const r2 = applyReview({ state: mkState(MasteryLevel.LEARNING, 3), confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('INT-002', 'INT', 'فاصل 3 ← 7', 'INTERMEDIATE · 7', `${r2.nextState.level} · ${r2.nextState.intervalDays}`, r2.nextState.level === MasteryLevel.INTERMEDIATE && r2.nextState.intervalDays === 7);
    const r3 = applyReview({ state: mkState(MasteryLevel.INTERMEDIATE, 7), confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('INT-003', 'INT', 'فاصل 7 ← 14 (يبقى متوسط)', 'INTERMEDIATE · 14', `${r3.nextState.level} · ${r3.nextState.intervalDays}`, r3.nextState.level === MasteryLevel.INTERMEDIATE && r3.nextState.intervalDays === 14);
    const r4 = applyReview({ state: mkState(MasteryLevel.INTERMEDIATE, 14), confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('INT-004', 'INT', 'فاصل 14 ← 30 (جيد)', 'GOOD · 30', `${r4.nextState.level} · ${r4.nextState.intervalDays}`, r4.nextState.level === MasteryLevel.GOOD && r4.nextState.intervalDays === 30);
    const r5 = applyReview({ state: mkState(MasteryLevel.MASTERED, 30), confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('INT-005', 'INT', 'سقف الفاصل 30 لا يُتجاوز', 'MASTERED · 30', `${r5.nextState.level} · ${r5.nextState.intervalDays}`, r5.nextState.intervalDays === 30);
    const r6 = applyReview({ state: mkState(MasteryLevel.LEARNING, 1), confirmedErrors: 1, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('INT-006', 'INT', 'أدنى فاصل 1 عند التثبيت', 'LEARNING · 1', `${r6.nextState.level} · ${r6.nextState.intervalDays}`, r6.nextState.intervalDays === 1);
    const r7 = applyReview({ state: mkState(MasteryLevel.INTERMEDIATE, 7, { consecutiveConsolidations: 1 }), confirmedErrors: 1, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('INT-007', 'INT', 'تثبيتان متتاليان ← ضعيف', 'WEAK · 1', `${r7.nextState.level} · ${r7.nextState.intervalDays}`, r7.nextState.level === MasteryLevel.WEAK && r7.nextState.intervalDays === 1);
  }

  // --- WEAK-001..006 (6) ---
  {
    const w1 = applyReview({ state: mkState(MasteryLevel.WEAK, 1, { weakExitSuccesses: 0 }), confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('WEAK-001', 'WEAK', 'نجاح مستحق أول في ضعيف', 'WEAK · 3 · نجاح=1', `${w1.nextState.level} · ${w1.nextState.intervalDays} · ${w1.nextState.weakExitSuccesses}`, w1.nextState.level === MasteryLevel.WEAK && w1.nextState.intervalDays === 3 && w1.nextState.weakExitSuccesses === 1);
    const w2 = applyReview({ state: mkState(MasteryLevel.WEAK, 3, { weakExitSuccesses: 1 }), confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('WEAK-002', 'WEAK', 'نجاح مستحق ثانٍ يخرج من ضعيف', 'INTERMEDIATE · 7', `${w2.nextState.level} · ${w2.nextState.intervalDays}`, w2.nextState.level === MasteryLevel.INTERMEDIATE && w2.nextState.intervalDays === 7);
    const w3 = applyReview({ state: mkState(MasteryLevel.WEAK, 3, { weakExitSuccesses: 1 }), confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: addDays(D, -1) });
    push('WEAK-003', 'WEAK', 'مراجعة مبكرة ناجحة بلا أثر', 'WEAK · 3 · نجاح=1 · D', `${w3.nextState.level} · ${w3.nextState.intervalDays} · ${w3.nextState.weakExitSuccesses}`, w3.wasNoOp && w3.nextState.weakExitSuccesses === 1 && w3.nextState.dueDate === D);
    const earlyD = addDays(D, -1);
    const w4 = applyReview({ state: mkState(MasteryLevel.WEAK, 3, { weakExitSuccesses: 1 }), confirmedErrors: 1, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: earlyD });
    push('WEAK-004', 'WEAK', 'مراجعة مبكرة خاطئة تقطع التتابع', 'WEAK · 1 · d+1 · نجاح=0', `${w4.nextState.level} · ${w4.nextState.intervalDays} · ${w4.nextState.dueDate} · ${w4.nextState.weakExitSuccesses}`, w4.nextState.weakExitSuccesses === 0 && w4.nextState.dueDate === addDays(earlyD, 1));
    const w5 = applyReview({ state: w4.nextState, confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: w4.nextState.dueDate });
    push('WEAK-005', 'WEAK', 'لا خروج بنجاح واحد بعد انقطاع التتابع', 'WEAK · 3 · نجاح=1', `${w5.nextState.level} · ${w5.nextState.intervalDays} · ${w5.nextState.weakExitSuccesses}`, w5.nextState.level === MasteryLevel.WEAK && w5.nextState.weakExitSuccesses === 1);
    const w6a = applyReview({ state: mkState(MasteryLevel.WEAK, 1, { weakExitSuccesses: 0 }), confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: true, evaluatedLocalDate: D });
    const w6b = applyReview({ state: w6a.nextState, confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('WEAK-006', 'WEAK', 'غير المقيّمة لا تُحسب نجاحاً', 'WEAK · 3 · نجاح=1', `${w6b.nextState.level} · ${w6b.nextState.intervalDays} · ${w6b.nextState.weakExitSuccesses}`, w6b.nextState.level === MasteryLevel.WEAK && w6b.nextState.weakExitSuccesses === 1);
  }

  // --- HINT-001..007 (7) ---
  {
    const h1 = applyReview({ state: mkState(MasteryLevel.INTERMEDIATE, 7), confirmedErrors: 0, highestHint: HintLevel.TOPIC, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('HINT-001', 'HINT', 'تلميح الموضوع بلا أثر', 'INTERMEDIATE · 14', `${h1.nextState.level} · ${h1.nextState.intervalDays}`, h1.nextState.intervalDays === 14);
    const h2 = applyReview({ state: mkState(MasteryLevel.INTERMEDIATE, 7), confirmedErrors: 0, highestHint: HintLevel.KEYWORD, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('HINT-002', 'HINT', 'كلمة مفتاحية بلا أثر', 'INTERMEDIATE · 14', `${h2.nextState.level} · ${h2.nextState.intervalDays}`, h2.nextState.intervalDays === 14);
    const h3 = applyReview({ state: mkState(MasteryLevel.GOOD, 14), confirmedErrors: 0, highestHint: HintLevel.AYAH_START, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('HINT-003', 'HINT', 'بداية الآية ← تثبيت', 'INTERMEDIATE · 7', `${h3.nextState.level} · ${h3.nextState.intervalDays}`, h3.outcome === ReviewOutcome.CONSOLIDATE && h3.nextState.level === MasteryLevel.INTERMEDIATE && h3.nextState.intervalDays === 7);
    const h4 = applyReview({ state: mkState(MasteryLevel.GOOD, 14), confirmedErrors: 0, highestHint: HintLevel.FORGOTTEN_PART, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('HINT-004', 'HINT', 'الجزء المنسي ← تثبيت', 'INTERMEDIATE · 7', `${h4.nextState.level} · ${h4.nextState.intervalDays}`, h4.outcome === ReviewOutcome.CONSOLIDATE && h4.nextState.intervalDays === 7);
    const h5 = applyReview({ state: mkState(MasteryLevel.GOOD, 14), confirmedErrors: 0, highestHint: HintLevel.FULL_REVEAL, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('HINT-005', 'HINT', 'كشف النص كاملاً ← غير ناجحة', 'WEAK · 1', `${h5.nextState.level} · ${h5.nextState.intervalDays}`, h5.outcome === ReviewOutcome.FAILED && h5.nextState.level === MasteryLevel.WEAK && h5.nextState.intervalDays === 1);
    const h6 = applyReview({ state: mkState(MasteryLevel.GOOD, 14), confirmedErrors: 1, highestHint: HintLevel.AYAH_START, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('HINT-006', 'HINT', 'بداية الآية + خطأ واحد = خفض واحد', 'INTERMEDIATE · 7', `${h6.nextState.level} · ${h6.nextState.intervalDays}`, h6.outcome === ReviewOutcome.CONSOLIDATE && h6.nextState.intervalDays === 7);
    const h7 = applyReview({ state: mkState(MasteryLevel.GOOD, 14), confirmedErrors: 2, highestHint: HintLevel.AYAH_START, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('HINT-007', 'HINT', 'بداية الآية + خطآن = النتيجة الأشد', 'WEAK · 1', `${h7.nextState.level} · ${h7.nextState.intervalDays}`, h7.outcome === ReviewOutcome.FAILED && h7.nextState.level === MasteryLevel.WEAK);
  }

  // --- TIME-001..006 (6) ---
  {
    const t1 = applyReview({ state: mkState(MasteryLevel.INTERMEDIATE, 7), confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: addDays(D, -2) });
    push('TIME-001', 'TIME', 'نجاح مبكر في D-2 بلا أثر', `INTERMEDIATE · 7 · ${D}`, fmt(t1.nextState), t1.wasNoOp && t1.nextState.dueDate === D);
    const t2 = applyReview({ state: mkState(MasteryLevel.INTERMEDIATE, 7), confirmedErrors: 1, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: addDays(D, -2) });
    push('TIME-002', 'TIME', 'خطأ واحد مبكر في D-2', `INTERMEDIATE · 3 · ${addDays(D, 1)}`, fmt(t2.nextState), t2.nextState.intervalDays === 3 && t2.nextState.dueDate === addDays(D, 1));
    const t3 = applyReview({ state: mkState(MasteryLevel.INTERMEDIATE, 7), confirmedErrors: 2, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: addDays(D, -2) });
    push('TIME-003', 'TIME', 'خطآن مبكران في D-2', `WEAK · 1 · ${addDays(D, -1)}`, fmt(t3.nextState), t3.nextState.level === MasteryLevel.WEAK && t3.nextState.dueDate === addDays(D, -1));
    const t4 = applyReview({ state: mkState(MasteryLevel.INTERMEDIATE, 7), confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: addDays(D, 10) });
    push('TIME-004', 'TIME', 'نجاح متأخر في D+10', `INTERMEDIATE · 14 · ${addDays(D, 24)}`, fmt(t4.nextState), t4.nextState.intervalDays === 14 && t4.nextState.dueDate === addDays(D, 24));
    const t5 = applyReview({ state: mkState(MasteryLevel.GOOD, 14), confirmedErrors: 1, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: addDays(D, 5) });
    push('TIME-005', 'TIME', 'خطأ متأخر في D+5 بلا عقوبة إضافية', `INTERMEDIATE · 7 · ${addDays(D, 12)}`, fmt(t5.nextState), t5.nextState.level === MasteryLevel.INTERMEDIATE && t5.nextState.dueDate === addDays(D, 12));
    // 2026-06-05 is Friday (weekday 5)
    const shifted = shiftOffRestDay('2026-06-05', [5]);
    push('TIME-006', 'TIME', 'موعد في يوم راحة ينتقل لأول يوم تعلم', '2026-06-06', shifted, shifted === '2026-06-06');
  }

  // --- QUE-001..005 (5) ---
  {
    const q1 = sortDueQueue([
      mkState(MasteryLevel.INTERMEDIATE, 7, { dueDate: addDays(D, -10), key: { riwayaId: 'hafs', surahNumber: 2, ayahNumber: 2 } }),
      mkState(MasteryLevel.WEAK, 1, { dueDate: D, key: { riwayaId: 'hafs', surahNumber: 2, ayahNumber: 9 } }),
    ], D);
    push('QUE-001', 'QUE', 'الضعيف أولاً قبل المتأخر', 'WEAK أولاً', q1[0].level, q1[0].level === MasteryLevel.WEAK);

    const q2 = sortDueQueue([
      mkState(MasteryLevel.INTERMEDIATE, 14, { dueDate: addDays(D, -5), key: { riwayaId: 'hafs', surahNumber: 2, ayahNumber: 2 } }),
      mkState(MasteryLevel.LEARNING, 3, { dueDate: addDays(D, -3), key: { riwayaId: 'hafs', surahNumber: 2, ayahNumber: 1 } }),
    ], D);
    push('QUE-002', 'QUE', 'أعلى نسبة تأخر (1.00 قبل 0.36)', 'الآية 1 ثم 2', `الآية ${q2[0].key.ayahNumber} ثم ${q2[1].key.ayahNumber}`, q2[0].key.ayahNumber === 1);

    const q3 = sortDueQueue([
      mkState(MasteryLevel.LEARNING, 3, { dueDate: addDays(D, -3), key: { riwayaId: 'hafs', surahNumber: 2, ayahNumber: 1 } }),
      mkState(MasteryLevel.INTERMEDIATE, 7, { dueDate: addDays(D, -7), key: { riwayaId: 'hafs', surahNumber: 2, ayahNumber: 2 } }),
    ], D);
    push('QUE-003', 'QUE', 'تعادل النسبة: الأكثر أياماً أولاً', 'الآية 2 ثم 1', `الآية ${q3[0].key.ayahNumber} ثم ${q3[1].key.ayahNumber}`, q3[0].key.ayahNumber === 2);

    const q4 = sortDueQueue([
      mkState(MasteryLevel.INTERMEDIATE, 7, { dueDate: addDays(D, -2), key: { riwayaId: 'hafs', surahNumber: 2, ayahNumber: 10 } }),
      mkState(MasteryLevel.INTERMEDIATE, 7, { dueDate: addDays(D, -2), key: { riwayaId: 'hafs', surahNumber: 2, ayahNumber: 5 } }),
    ], D);
    push('QUE-004', 'QUE', 'تعادل النسبة والأيام: ترتيب المصحف', 'الآية 5 ثم 10', `الآية ${q4[0].key.ayahNumber} ثم ${q4[1].key.ayahNumber}`, q4[0].key.ayahNumber === 5);

    const p5 = planDailySession({
      totalMinutes: 20,
      plannedNewAyahs: 5,
      dueItems: [mkState(MasteryLevel.INTERMEDIATE, 7), mkState(MasteryLevel.LEARNING, 3)],
      today: D,
      adaptationLevel: AdaptationLevel.A,
      overrideReviewMinutes: 25,
    });
    push('QUE-005', 'QUE', 'تجاوز المراجعة لا يسقط ولا يضاعف ولا يغيّر المستوى', 'جديد=0 · overflow=5', `جديد=${p5.executableNewAyahs} · overflow=${p5.reviewOverflowMinutes}`, p5.executableNewAyahs === 0 && p5.reviewOverflowMinutes === 5 && p5.zeroDueToReviewLoad);
  }

  // --- EVAL-001..008 (8) ---
  {
    const base = mkState(MasteryLevel.INTERMEDIATE, 7);
    const e1 = applyReview({ state: base, confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: true, evaluatedLocalDate: D });
    push('EVAL-001', 'EVAL', 'معلّق دون خطأ مؤكد: ثابت', 'لا تغيير', e1.wasNoOp ? 'لا تغيير' : 'تغيّر', e1.wasNoOp && e1.nextState.dueDate === D);
    const e2 = evaluateOutcome({ confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: false, hasPending: true });
    push('EVAL-002', 'EVAL', 'نتيجة غير واضحة: غير مقيّمة', ReviewOutcome.UNASSESSED, e2, e2 === ReviewOutcome.UNASSESSED);
    const e3 = applyReview({ state: base, confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: false, hasPending: false, evaluatedLocalDate: D });
    push('EVAL-003', 'EVAL', 'لم يبلغ الموضع: ثابت', 'لا تغيير', e3.wasNoOp ? 'لا تغيير' : 'تغيّر', e3.wasNoOp);
    const e4 = applyReview({ state: base, confirmedErrors: 1, highestHint: HintLevel.NONE, isComplete: true, hasPending: true, evaluatedLocalDate: D });
    push('EVAL-004', 'EVAL', 'معلّق مع خطأ مؤكد يشدد', `INTERMEDIATE · 3 · ${addDays(D, 3)}`, fmt(e4.nextState), e4.nextState.intervalDays === 3 && e4.nextState.dueDate === addDays(D, 3));

    const origHist: ReviewHistoryEntry = {
      id: 'h-e5',
      sessionUuid: 's-e5',
      key: base.key,
      reviewLocalDate: D,
      evaluatedAtIso: `${D}T10:00:00.000Z`,
      outcome: ReviewOutcome.UNASSESSED,
      confirmedErrors: 0,
      pendingCount: 1,
      highestHint: HintLevel.NONE,
      stateBefore: base,
      stateAfter: base,
      adaptationLevelApplied: AdaptationLevel.A,
      adaptationReason: '',
      decisionNote: '',
      isLateResolutionRecord: false,
      originalHistoryId: null,
    };
    const pendingErr: RecitationError = {
      id: 'er-e5',
      sessionUuid: 's-e5',
      key: base.key,
      wordPosition: 1,
      errorType: 'UNCLEAR',
      expectedToken: 'كلمة_1',
      recognizedToken: 'كلمة_2',
      confidence: 0.4,
      decision: 'UNDECIDED',
      createdAtIso: `${D}T10:00:00.000Z`,
      createdLocalDate: D,
      decidedAtIso: null,
      decidedLocalDate: null,
      reviewHistoryId: 'h-e5',
      appliedAtIso: null,
    };
    const e5 = resolveLateError({ error: pendingErr, decision: 'CONFIRMED_ERROR', confirmLocalDate: addDays(D, 2), currentState: base, originalHistory: origHist, hasLaterAssessedReview: false });
    push('EVAL-005', 'EVAL', 'تأكيد خطأ متأخر في D+2 دون مراجعة لاحقة', `INTERMEDIATE · 3 · ${addDays(D, 5)}`, fmt(e5.nextState), e5.appliedToCurrentState && e5.nextState.intervalDays === 3 && e5.nextState.dueDate === addDays(D, 5));

    const laterState = mkState(MasteryLevel.INTERMEDIATE, 14, { dueDate: addDays(D, 15) });
    const e6 = resolveLateError({ error: pendingErr, decision: 'CONFIRMED_ERROR', confirmLocalDate: addDays(D, 3), currentState: laterState, originalHistory: origHist, hasLaterAssessedReview: true });
    push('EVAL-006', 'EVAL', 'تأكيد متأخر مع مراجعة أحدث: تسجيل فقط', `14 · ${addDays(D, 15)}`, `${e6.nextState.intervalDays} · ${e6.nextState.dueDate}`, !e6.appliedToCurrentState && e6.nextState.intervalDays === 14);

    const e7 = resolveLateError({ error: pendingErr, decision: 'READ_CORRECTLY', confirmLocalDate: addDays(D, 2), currentState: base, originalHistory: origHist, hasLaterAssessedReview: false });
    push('EVAL-007', 'EVAL', 'قرأت صحيحاً لا يرفع بأثر رجعي', 'لا تغيير', e7.appliedToCurrentState ? 'تغيّر' : 'لا تغيير', !e7.appliedToCurrentState && e7.nextState.dueDate === D);

    const e8 = resolveLateError({ error: e5.updatedError, decision: 'CONFIRMED_ERROR', confirmLocalDate: addDays(D, 4), currentState: e5.nextState, originalHistory: origHist, hasLaterAssessedReview: false });
    push('EVAL-008', 'EVAL', 'إعادة الحسم نفسه لا أثر جديد', 'لا مضاعفة', e8.appliedToCurrentState ? 'تكرر' : 'لا مضاعفة', !e8.appliedToCurrentState);
  }

  // --- ADD-001..006 (6) ---
  {
    const a1a = applyReview({ state: mkState(MasteryLevel.INTERMEDIATE, 7, { consecutiveConsolidations: 1 }), confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    const a1b = applyReview({ state: a1a.nextState, confirmedErrors: 1, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: a1a.nextState.dueDate });
    push('ADD-001', 'ADD', 'النجاح المستحق يصفّر عدّاد التثبيت', 'INTERMEDIATE · 7 · عدّاد=1', `${a1b.nextState.level} · ${a1b.nextState.intervalDays} · ${a1b.nextState.consecutiveConsolidations}`, a1b.nextState.level === MasteryLevel.INTERMEDIATE && a1b.nextState.intervalDays === 7 && a1b.nextState.consecutiveConsolidations === 1);

    const a2a = applyReview({ state: mkState(MasteryLevel.INTERMEDIATE, 7, { consecutiveConsolidations: 1 }), confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: true, evaluatedLocalDate: D });
    const a2b = applyReview({ state: a2a.nextState, confirmedErrors: 1, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('ADD-002', 'ADD', 'غير المقيّمة لا تصفّر عدّاد التثبيت', 'WEAK · 1', `${a2b.nextState.level} · ${a2b.nextState.intervalDays}`, a2b.nextState.level === MasteryLevel.WEAK);

    const a3a = applyReview({ state: mkState(MasteryLevel.INTERMEDIATE, 7, { consecutiveConsolidations: 1 }), confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: addDays(D, -1) });
    const a3b = applyReview({ state: a3a.nextState, confirmedErrors: 1, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('ADD-003', 'ADD', 'النجاح المبكر لا يصفّر عدّاد التثبيت', 'WEAK · 1', `${a3b.nextState.level} · ${a3b.nextState.intervalDays}`, a3b.nextState.level === MasteryLevel.WEAK);

    const a4 = applyReview({ state: mkState(MasteryLevel.INTERMEDIATE, 7, { consecutiveConsolidations: 0 }), confirmedErrors: 1, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('ADD-004', 'ADD', 'خطأ واحد أول يرفع العدّاد لـ 1', 'INTERMEDIATE · 3 · عدّاد=1', `${a4.nextState.level} · ${a4.nextState.intervalDays} · ${a4.nextState.consecutiveConsolidations}`, a4.nextState.intervalDays === 3 && a4.nextState.consecutiveConsolidations === 1);

    const a5 = applyReview({ state: mkState(MasteryLevel.INTERMEDIATE, 7), confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: addDays(D, 1) });
    push('ADD-005', 'ADD', 'نجاح في D+1 بعد يوم راحة', `INTERMEDIATE · 14 · ${addDays(D, 15)}`, fmt(a5.nextState), a5.nextState.dueDate === addDays(D, 15));

    const a6 = applyReview({ state: mkState(MasteryLevel.INTERMEDIATE, 7), confirmedErrors: 1, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: addDays(D, 3) });
    push('ADD-006', 'ADD', 'خطأ واحد في D+3 من التاريخ الفعلي', `INTERMEDIATE · 3 · ${addDays(D, 6)}`, fmt(a6.nextState), a6.nextState.dueDate === addDays(D, 6));
  }

  // --- DEC-001..008 (8) ---
  {
    const red = [
      { id: 'DEC-001', in: 10, out: 5 },
      { id: 'DEC-002', in: 5, out: 2 },
      { id: 'DEC-003', in: 3, out: 1 },
      { id: 'DEC-004', in: 2, out: 1 },
      { id: 'DEC-005', in: 1, out: 1 },
    ];
    for (const c of red) {
      const got = applyHalfReduction(c.in);
      push(c.id, 'DEC', `تقليص المستوى ب: ${c.in} آيات`, `${c.out}`, `${got}`, got === c.out);
    }
    const d6 = planDailySession({ totalMinutes: 20, plannedNewAyahs: 5, dueItems: [], today: D, adaptationLevel: AdaptationLevel.A, overrideReviewMinutes: 20 });
    push('DEC-006', 'DEC', 'استهلاك الوقت للمراجعة: المنفذ 0 والمخطط محفوظ', 'منفذ=0 · مخطط=5', `منفذ=${d6.executableNewAyahs} · مخطط=${d6.plannedNewAyahsOriginal}`, d6.executableNewAyahs === 0 && d6.plannedNewAyahsOriginal === 5);

    const d7 = updateAdaptationState({ current: mkAdapt(AdaptationLevel.C), confirmedErrors: 0, missedLearningDays: 0, sessionStatus: SessionStatus.COMPLETED_WITH_PENDING, isNewOnlySession: false, today: D });
    push('DEC-007', 'DEC', 'جلسة بمعلّقات لا ترفع التعليق', AdaptationLevel.C, d7.level, d7.level === AdaptationLevel.C);

    const d8 = applyReview({ state: mkState(MasteryLevel.INTERMEDIATE, 7, { consecutiveConsolidations: 1, weakExitSuccesses: 1 }), confirmedErrors: 1, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('DEC-008', 'DEC', 'دخول ضعيف يصفّر العدّادين', 'WEAK · 0/0', `${d8.nextState.level} · ${d8.nextState.consecutiveConsolidations}/${d8.nextState.weakExitSuccesses}`, d8.nextState.level === MasteryLevel.WEAK && d8.nextState.consecutiveConsolidations === 0 && d8.nextState.weakExitSuccesses === 0);
  }

  // --- INC-001..005 (5) ---
  {
    const base = mkState(MasteryLevel.INTERMEDIATE, 14);
    const i1 = applyReview({ state: base, confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: D });
    push('INC-001', 'INC', 'آية مكتملة محسومة ثم انقطاع: تُقيّم', `GOOD · 30 · ${addDays(D, 30)}`, fmt(i1.nextState), i1.nextState.level === MasteryLevel.GOOD && i1.nextState.intervalDays === 30);
    const i2 = applyReview({ state: base, confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: false, hasPending: false, evaluatedLocalDate: D });
    push('INC-002', 'INC', 'انقطاع أثناء الآية دون خطأ: ثابتة', 'لا تغيير', i2.wasNoOp ? 'لا تغيير' : 'تغيّر', i2.wasNoOp);
    const i3 = applyReview({ state: base, confirmedErrors: 1, highestHint: HintLevel.NONE, isComplete: false, hasPending: false, evaluatedLocalDate: D });
    push('INC-003', 'INC', 'خطأ مؤكد ثم انقطاع: يشدد', `INTERMEDIATE · 7 · ${addDays(D, 7)}`, fmt(i3.nextState), i3.nextState.intervalDays === 7);
    const i4 = applyReview({ state: base, confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: true, evaluatedLocalDate: D });
    push('INC-004', 'INC', 'مكتملة وحكمها معلّق ثم انقطاع: ثابتة', 'لا تغيير', i4.wasNoOp ? 'لا تغيير' : 'تغيّر', i4.wasNoOp);
    const i5 = updateAdaptationState({ current: mkAdapt(AdaptationLevel.C), confirmedErrors: 0, missedLearningDays: 0, sessionStatus: SessionStatus.INCOMPLETE, isNewOnlySession: false, today: D });
    push('INC-005', 'INC', 'جلسة غير مكتملة لا ترفع المستوى ج', AdaptationLevel.C, i5.level, i5.level === AdaptationLevel.C);
  }

  // --- LOAD-001..010 (10) ---
  {
    const loadCases = [
      { id: 'LOAD-001', rev: 6.7, total: 30, level: AdaptationLevel.A, expRev: 6.7, expRem: 23.3, expZero: false, title: '5 أجزاء · 6.7 د مراجعة' },
      { id: 'LOAD-002', rev: 13.3, total: 30, level: AdaptationLevel.A, expRev: 13.3, expRem: 16.7, expZero: false, title: '10 أجزاء · 13.3 د مراجعة' },
      { id: 'LOAD-003', rev: 20, total: 30, level: AdaptationLevel.A, expRev: 20, expRem: 10, expZero: false, title: '15 جزءاً · 20 د مراجعة' },
      { id: 'LOAD-004', rev: 26.7, total: 30, level: AdaptationLevel.A, expRev: 26.7, expRem: 3.3, expZero: false, title: '20 جزءاً · 26.7 د مراجعة' },
      { id: 'LOAD-005', rev: 40, total: 30, level: AdaptationLevel.A, expRev: 30, expRem: 0, expZero: true, title: '30 جزءاً · 40 د (لا يتحول لج)' },
      { id: 'LOAD-006', rev: 26.7, total: 30, level: AdaptationLevel.B, expRev: 26.7, expRem: 3.3, expZero: false, title: '10 أجزاء + يوم فائت (ب)' },
      { id: 'LOAD-007', rev: 40, total: 30, level: AdaptationLevel.C, expRev: 30, expRem: 0, expZero: true, title: '10 أجزاء + 3 أيام (ج)' },
      { id: 'LOAD-008', rev: 35, total: 30, level: AdaptationLevel.A, expRev: 30, expRem: 0, expZero: true, title: 'ضعيف متراكم 35 د' },
    ];
    for (const c of loadCases) {
      const p = planDailySession({ totalMinutes: c.total, plannedNewAyahs: 5, dueItems: [], today: D, adaptationLevel: c.level, overrideReviewMinutes: c.rev });
      const remActual = Math.round((p.newAllocatedMinutes + p.optionalUnderstandingMinutes) * 10) / 10;
      const overflowCheck = c.rev > c.total ? p.reviewOverflowMinutes === Math.round((c.rev - c.total) * 10) / 10 : p.reviewOverflowMinutes === 0;
      const ok = p.reviewAllocatedMinutes === c.expRev && Math.abs(remActual - c.expRem) < 0.05 && overflowCheck && (c.expZero ? p.executableNewAyahs === 0 : p.reviewAllocatedMinutes <= 30);
      push(c.id, 'LOAD', c.title, `مراجعة ${c.expRev} د · متبقي ${c.expRem} د`, `مراجعة ${p.reviewAllocatedMinutes} د · متبقي ${remActual} د · فائض ${p.reviewOverflowMinutes} د`, ok);
    }
    const l9 = planDailySession({ totalMinutes: 30, plannedNewAyahs: 5, dueItems: [], today: D, adaptationLevel: AdaptationLevel.A, overrideReviewMinutes: 6 });
    push('LOAD-009', 'LOAD', 'انتهت المراجعة مبكراً: لا زيادة على 5 آيات', '5 آيات', `${l9.executableNewAyahs}`, l9.executableNewAyahs === 5);
    const l10 = planDailySession({ totalMinutes: 30, plannedNewAyahs: 2, dueItems: [], today: D, adaptationLevel: AdaptationLevel.A, overrideReviewMinutes: 5 });
    push('LOAD-010', 'LOAD', 'وقت فائض بعد المخطط: اختياري فقط', 'جديد=2 · اختياري>0', `جديد=${l10.executableNewAyahs} · اختياري=${l10.optionalUnderstandingMinutes}`, l10.executableNewAyahs === 2 && l10.optionalUnderstandingMinutes > 0);
  }

  // --- SES-001..004 (4) ---
  {
    const baseState = createInitialAppState(new Date(`${D}T10:00:00Z`));
    baseState.sessions.push({
      sessionUuid: 'ses-rec-1',
      riwayaId: 'hafs',
      mode: 'SELF',
      engineVersion: 'self-1.8',
      status: SessionStatus.INCOMPLETE,
      startedAtIso: `${D}T09:00:00.000Z`,
      startedLocalDate: D,
      endedAtIso: null,
      appliedAtIso: null,
      durationSec: 120,
      targetKeys: [{ riwayaId: 'hafs', surahNumber: 1, ayahNumber: 3 }],
      isNewOnly: false,
      isRecoveryClosure: false,
      confirmedErrorCount: 1,
      pendingCount: 0,
    });
    baseState.sessionItems.push({
      sessionUuid: 'ses-rec-1',
      key: { riwayaId: 'hafs', surahNumber: 1, ayahNumber: 3 },
      type: 'REVIEW',
      completion: 'COMPLETED',
      judgment: 'DECIDED',
      confirmedErrors: 1,
      pendingCount: 0,
      highestHint: HintLevel.NONE,
      wordCount: 5,
      evaluatedLocalDate: D,
      evaluatedAtIso: `${D}T09:05:00.000Z`,
      appliedAtIso: null,
      retrievalMs: null,
    });
    const rec1 = recoverOpenSessions(baseState, addDays(D, 2));
    push('SES-001', 'SES', 'إغلاق قسري ثم استعادة الجلسة', 'استعادة=1', `استعادة=${rec1.recoveredCount}`, rec1.recoveredCount === 1);
    const errSaved = rec1.nextState.sessions.find((s) => s.sessionUuid === 'ses-rec-1')?.confirmedErrorCount === 1;
    push('SES-002', 'SES', 'تأكيد الخطأ محفوظ ويُطبّق بعد الاستعادة', 'أخطاء=1', errSaved ? 'أخطاء=1' : 'مفقود', errSaved);
    const txFail = runAtomicStateTransaction(baseState, [
      (draft) => {
        draft.sessions[0].confirmedErrorCount = 99;
      },
      () => {
        throw new Error('injected-mid-commit-failure');
      },
    ]);
    const rolledBackClean = !txFail.ok && txFail.next === baseState && baseState.sessions[0].confirmedErrorCount !== 99;
    push('SES-003', 'SES', 'فشل في وسط المعاملة: تراجع كامل دون بيانات جزئية', 'تراجع كامل (99 غير محفوظة)', rolledBackClean ? 'تراجع كامل' : 'بيانات جزئية', rolledBackClean);
    const rec2 = recoverOpenSessions(rec1.nextState, addDays(D, 3));
    push('SES-004', 'SES', 'إعادة التطبيق لا تضاعف الأثر', 'استعادة=0', `استعادة=${rec2.recoveredCount}`, rec2.recoveredCount === 0);
  }

  // --- PEND-001..003 (3) ---
  {
    const s = createInitialAppState(new Date(`${D}T10:00:00Z`));
    s.errors = [{
      id: 'p-old-1',
      sessionUuid: 's-p',
      key: { riwayaId: 'hafs', surahNumber: 1, ayahNumber: 3 },
      wordPosition: 1,
      errorType: 'UNCLEAR',
      expectedToken: 'كلمة_1',
      recognizedToken: 'كلمة_مؤقتة',
      confidence: 0.4,
      decision: 'UNDECIDED',
      createdAtIso: `${addDays(D, -31)}T10:00:00.000Z`,
      createdLocalDate: addDays(D, -31),
      decidedAtIso: null,
      decidedLocalDate: null,
      reviewHistoryId: null,
      appliedAtIso: null,
    }];
    const p1 = purgeExpiredPendingErrors(s, D);
    push('PEND-001', 'PEND', 'حذف نص معلّق عمره >30 يوماً وإغلاقه', 'CLOSED_UNASSESSED_FINAL · نص=null', `${p1.nextState.errors[0].decision} · ${p1.nextState.errors[0].recognizedToken}`, p1.purgedCount === 1 && p1.nextState.errors[0].recognizedToken === null && p1.nextState.errors[0].decision === 'CLOSED_UNASSESSED_FINAL');

    const p2 = purgeAllPendingErrorsManually(s, D);
    const p2Err = p2.nextState.errors[0];
    const p2Ok =
      p2.purgedCount === 1 &&
      p2.nextState.errors.length === 1 &&
      p2Err.expectedToken === null &&
      p2Err.recognizedToken === null &&
      p2Err.confidence === null &&
      p2Err.decision === 'CLOSED_UNASSESSED_FINAL';
    push('PEND-002', 'PEND', 'حذف المعلّقات يدوياً مع تصفير النصوص وبقاء سجل التدقيق', 'محذوف=1 · كل النصوص null · سجل باقٍ', `محذوف=${p2.purgedCount} · ${p2Err.decision}`, p2Ok);

    const p3 = planDailySession({ totalMinutes: 30, plannedNewAyahs: 5, dueItems: [], today: D, adaptationLevel: AdaptationLevel.A, pendingCount: 5 });
    push('PEND-003', 'PEND', 'تنبيه لطيف عند 5 مواضع معلّقة بلا منع', 'تنبيه ظاهر', p3.pendingGentleNotice ? 'ظاهر' : 'مخفي', Boolean(p3.pendingGentleNotice));
  }

  // --- SEC-001..005 (5 — real Web Crypto test with 100k test iterations for speed) ---
  {
    const samplePayload = { schemaVersion: 1, note: 'sanad-sec-test-كلمة_1', count: 42 };
    const testIters = 100_000;
    const exp = await exportEncryptedBackup(samplePayload, 'كلمة_مرور_قوية_2026', 1, testIters);
    const imp = await importEncryptedBackup<typeof samplePayload>(exp.blobBytes, 'كلمة_مرور_قوية_2026');
    push('SEC-001', 'SEC', 'تشفير واستعادة .sanadbackup (AES-256-GCM + AAD)', 'مطابقة تامة', imp.data.note === samplePayload.note ? 'مطابقة تامة' : 'خطأ', imp.data.note === samplePayload.note && imp.data.count === 42);

    let wrongPwRejected = false;
    try {
      await importEncryptedBackup(exp.blobBytes, 'كلمة_خاطئة_12345');
    } catch {
      wrongPwRejected = true;
    }
    push('SEC-002', 'SEC', 'رفض كلمة مرور خاطئة', 'مرفوض', wrongPwRejected ? 'مرفوض' : 'قُبل', wrongPwRejected);

    const tampered = new Uint8Array(exp.blobBytes);
    tampered[12] = tampered[12] === 65 ? 66 : 65; // alter header byte (AAD)
    let aadRejected = false;
    try {
      await importEncryptedBackup(tampered, 'كلمة_مرور_قوية_2026');
    } catch {
      aadRejected = true;
    }
    push('SEC-003', 'SEC', 'كشف التلاعب بترويسة AAD', 'فشل التحقق', aadRejected ? 'فشل التحقق' : 'مرّ', aadRejected);

    const largePayload = { data: 'A'.repeat(200_000) };
    const expLarge = await exportEncryptedBackup(largePayload, 'كلمة_مرور_قوية_2026', 1, testIters);
    let zipBombBlocked = false;
    try {
      await importEncryptedBackup(expLarge.blobBytes, 'كلمة_مرور_قوية_2026', 64 * 1024);
    } catch {
      zipBombBlocked = true;
    }
    push('SEC-004', 'SEC', 'إيقاف فك الضغط عند تضخم حمولة مضغوطة (200KB > 64KB)', 'تم الإيقاف', zipBombBlocked ? 'تم الإيقاف' : 'تجاوز', zipBombBlocked);

    const priorState = createInitialAppState(new Date(`${D}T10:00:00Z`));
    const swapRes = runAtomicStateTransaction(priorState, [
      (draft) => { draft.adaptation.level = AdaptationLevel.C; },
      () => { throw new Error('power-loss-during-swap'); },
    ]);
    const atomicSafe = !swapRes.ok && swapRes.next.adaptation.level === priorState.adaptation.level;
    push('SEC-005', 'SEC', 'انقطاع أثناء الاستبدال الذري: بقاء الحالة السابقة سليمة', 'الحالة السابقة كاملة', atomicSafe ? 'الحالة السابقة كاملة' : 'تلف', atomicSafe);
  }

  // --- NEW-001..003 (3) ---
  {
    const n1 = createFirstMemorizationState({ key: { riwayaId: 'hafs', surahNumber: 2, ayahNumber: 1 }, memorizedLocalDate: D, isComplete: true, confirmedErrors: 0, wordCount: 8 });
    push('NEW-001', 'NEW', 'أول تسميع جديد بلا خطأ', `NEW · 1 · ${addDays(D, 1)}`, n1 ? fmt(n1) : 'null', Boolean(n1 && n1.level === MasteryLevel.NEW && n1.intervalDays === 1 && n1.dueDate === addDays(D, 1)));
    const n2 = createFirstMemorizationState({ key: { riwayaId: 'hafs', surahNumber: 2, ayahNumber: 2 }, memorizedLocalDate: D, isComplete: true, confirmedErrors: 2, wordCount: 8 });
    push('NEW-002', 'NEW', 'أول تسميع جديد بخطأين (يبقى جديداً)', `NEW · 1 · أخطاء=2`, n2 ? `${n2.level} · ${n2.intervalDays} · ${n2.totalConfirmedErrors}` : 'null', Boolean(n2 && n2.level === MasteryLevel.NEW && n2.intervalDays === 1 && n2.totalConfirmedErrors === 2));
    const n3 = createFirstMemorizationState({ key: { riwayaId: 'hafs', surahNumber: 2, ayahNumber: 3 }, memorizedLocalDate: D, isComplete: false, confirmedErrors: 1, wordCount: 8 });
    push('NEW-003', 'NEW', 'جديد لم يكتمل: لا سجل في ayah_progress', 'null', n3 ? 'أُنشئ' : 'null', n3 === null);
  }

  // --- LATE-001..002 (2) ---
  {
    const before = mkState(MasteryLevel.INTERMEDIATE, 7);
    const afterOne = applyReview({ state: before, confirmedErrors: 1, highestHint: HintLevel.NONE, isComplete: true, hasPending: true, evaluatedLocalDate: D }).nextState;
    const origH: ReviewHistoryEntry = {
      id: 'h-l1',
      sessionUuid: 's-l1',
      key: before.key,
      reviewLocalDate: D,
      evaluatedAtIso: `${D}T10:00:00.000Z`,
      outcome: ReviewOutcome.CONSOLIDATE,
      confirmedErrors: 1,
      pendingCount: 1,
      highestHint: HintLevel.NONE,
      stateBefore: before,
      stateAfter: afterOne,
      adaptationLevelApplied: AdaptationLevel.A,
      adaptationReason: '',
      decisionNote: '',
      isLateResolutionRecord: false,
      originalHistoryId: null,
    };
    const err2: RecitationError = {
      id: 'er-l1',
      sessionUuid: 's-l1',
      key: before.key,
      wordPosition: 2,
      errorType: 'UNCLEAR',
      expectedToken: 'كلمة_2',
      recognizedToken: 'كلمة_3',
      confidence: 0.4,
      decision: 'UNDECIDED',
      createdAtIso: `${D}T10:00:00.000Z`,
      createdLocalDate: D,
      decidedAtIso: null,
      decidedLocalDate: null,
      reviewHistoryId: 'h-l1',
      appliedAtIso: null,
    };
    const l1 = resolveLateError({ error: err2, decision: 'CONFIRMED_ERROR', confirmLocalDate: addDays(D, 2), currentState: afterOne, originalHistory: origH, hasLaterAssessedReview: false });
    push('LATE-001', 'LATE', 'تأكيد خطأ ثانٍ متأخراً في D+2 (لا خفض مزدوج)', `WEAK · 1 · ${addDays(D, 3)}`, fmt(l1.nextState), l1.nextState.level === MasteryLevel.WEAK && l1.nextState.intervalDays === 1 && l1.nextState.dueDate === addDays(D, 3));
    const l2 = resolveLateError({ error: err2, decision: 'CONFIRMED_ERROR', confirmLocalDate: addDays(D, 4), currentState: mkState(MasteryLevel.GOOD, 14), originalHistory: origH, hasLaterAssessedReview: true });
    push('LATE-002', 'LATE', 'تأكيد خطأ ثانٍ مع مراجعة مقيّمة أحدث', 'GOOD · 14 (ثابت)', `${l2.nextState.level} · ${l2.nextState.intervalDays}`, !l2.appliedToCurrentState && l2.nextState.level === MasteryLevel.GOOD);
  }

  // --- ADAPT-001..005 (5) ---
  {
    const ad1 = updateAdaptationState({ current: mkAdapt(AdaptationLevel.A), confirmedErrors: 3, missedLearningDays: 0, sessionStatus: SessionStatus.COMPLETED, isNewOnlySession: false, today: D });
    push('ADAPT-001', 'ADAPT', 'المستوى أ + 3 أخطاء ← ب', AdaptationLevel.B, ad1.level, ad1.level === AdaptationLevel.B);
    const ad2 = updateAdaptationState({ current: mkAdapt(AdaptationLevel.B), confirmedErrors: 0, missedLearningDays: 0, sessionStatus: SessionStatus.COMPLETED, isNewOnlySession: true, today: D });
    push('ADAPT-002', 'ADAPT', 'المستوى ب + جلسة جديد نظيفة = يبقى ب', AdaptationLevel.B, ad2.level, ad2.level === AdaptationLevel.B);
    const ad3 = updateAdaptationState({ current: mkAdapt(AdaptationLevel.C), confirmedErrors: 2, missedLearningDays: 0, sessionStatus: SessionStatus.COMPLETED, isNewOnlySession: false, today: D });
    push('ADAPT-003', 'ADAPT', 'رفع التعليق: ج + جلسة بخطأين ← ب', AdaptationLevel.B, ad3.level, ad3.level === AdaptationLevel.B);
    const ad4 = updateAdaptationState({ current: ad3, confirmedErrors: 2, missedLearningDays: 0, sessionStatus: SessionStatus.COMPLETED, isNewOnlySession: false, today: addDays(D, 1) });
    push('ADAPT-004', 'ADAPT', 'رفع التعليق: جلسة ثانية بخطأين ← أ', AdaptationLevel.A, ad4.level, ad4.level === AdaptationLevel.A);
    const ad5 = updateAdaptationState({ current: mkAdapt(AdaptationLevel.A), confirmedErrors: 5, missedLearningDays: 0, sessionStatus: SessionStatus.COMPLETED, isNewOnlySession: true, today: D });
    push('ADAPT-005', 'ADAPT', 'جلسة جديد بخمسة أخطاء ← ج', AdaptationLevel.C, ad5.level, ad5.level === AdaptationLevel.C);
  }

  // --- DATE-001..003 (3) ---
  {
    const lateEval = applyReview({ state: mkState(MasteryLevel.LEARNING, 3), confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: D, evaluatedAtIso: `${D}T23:55:00.000Z` });
    const afterMidnight = applyReview({ state: mkState(MasteryLevel.LEARNING, 3, { dueDate: addDays(D, 1) }), confirmedErrors: 0, highestHint: HintLevel.NONE, isComplete: true, hasPending: false, evaluatedLocalDate: addDays(D, 1), evaluatedAtIso: `${addDays(D, 1)}T00:05:00.000Z` });
    push('DATE-001', 'DATE', 'جلسة تعبر منتصف الليل: كل موضع بتاريخ تقييمه', `${addDays(D, 7)} / ${addDays(D, 8)}`, `${lateEval.nextState.dueDate} / ${afterMidnight.nextState.dueDate}`, lateEval.nextState.dueDate === addDays(D, 7) && afterMidnight.nextState.dueDate === addDays(D, 8));

    const sOld = createInitialAppState(new Date(`${D}T10:00:00Z`));
    sOld.sessions.push({
      sessionUuid: 'ses-date-2',
      riwayaId: 'hafs',
      mode: 'SELF',
      engineVersion: 'self-1.8',
      status: SessionStatus.INCOMPLETE,
      startedAtIso: `${D}T09:00:00.000Z`,
      startedLocalDate: D,
      endedAtIso: null,
      appliedAtIso: null,
      durationSec: 60,
      targetKeys: [{ riwayaId: 'hafs', surahNumber: 1, ayahNumber: 3 }],
      isNewOnly: false,
      isRecoveryClosure: false,
      confirmedErrorCount: 0,
      pendingCount: 0,
    });
    sOld.progress['hafs:1:3'] = mkState(MasteryLevel.GOOD, 14, { key: { riwayaId: 'hafs', surahNumber: 1, ayahNumber: 3 } });
    sOld.sessionItems.push({
      sessionUuid: 'ses-date-2',
      key: { riwayaId: 'hafs', surahNumber: 1, ayahNumber: 3 },
      type: 'REVIEW',
      completion: 'COMPLETED',
      judgment: 'DECIDED',
      confirmedErrors: 0,
      pendingCount: 0,
      highestHint: HintLevel.NONE,
      wordCount: 5,
      evaluatedLocalDate: D,
      evaluatedAtIso: `${D}T09:05:00.000Z`,
      appliedAtIso: null,
      retrievalMs: null,
    });
    const closedLater = recoverOpenSessions(sOld, addDays(D, 5));
    push('DATE-002', 'DATE', 'إغلاق مقطوعة بعد 5 أيام: يُعتمد تاريخ التقييم', addDays(D, 30), closedLater.nextState.progress['hafs:1:3'].dueDate, closedLater.nextState.progress['hafs:1:3'].dueDate === addDays(D, 30));

    const skewed = applyReview({
      state: mkState(MasteryLevel.INTERMEDIATE, 7, { lastReviewDate: D, dueDate: addDays(D, -1) }),
      confirmedErrors: 0,
      highestHint: HintLevel.NONE,
      isComplete: true,
      hasPending: false,
      evaluatedLocalDate: addDays(D, -2),
    });
    push('DATE-003', 'DATE', 'ساعة جهاز مؤخّرة: تُعامل مبكرة مع تنبيه', 'تنبيه + لا رفع', `${skewed.clockSkewWarning ? 'تنبيه' : 'بلا'} + ${skewed.wasNoOp ? 'لا رفع' : 'رفع'}`, skewed.clockSkewWarning && skewed.wasNoOp);
  }

  // --- HINT-008 (1) --- real JSON serialize/deserialize + recoverOpenSessions round-trip
  {
    const sHint = createInitialAppState(new Date(`${D}T10:00:00Z`));
    sHint.progress['hafs:1:4'] = mkState(MasteryLevel.INTERMEDIATE, 14, { key: { riwayaId: 'hafs', surahNumber: 1, ayahNumber: 4 } });
    sHint.sessions.push({
      sessionUuid: 'ses-hint-8',
      riwayaId: 'hafs',
      mode: 'SELF',
      engineVersion: 'self-1.8',
      status: SessionStatus.INCOMPLETE,
      startedAtIso: `${D}T09:00:00.000Z`,
      startedLocalDate: D,
      endedAtIso: null,
      appliedAtIso: null,
      durationSec: 30,
      targetKeys: [{ riwayaId: 'hafs', surahNumber: 1, ayahNumber: 4 }],
      isNewOnly: false,
      isRecoveryClosure: false,
      confirmedErrorCount: 0,
      pendingCount: 0,
    });
    sHint.sessionItems.push({
      sessionUuid: 'ses-hint-8',
      key: { riwayaId: 'hafs', surahNumber: 1, ayahNumber: 4 },
      type: 'REVIEW',
      completion: 'PARTIAL',
      judgment: 'UNASSESSED',
      confirmedErrors: 0,
      pendingCount: 0,
      highestHint: maxHint(HintLevel.NONE, HintLevel.AYAH_START),
      wordCount: 6,
      evaluatedLocalDate: D,
      evaluatedAtIso: `${D}T09:01:00.000Z`,
      appliedAtIso: null,
      retrievalMs: null,
    });
    const reloaded = JSON.parse(JSON.stringify(sHint)) as typeof sHint;
    const recovered = recoverOpenSessions(reloaded, D);
    const h8State = recovered.nextState.progress['hafs:1:4'];
    push('HINT-008', 'HINT', 'تلميح محفوظ قبل إغلاق قسري يُستعاد بعد إعادة الفتح', `INTERMEDIATE · 7 · ${addDays(D, 7)}`, fmt(h8State), h8State.level === MasteryLevel.INTERMEDIATE && h8State.intervalDays === 7 && h8State.dueDate === addDays(D, 7));
  }

  return results;
}
