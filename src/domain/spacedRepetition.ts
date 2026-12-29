/**
 * SANAD v1.8 — Pure Spaced Repetition & Mastery Engine
 * Implements Section 7.3, Appendix ت (REV, INT, WEAK, HINT, TIME, QUE, EVAL, ADD, INC, NEW, LATE, DATE).
 * Zero Android/DOM dependencies.
 */

import {
  type AyahKey,
  HintLevel,
  type LocalDateStr,
  MasteryLevel,
  ReviewOutcome,
  type ReviewState,
  type SessionItem,
  type ReviewHistoryEntry,
  type RecitationError,
} from './types';
import { addDays, compareDates, diffDays, shiftOffRestDay } from './dateUtils';

export const INTERVALS = [1, 3, 7, 14, 30] as const;

export function stepIntervalForward(current: number): number {
  const idx = INTERVALS.indexOf(current as (typeof INTERVALS)[number]);
  if (idx === -1) {
    for (const val of INTERVALS) {
      if (val > current) return val;
    }
    return 30;
  }
  return INTERVALS[Math.min(idx + 1, INTERVALS.length - 1)];
}

export function stepIntervalBackward(current: number): number {
  const idx = INTERVALS.indexOf(current as (typeof INTERVALS)[number]);
  if (idx === -1) {
    for (let i = INTERVALS.length - 1; i >= 0; i--) {
      if (INTERVALS[i] < current) return INTERVALS[i];
    }
    return 1;
  }
  return INTERVALS[Math.max(idx - 1, 0)];
}

export interface EvaluationInput {
  confirmedErrors: number;
  highestHint: HintLevel;
  isComplete: boolean;
  hasPending: boolean;
}

/**
 * Evaluates outcome strictly per Section 7.3 & Rule 8 of Appendix ت:
 * - FULL_REVEAL or >= 2 confirmed errors => FAILED
 * - 1 confirmed error OR AYAH_START OR FORGOTTEN_PART => CONSOLIDATE (does NOT stack to FAILED!)
 * - TOPIC or KEYWORD hint has NO effect.
 * - Pending / unclear / incomplete with 0 confirmed errors and no impactful hint => UNASSESSED.
 */
export function evaluateOutcome(input: EvaluationInput): ReviewOutcome {
  if (input.confirmedErrors >= 2 || input.highestHint === HintLevel.FULL_REVEAL) {
    return ReviewOutcome.FAILED;
  }
  const hasImpactfulHint =
    input.highestHint === HintLevel.AYAH_START ||
    input.highestHint === HintLevel.FORGOTTEN_PART;

  if (input.confirmedErrors === 1 || hasImpactfulHint) {
    return ReviewOutcome.CONSOLIDATE;
  }

  if (!input.isComplete || input.hasPending) {
    return ReviewOutcome.UNASSESSED;
  }

  return ReviewOutcome.SUCCESS;
}

export interface ApplyReviewInput {
  state: ReviewState;
  confirmedErrors: number;
  highestHint: HintLevel;
  isComplete: boolean;
  hasPending: boolean;
  evaluatedLocalDate: LocalDateStr;
  evaluatedAtIso?: string;
  restWeekdays?: number[];
  explicitRestDates?: Set<LocalDateStr>;
  /** Override for same-day force-closed hint persistence (HINT-008) */
  lastRecordedEvaluatedDate?: LocalDateStr | null;
}

export interface ApplyReviewResult {
  nextState: ReviewState;
  outcome: ReviewOutcome;
  isEarly: boolean;
  clockSkewWarning: boolean;
  wasNoOp: boolean;
  stateChanged: boolean;
}

/**
 * Applies a single review event to a ReviewState according to all rules of Section 7.3.
 */
export function applyReview(input: ApplyReviewInput): ApplyReviewResult {
  const {
    state,
    confirmedErrors,
    highestHint,
    isComplete,
    hasPending,
    evaluatedLocalDate,
    evaluatedAtIso = `${evaluatedLocalDate}T12:00:00.000Z`,
    restWeekdays = [],
    explicitRestDates = new Set(),
  } = input;

  const outcome = evaluateOutcome({
    confirmedErrors,
    highestHint,
    isComplete,
    hasPending,
  });

  // Clock skew check (q-22, DATE-003): if device clock precedes last evaluated local date
  const refLastDate = input.lastRecordedEvaluatedDate ?? state.lastReviewDate;
  const clockSkewWarning =
    refLastDate !== null && compareDates(evaluatedLocalDate, refLastDate) < 0;

  const isEarly =
    clockSkewWarning || compareDates(evaluatedLocalDate, state.dueDate) < 0;

  // Unassessed never changes level, interval, dueDate, or counters (EVAL-001..003, WEAK-006, ADD-002)
  if (outcome === ReviewOutcome.UNASSESSED) {
    return {
      nextState: { ...state },
      outcome,
      isEarly,
      clockSkewWarning,
      wasNoOp: true,
      stateChanged: false,
    };
  }

  // Early SUCCESS is a complete no-op (TIME-001, WEAK-003, ADD-003)
  if (isEarly && outcome === ReviewOutcome.SUCCESS) {
    return {
      nextState: { ...state },
      outcome,
      isEarly: true,
      clockSkewWarning,
      wasNoOp: true,
      stateChanged: false,
    };
  }

  // Incomplete or pending item with confirmed error/hint: tighten only, never upgrade (INC-003, EVAL-004)
  let nextLevel = state.level;
  let nextInterval = state.intervalDays;
  let nextConsolidations = state.consecutiveConsolidations;
  let nextWeakSuccesses = state.weakExitSuccesses;

  if (outcome === ReviewOutcome.SUCCESS) {
    // Due or late SUCCESS — advance exactly one step without penalty (TIME-004)
    nextConsolidations = 0;

    switch (state.level) {
      case MasteryLevel.NEW:
        nextLevel = MasteryLevel.LEARNING;
        nextInterval = stepIntervalForward(state.intervalDays); // 1 -> 3
        break;
      case MasteryLevel.LEARNING:
        if (state.intervalDays === 3) {
          nextLevel = MasteryLevel.INTERMEDIATE;
          nextInterval = 7;
        } else {
          nextLevel = MasteryLevel.LEARNING;
          nextInterval = stepIntervalForward(state.intervalDays);
        }
        break;
      case MasteryLevel.INTERMEDIATE:
        if (state.intervalDays === 14) {
          nextLevel = MasteryLevel.GOOD;
          nextInterval = 30;
        } else {
          nextLevel = MasteryLevel.INTERMEDIATE;
          nextInterval = stepIntervalForward(state.intervalDays);
        }
        break;
      case MasteryLevel.GOOD:
        if (state.intervalDays === 30) {
          nextLevel = MasteryLevel.MASTERED;
          nextInterval = 30;
        } else {
          nextLevel = MasteryLevel.GOOD;
          nextInterval = stepIntervalForward(state.intervalDays);
        }
        break;
      case MasteryLevel.MASTERED:
        nextLevel = MasteryLevel.MASTERED;
        nextInterval = 30;
        break;
      case MasteryLevel.WEAK:
        nextWeakSuccesses = state.weakExitSuccesses + 1;
        if (nextWeakSuccesses >= 2) {
          // Exit WEAK after 2 consecutive due successes (WEAK-002, REV-016)
          nextLevel = MasteryLevel.INTERMEDIATE;
          nextInterval = 7;
          nextWeakSuccesses = 0;
          nextConsolidations = 0;
        } else {
          nextLevel = MasteryLevel.WEAK;
          nextInterval = 3; // step forward from 1 -> 3 (WEAK-001)
        }
        break;
    }
  } else if (outcome === ReviewOutcome.CONSOLIDATE) {
    nextConsolidations = state.consecutiveConsolidations + 1;
    // Any non-success breaks WEAK exit streak (WEAK-004, REV-017)
    nextWeakSuccesses = 0;

    if (state.level === MasteryLevel.WEAK) {
      nextLevel = MasteryLevel.WEAK;
      nextInterval = 1;
      nextConsolidations = 0;
      nextWeakSuccesses = 0;
    } else if (nextConsolidations >= 2) {
      // Two consecutive CONSOLIDATE results drop to WEAK and reset both counters (INT-007, DEC-008)
      nextLevel = MasteryLevel.WEAK;
      nextInterval = 1;
      nextConsolidations = 0;
      nextWeakSuccesses = 0;
    } else {
      nextInterval = stepIntervalBackward(state.intervalDays);
      switch (state.level) {
        case MasteryLevel.NEW:
          nextLevel = MasteryLevel.LEARNING;
          break;
        case MasteryLevel.LEARNING:
          nextLevel = MasteryLevel.LEARNING;
          break;
        case MasteryLevel.INTERMEDIATE:
          nextLevel = MasteryLevel.INTERMEDIATE;
          break;
        case MasteryLevel.GOOD:
          nextLevel = MasteryLevel.INTERMEDIATE;
          break;
        case MasteryLevel.MASTERED:
          nextLevel = MasteryLevel.GOOD;
          break;
      }
    }
  } else {
    // FAILED (2+ confirmed errors or FULL_REVEAL)
    nextLevel = MasteryLevel.WEAK;
    nextInterval = 1;
    nextConsolidations = 0;
    nextWeakSuccesses = 0;
  }

  const rawDue = addDays(evaluatedLocalDate, nextInterval);
  const nextDueDate = shiftOffRestDay(rawDue, restWeekdays, explicitRestDates);

  const nextState: ReviewState = {
    ...state,
    level: nextLevel,
    intervalDays: nextInterval,
    dueDate: nextDueDate,
    lastReviewDate: evaluatedLocalDate,
    lastEvaluatedAtIso: evaluatedAtIso,
    consecutiveConsolidations: nextConsolidations,
    weakExitSuccesses: nextWeakSuccesses,
    totalConfirmedErrors: state.totalConfirmedErrors + confirmedErrors,
    lastOutcome: outcome,
  };

  return {
    nextState,
    outcome,
    isEarly,
    clockSkewWarning,
    wasNoOp: false,
    stateChanged: true,
  };
}

/**
 * First memorization rule (Section 7.3 + q-01, NEW-001..003):
 * - Completed new ayah => create ReviewState as NEW, interval 1, due D+1.
 *   Confirmed errors are recorded & feed Adaptation (7.4), but do NOT demote level on day 0.
 * - Incomplete new ayah => return null (no ayah_progress record created), errors still kept in session.
 */
export function createFirstMemorizationState(params: {
  key: AyahKey;
  memorizedLocalDate: LocalDateStr;
  evaluatedAtIso?: string;
  isComplete: boolean;
  confirmedErrors: number;
  wordCount: number;
  restWeekdays?: number[];
  sourceId?: string;
  contentVersion?: string;
}): ReviewState | null {
  if (!params.isComplete) return null;
  const dueDate = shiftOffRestDay(
    addDays(params.memorizedLocalDate, 1),
    params.restWeekdays ?? []
  );
  return {
    key: params.key,
    level: MasteryLevel.NEW,
    intervalDays: 1,
    dueDate,
    lastReviewDate: params.memorizedLocalDate,
    lastEvaluatedAtIso: params.evaluatedAtIso ?? `${params.memorizedLocalDate}T12:00:00.000Z`,
    consecutiveConsolidations: 0,
    weakExitSuccesses: 0,
    totalConfirmedErrors: params.confirmedErrors,
    memorizedDate: params.memorizedLocalDate,
    wordCount: params.wordCount,
    lastOutcome: null,
    sourceId: params.sourceId ?? 'synthetic-demo-hafs',
    contentVersion: params.contentVersion ?? 'demo-1.8.0',
  };
}

/**
 * Late resolution of a pending error (Section 7.3 + q-02, EVAL-005..008, LATE-001..002):
 * - READ_CORRECTLY never upgrades retroactively (EVAL-007).
 * - Already applied error is idempotent (EVAL-008).
 * - If a newer assessed review exists after the original review, record only (EVAL-006, LATE-002).
 * - Otherwise recompute from stateBefore with total confirmed errors and date = confirmLocalDate (no double demotion!).
 */
export function resolveLateError(params: {
  error: RecitationError;
  decision: 'CONFIRMED_ERROR' | 'READ_CORRECTLY';
  confirmLocalDate: LocalDateStr;
  confirmAtIso?: string;
  currentState: ReviewState;
  originalHistory: ReviewHistoryEntry;
  hasLaterAssessedReview: boolean;
  restWeekdays?: number[];
}): {
  updatedError: RecitationError;
  nextState: ReviewState;
  appliedToCurrentState: boolean;
  note: string;
} {
  const confirmAtIso = params.confirmAtIso ?? `${params.confirmLocalDate}T12:00:00.000Z`;

  // Idempotency guard (EVAL-008)
  if (params.error.appliedAtIso !== null || params.error.decision !== 'UNDECIDED') {
    return {
      updatedError: params.error,
      nextState: params.currentState,
      appliedToCurrentState: false,
      note: 'تم حسم هذا الموضع مسبقاً ولا يُحتسب مرتين.',
    };
  }

  // READ_CORRECTLY never upgrades retroactively (EVAL-007)
  if (params.decision === 'READ_CORRECTLY') {
    return {
      updatedError: {
        ...params.error,
        decision: 'READ_CORRECTLY',
        decidedAtIso: confirmAtIso,
        decidedLocalDate: params.confirmLocalDate,
        appliedAtIso: confirmAtIso,
      },
      nextState: params.currentState,
      appliedToCurrentState: false,
      note: 'سُجل القرار «قرأت صحيحاً» دون رفع بأثر رجعي.',
    };
  }

  // Later assessed review already superseded it (EVAL-006, LATE-002)
  if (params.hasLaterAssessedReview || !params.originalHistory.stateBefore) {
    return {
      updatedError: {
        ...params.error,
        decision: 'CONFIRMED_ERROR',
        decidedAtIso: confirmAtIso,
        decidedLocalDate: params.confirmLocalDate,
        appliedAtIso: confirmAtIso,
      },
      nextState: params.currentState,
      appliedToCurrentState: false,
      note: 'سُجل تأكيد الخطأ المتأخر في السجل دون تغيير الحالة الحالية لوجود مراجعة مقيّمة أحدث.',
    };
  }

  // Recompute original review from stateBefore with combined confirmed errors (q-02, LATE-001, EVAL-005)
  const combinedErrors = params.originalHistory.confirmedErrors + 1;
  const recomputed = applyReview({
    state: params.originalHistory.stateBefore,
    confirmedErrors: combinedErrors,
    highestHint: params.originalHistory.highestHint,
    isComplete: true,
    hasPending: false,
    evaluatedLocalDate: params.confirmLocalDate,
    evaluatedAtIso: confirmAtIso,
    restWeekdays: params.restWeekdays ?? [],
  });

  return {
    updatedError: {
      ...params.error,
      decision: 'CONFIRMED_ERROR',
      decidedAtIso: confirmAtIso,
      decidedLocalDate: params.confirmLocalDate,
      appliedAtIso: confirmAtIso,
    },
    nextState: recomputed.nextState,
    appliedToCurrentState: true,
    note: `أُعيد حساب نتيجة المراجعة من حالتها السابقة بمجموع (${combinedErrors}) أخطاء مؤكدة من تاريخ التأكيد.`,
  };
}

/**
 * Backlog priority comparator (Section 7.3 + QUE-001..004):
 * 1. WEAK first
 * 2. Higher overdue ratio = overdueDays / scheduledIntervalAtDue
 * 3. Higher overdueDays
 * 4. Mushaf order (surahNumber, ayahNumber)
 */
export function sortDueQueue(items: ReviewState[], today: LocalDateStr): ReviewState[] {
  return [...items].sort((a, b) => {
    const aWeak = a.level === MasteryLevel.WEAK ? 0 : 1;
    const bWeak = b.level === MasteryLevel.WEAK ? 0 : 1;
    if (aWeak !== bWeak) return aWeak - bWeak;

    const aOverdue = Math.max(0, diffDays(today, a.dueDate));
    const bOverdue = Math.max(0, diffDays(today, b.dueDate));

    const aRatio = a.intervalDays > 0 ? aOverdue / a.intervalDays : aOverdue;
    const bRatio = b.intervalDays > 0 ? bOverdue / b.intervalDays : bOverdue;
    if (Math.abs(aRatio - bRatio) > 1e-9) return bRatio - aRatio;

    if (aOverdue !== bOverdue) return bOverdue - aOverdue;

    if (a.key.surahNumber !== b.key.surahNumber) {
      return a.key.surahNumber - b.key.surahNumber;
    }
    return a.key.ayahNumber - b.key.ayahNumber;
  });
}

/**
 * Groups selected due items with contiguous ayahs kept together for display (q-04),
 * keeping groups containing WEAK items first.
 */
export function groupForDisplay(selected: ReviewState[]): ReviewState[][] {
  if (selected.length === 0) return [];
  const byMushaf = [...selected].sort((a, b) =>
    a.key.surahNumber !== b.key.surahNumber
      ? a.key.surahNumber - b.key.surahNumber
      : a.key.ayahNumber - b.key.ayahNumber
  );

  const groups: ReviewState[][] = [];
  let current: ReviewState[] = [byMushaf[0]];
  for (let i = 1; i < byMushaf.length; i++) {
    const prev = byMushaf[i - 1];
    const next = byMushaf[i];
    if (
      prev.key.riwayaId === next.key.riwayaId &&
      prev.key.surahNumber === next.key.surahNumber &&
      next.key.ayahNumber === prev.key.ayahNumber + 1
    ) {
      current.push(next);
    } else {
      groups.push(current);
      current = [next];
    }
  }
  groups.push(current);

  return groups.sort((gA, gB) => {
    const aHasWeak = gA.some((x) => x.level === MasteryLevel.WEAK) ? 0 : 1;
    const bHasWeak = gB.some((x) => x.level === MasteryLevel.WEAK) ? 0 : 1;
    return aHasWeak - bHasWeak;
  });
}

/** Computes highest hint by severity (HINT-008 persistence rule) */
export function maxHint(a: HintLevel, b: HintLevel): HintLevel {
  const rank: Record<HintLevel, number> = {
    [HintLevel.NONE]: 0,
    [HintLevel.TOPIC]: 1,
    [HintLevel.KEYWORD]: 2,
    [HintLevel.AYAH_START]: 3,
    [HintLevel.FORGOTTEN_PART]: 4,
    [HintLevel.FULL_REVEAL]: 5,
  };
  return rank[a] >= rank[b] ? a : b;
}

/** Calculates whether a session item should be evaluated independently under Section 11.4 */
export function evaluateSessionItem(item: SessionItem, state: ReviewState): ApplyReviewResult {
  const isComplete = item.completion === 'COMPLETED';
  const hasPending = item.judgment === 'PENDING' || item.pendingCount > 0;
  return applyReview({
    state,
    confirmedErrors: item.confirmedErrors,
    highestHint: item.highestHint,
    isComplete,
    hasPending,
    evaluatedLocalDate: item.evaluatedLocalDate ?? state.dueDate,
    evaluatedAtIso: item.evaluatedAtIso ?? undefined,
  });
}
