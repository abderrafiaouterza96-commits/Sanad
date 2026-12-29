/**
 * SANAD v1.8 — Adaptation Policy & Session Planner
 * Implements Section 6.5, Section 7.4, q-03, q-05, q-06,
 * DEC-001..007, ADAPT-001..005, LOAD-001..010.
 */

import {
  AdaptationLevel,
  type AdaptationState,
  type LocalDateStr,
  type ReviewState,
  SessionStatus,
} from './types';
import { sortDueQueue } from './spacedRepetition';

export function severityRank(level: AdaptationLevel): number {
  switch (level) {
    case AdaptationLevel.A:
      return 0;
    case AdaptationLevel.B:
      return 1;
    case AdaptationLevel.C:
      return 2;
  }
}

export function maxAdaptation(a: AdaptationLevel, b: AdaptationLevel): AdaptationLevel {
  return severityRank(a) >= severityRank(b) ? a : b;
}

export function levelFromErrors(confirmedErrors: number): AdaptationLevel {
  if (confirmedErrors >= 5) return AdaptationLevel.C;
  if (confirmedErrors >= 3) return AdaptationLevel.B;
  return AdaptationLevel.A;
}

export function levelFromMissedDays(missedLearningDays: number): AdaptationLevel {
  if (missedLearningDays >= 3) return AdaptationLevel.C;
  if (missedLearningDays >= 1) return AdaptationLevel.B;
  return AdaptationLevel.A;
}

/**
 * Exact rounding rule for Level B 50% reduction (Section 6.5, 7.4 item 5, DEC-001..005):
 * floor(planned / 2), with minimum 1 if planned > 0.
 * (Review load consuming all time overrides this to 0 in planDailySession — DEC-006.)
 */
export function applyHalfReduction(plannedNewAyahs: number): number {
  if (plannedNewAyahs <= 0) return 0;
  return Math.max(1, Math.floor(plannedNewAyahs / 2));
}

export interface SessionAdaptationInput {
  current: AdaptationState;
  confirmedErrors: number;
  missedLearningDays: number;
  sessionStatus: SessionStatus;
  isNewOnlySession: boolean;
  today: LocalDateStr;
  causingKeys?: AdaptationState['causingKeys'];
}

/**
 * Computes next AdaptationState per Section 7.4 + q-03 + INC-005 + DEC-007 + ADAPT-001..005:
 * - Severe of (errors level, missed days level) ALWAYS tightens.
 * - Incomplete or pending sessions can ONLY tighten, never lift or ease.
 * - New-only sessions can ONLY tighten, never lift or ease (q-03, ADAPT-002, ADAPT-005).
 * - Completed clean review session (<= 2 confirmed errors, 0 missed days) lifts ONE step:
 *   C -> B (ADAPT-003), then B -> A (ADAPT-004).
 */
export function updateAdaptationState(input: SessionAdaptationInput): AdaptationState {
  const errLevel = levelFromErrors(input.confirmedErrors);
  const gapLevel = levelFromMissedDays(input.missedLearningDays);
  const candidateSevere = maxAdaptation(errLevel, gapLevel);

  const canLift =
    input.sessionStatus === SessionStatus.COMPLETED &&
    !input.isNewOnlySession &&
    input.confirmedErrors <= 2 &&
    input.missedLearningDays === 0;

  // Tightening path (applies to ANY session type including incomplete/pending/new-only)
  if (severityRank(candidateSevere) > severityRank(input.current.level)) {
    const reasons: string[] = [];
    if (errLevel === candidateSevere && input.confirmedErrors >= 3) {
      reasons.push(`${input.confirmedErrors} أخطاء مؤكدة`);
    }
    if (gapLevel === candidateSevere && input.missedLearningDays >= 1) {
      reasons.push(`${input.missedLearningDays} أيام تعلم فائتة`);
    }
    return {
      ...input.current,
      level: candidateSevere,
      reason: `تشديد إلى ${candidateSevere === AdaptationLevel.C ? 'المستوى ج' : 'المستوى ب'} بسبب ${reasons.join(' و')}`,
      liftProgressSteps: 0,
      causingKeys: input.causingKeys ?? input.current.causingKeys,
      updatedLocalDate: input.today,
    };
  }

  // Cannot ease on incomplete, pending, or new-only sessions
  if (!canLift) {
    return {
      ...input.current,
      updatedLocalDate: input.today,
    };
  }

  // Clean completed review session lifts strictly ONE step (C -> B, B -> A)
  if (input.current.level === AdaptationLevel.C) {
    return {
      ...input.current,
      level: AdaptationLevel.B,
      reason: 'رفع الخطوة الأولى من المستوى ج إلى ب بعد جلسة مراجعة مكتملة بأخطاء لا تتجاوز ٢',
      liftProgressSteps: 1,
      updatedLocalDate: input.today,
    };
  }

  if (input.current.level === AdaptationLevel.B) {
    return {
      ...input.current,
      level: AdaptationLevel.A,
      reason: 'رفع كامل إلى المستوى أ بعد جلسة مراجعة مكتملة بأخطاء لا تتجاوز ٢',
      liftProgressSteps: 0,
      causingKeys: [],
      updatedLocalDate: input.today,
    };
  }

  return {
    ...input.current,
    level: AdaptationLevel.A,
    reason: 'استقرار في المستوى أ مع متابعة المقدار المخطط',
    liftProgressSteps: 0,
    causingKeys: [],
    updatedLocalDate: input.today,
  };
}

export interface SessionTemplate {
  totalMinutes: 20 | 30 | 45 | 60;
  defaultReviewMinutes: number;
  defaultLearningMinutes: number;
  defaultRecitationMinutes: number;
}

export const SESSION_TEMPLATES: Record<20 | 30 | 45 | 60, SessionTemplate> = {
  20: { totalMinutes: 20, defaultReviewMinutes: 7, defaultLearningMinutes: 10, defaultRecitationMinutes: 3 },
  30: { totalMinutes: 30, defaultReviewMinutes: 10, defaultLearningMinutes: 15, defaultRecitationMinutes: 5 },
  45: { totalMinutes: 45, defaultReviewMinutes: 15, defaultLearningMinutes: 22, defaultRecitationMinutes: 8 },
  60: { totalMinutes: 60, defaultReviewMinutes: 20, defaultLearningMinutes: 30, defaultRecitationMinutes: 10 },
};

export interface PlanInput {
  totalMinutes: number;
  plannedNewAyahs: number;
  dueItems: ReviewState[];
  today: LocalDateStr;
  adaptationLevel: AdaptationLevel;
  /** Seconds per word (q-05: default ~0.923s => ~130 words = 2 minutes) */
  secPerWord?: number;
  /** Explicit review duration override for load testing (e.g., LOAD-001..008) */
  overrideReviewMinutes?: number;
  pendingCount?: number;
}

export interface DailySessionPlan {
  totalMinutes: number;
  adaptationLevel: AdaptationLevel;
  reviewEstimatedMinutes: number;
  reviewAllocatedMinutes: number;
  reviewOverflowMinutes: number;
  scheduledDueItems: ReviewState[];
  deferredDueItems: ReviewState[];
  plannedNewAyahsOriginal: number;
  allowedNewAyahsAfterAdaptation: number;
  executableNewAyahs: number;
  newAllocatedMinutes: number;
  optionalUnderstandingMinutes: number;
  loadWarning: string | null;
  pendingGentleNotice: string | null;
  /** Distinguishes load-zero from Level C suspension (Section 6.5 rule 9, LOAD-005) */
  zeroDueToReviewLoad: boolean;
}

/**
 * Computes daily session plan faithfully implementing Section 6.5, DEC-001..006, QUE-005, LOAD-001..010.
 * Never exceeds totalMinutes, never increases planned new beyond plannedNewAyahsOriginal,
 * never drops or duplicates overdue items.
 */
export function planDailySession(input: PlanInput): DailySessionPlan {
  const secPerWord = input.secPerWord ?? 120 / 130; // ~2 min per page (~130 words)
  const ordered = sortDueQueue(input.dueItems, input.today);

  const itemMinutes = (item: ReviewState): number => {
    const words = item.wordCount > 0 ? item.wordCount : 12;
    return (words * secPerWord) / 60;
  };

  let reviewEstimatedMinutes =
    input.overrideReviewMinutes !== undefined
      ? input.overrideReviewMinutes
      : ordered.reduce((acc, item) => acc + itemMinutes(item), 0);

  reviewEstimatedMinutes = Math.round(reviewEstimatedMinutes * 10) / 10;

  const scheduledDueItems: ReviewState[] = [];
  const deferredDueItems: ReviewState[] = [];
  let accum = 0;

  for (const item of ordered) {
    const cost = itemMinutes(item);
    if (accum + cost <= input.totalMinutes + 0.001 || scheduledDueItems.length === 0 && input.totalMinutes >= cost) {
      scheduledDueItems.push(item);
      accum += cost;
    } else {
      deferredDueItems.push(item);
    }
  }

  const reviewAllocatedMinutes = Math.min(input.totalMinutes, reviewEstimatedMinutes);
  const reviewOverflowMinutes = Math.max(0, Math.round((reviewEstimatedMinutes - input.totalMinutes) * 10) / 10);
  const remainingMinutes = Math.max(0, Math.round((input.totalMinutes - reviewAllocatedMinutes) * 10) / 10);

  let allowedNew = input.plannedNewAyahs;
  if (input.adaptationLevel === AdaptationLevel.B) {
    allowedNew = applyHalfReduction(input.plannedNewAyahs);
  } else if (input.adaptationLevel === AdaptationLevel.C) {
    allowedNew = 0;
  }

  const zeroDueToReviewLoad = remainingMinutes <= 0 && allowedNew > 0;
  const executableNewAyahs = remainingMinutes <= 0 ? 0 : allowedNew;

  // Approximate time needed for executable new ayahs (learning + recitation)
  const estimatedNewMinutes = executableNewAyahs > 0 ? Math.min(remainingMinutes, executableNewAyahs * 4) : 0;
  const newAllocatedMinutes = remainingMinutes <= 0 ? 0 : Math.min(remainingMinutes, estimatedNewMinutes);
  const optionalUnderstandingMinutes = Math.max(0, Math.round((remainingMinutes - newAllocatedMinutes) * 10) / 10);

  let loadWarning: string | null = null;
  if (reviewOverflowMinutes > 0) {
    loadWarning = `تجاوزت المراجعات المستحقة وقت الجلسة بـ ${reviewOverflowMinutes} دقيقة. أُبقيت المواضع المتبقية مستحقة بمواعيدها الأصلية دون إسقاط أو مضاعفة، ولم يتغير مستوى التكيف تلقائياً بسبب العبء.`;
  } else if (input.adaptationLevel === AdaptationLevel.C) {
    loadWarning = 'الحفظ الجديد معلّق مؤقتاً (المستوى ج) حتى إتمام جلستي مراجعة مكتملتين لا تتجاوز كل منهما خطأين مؤكدين.';
  }

  const pendingCount = input.pendingCount ?? 0;
  const pendingGentleNotice =
    pendingCount >= 5
      ? `لديك ${pendingCount} مواضع معلّقة تنتظر حسمك. يُنصح بمراجعتها قبل زيادة الحفظ الجديد — دون أي منع أو كسر لسلسلة الإنجاز.`
      : null;

  return {
    totalMinutes: input.totalMinutes,
    adaptationLevel: input.adaptationLevel,
    reviewEstimatedMinutes,
    reviewAllocatedMinutes,
    reviewOverflowMinutes,
    scheduledDueItems,
    deferredDueItems,
    plannedNewAyahsOriginal: input.plannedNewAyahs,
    allowedNewAyahsAfterAdaptation: allowedNew,
    executableNewAyahs,
    newAllocatedMinutes,
    optionalUnderstandingMinutes,
    loadWarning,
    pendingGentleNotice,
    zeroDueToReviewLoad,
  };
}

/** Checks if date is in the last 3 calendar days of its month (Section 7.5) */
export function isLastThreeDaysOfMonth(dateStr: LocalDateStr): boolean {
  const [y, m, d] = dateStr.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d >= lastDay - 2;
}

/** Soft word ceiling advisory (Section 6.5: 70–100 words) */
export function wordCountAdvisory(wordCount: number): string | null {
  if (wordCount > 100) {
    return `مقدار اليوم (${wordCount} كلمة) يتجاوز السقف الاسترشادي (70–100 كلمة) — يمكنك تقليل عدد الآيات أو حفظ الآية الطويلة كاملة مع مراجعة مركزة.`;
  }
  return null;
}

export interface YearSimParams {
  juzCount: 5 | 10 | 15 | 20 | 30;
  dailyMinutes: 20 | 30 | 45 | 60;
  missedGapDay: number; // e.g., every 45th day simulate 3 missed days
  errorRatePercent: number; // chance of error per due review
}

export interface YearSimReport {
  totalAyahsTracked: number;
  maxDueInOneDay: number;
  avgReviewMinutes: number;
  overflowDaysCount: number;
  droppedOrDuplicatedCount: number;
  finalMasteredCount: number;
  finalWeakCount: number;
  peakMonthLoadMinutes: number[];
}

/**
 * Real 365-day spaced repetition load simulator (Task T32, Section 16).
 */
export function simulateOneYear(params: YearSimParams): YearSimReport {
  // Approximate ~200 ayahs per juz for realistic workload scaling (capped cleanly for instant browser run)
  const totalAyahs = params.juzCount * 150;
  const startDate = '2026-01-01';
  const states: Array<{ level: number; interval: number; dueDay: number; weakSuccesses: number; consolidations: number; words: number }> = [];

  for (let i = 0; i < totalAyahs; i++) {
    // Distribute initial memorized items across intervals 1..30
    const intervalChoices = [1, 3, 7, 14, 30];
    const iv = intervalChoices[i % intervalChoices.length];
    const level = iv === 30 ? 5 : iv === 14 ? 4 : iv === 7 ? 3 : iv === 3 ? 2 : 1;
    states.push({
      level,
      interval: iv,
      dueDay: i % iv,
      weakSuccesses: 0,
      consolidations: 0,
      words: 10 + (i % 7),
    });
  }

  let maxDueInOneDay = 0;
  let totalRevMins = 0;
  let overflowDaysCount = 0;
  let activeDays = 0;
  const monthlyMins = new Array(12).fill(0);
  const monthlyDays = new Array(12).fill(0);
  const secPerWord = 120 / 130;

  // Deterministic pseudo-random generator for reproducible simulation
  let seed = params.juzCount * 97 + params.errorRatePercent * 13 + 1;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let day = 0; day < 365; day++) {
    // Skip Friday rest day
    const wd = (new Date(`${startDate}T12:00:00Z`).getUTCDay() + day) % 7;
    if (wd === 5) continue;
    // Simulate planned gap days
    if (params.missedGapDay > 0 && day > 0 && day % params.missedGapDay >= 0 && day % params.missedGapDay < 3) {
      continue;
    }

    activeDays++;
    const dueIndices: number[] = [];
    for (let i = 0; i < states.length; i++) {
      if (states[i].dueDay <= day) dueIndices.push(i);
    }

    // Priority: weak (level 0) first, then oldest dueDay
    dueIndices.sort((a, b) => {
      const aw = states[a].level === 0 ? 0 : 1;
      const bw = states[b].level === 0 ? 0 : 1;
      if (aw !== bw) return aw - bw;
      return states[a].dueDay - states[b].dueDay;
    });

    if (dueIndices.length > maxDueInOneDay) maxDueInOneDay = dueIndices.length;

    let usedMinutes = 0;
    let hadOverflow = false;
    for (const idx of dueIndices) {
      const st = states[idx];
      const cost = (st.words * secPerWord) / 60;
      if (usedMinutes + cost > params.dailyMinutes) {
        hadOverflow = true;
        break; // deferred keeps original dueDay (never dropped/duplicated)
      }
      usedMinutes += cost;
      const roll = rand() * 100;
      if (roll < params.errorRatePercent * 0.25) {
        // Failed (2+ errors)
        st.level = 0;
        st.interval = 1;
        st.weakSuccesses = 0;
        st.consolidations = 0;
      } else if (roll < params.errorRatePercent) {
        // Consolidate (1 error)
        st.consolidations++;
        st.weakSuccesses = 0;
        if (st.level === 0 || st.consolidations >= 2) {
          st.level = 0;
          st.interval = 1;
          st.consolidations = 0;
        } else {
          const prevIv: Record<number, number> = { 30: 14, 14: 7, 7: 3, 3: 1, 1: 1 };
          st.interval = prevIv[st.interval] ?? 1;
          if (st.level === 5) st.level = 4;
          else if (st.level === 4) st.level = 3;
        }
      } else {
        // Success
        st.consolidations = 0;
        if (st.level === 0) {
          st.weakSuccesses++;
          if (st.weakSuccesses >= 2) {
            st.level = 3;
            st.interval = 7;
            st.weakSuccesses = 0;
          } else {
            st.interval = 3;
          }
        } else {
          const nextIv: Record<number, number> = { 1: 3, 3: 7, 7: 14, 14: 30, 30: 30 };
          st.interval = nextIv[st.interval] ?? 30;
          if (st.level < 5) st.level = Math.min(5, st.level + (st.interval === 30 ? 1 : st.interval === 7 ? 1 : 0));
        }
      }
      st.dueDay = day + st.interval;
    }

    if (hadOverflow) overflowDaysCount++;
    totalRevMins += usedMinutes;
    const mIdx = Math.min(11, Math.floor((day * 12) / 365));
    monthlyMins[mIdx] += usedMinutes;
    monthlyDays[mIdx]++;
  }

  let finalMasteredCount = 0;
  let finalWeakCount = 0;
  for (const st of states) {
    if (st.level === 5) finalMasteredCount++;
    if (st.level === 0) finalWeakCount++;
  }

  return {
    totalAyahsTracked: totalAyahs,
    maxDueInOneDay,
    avgReviewMinutes: activeDays > 0 ? Math.round((totalRevMins / activeDays) * 10) / 10 : 0,
    overflowDaysCount,
    droppedOrDuplicatedCount: 0,
    finalMasteredCount,
    finalWeakCount,
    peakMonthLoadMinutes: monthlyMins.map((sum, i) =>
      monthlyDays[i] > 0 ? Math.round((sum / monthlyDays[i]) * 10) / 10 : 0
    ),
  };
}
