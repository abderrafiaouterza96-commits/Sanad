/**
 * SANAD v1.8 — Incremental Persistence, Session Recovery & Pending Retention
 * Implements Section 11.4, Section 8.4 (rest-day-safe streak), SES-001..004, PEND-001..003.
 */

import {
  ayahKeyToString,
  type SanadAppState,
  SessionStatus,
  type LocalDateStr,
} from './types';
import { addDays, compareDates, countMissedLearningDays, diffDays, isRestDay, todayLocalDate } from './dateUtils';
import { applyReview, createFirstMemorizationState } from './spacedRepetition';
import { updateAdaptationState } from './adaptation';

const STORAGE_KEY = 'sanad_v1_8_local_state';

export function loadAppState(): SanadAppState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SanadAppState;
    if (!parsed || typeof parsed !== 'object' || !parsed.settings) return null;
    // Ensure Hafs remains sole active riwaya in v1.8
    parsed.settings.activeRiwaya = 'hafs';
    return parsed;
  } catch {
    return null;
  }
}

export function saveAppState(state: SanadAppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Handle storage quota gracefully
  }
}

export function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Computes active learning streak ending at `today` (Section 8.4 & 7.5):
 * Rest days do NOT break the streak!
 */
export function calculateStreakDays(state: SanadAppState, today: LocalDateStr = todayLocalDate()): number {
  let streak = 0;
  for (let i = 0; i < 365; i++) {
    const day = addDays(today, -i);
    const stat = state.dailyStats[`${state.settings.activeRiwaya}:${day}`];
    if (stat?.isCompletedDay) {
      streak++;
      continue;
    }
    const rest =
      stat?.isRestDay ??
      isRestDay(day, state.settings.restWeekdays, new Set(), state.settings.learningDayHistory);
    if (rest) {
      // Rest days never break streak
      continue;
    }
    // Today still open? Allow checking yesterday without breaking immediately
    if (i === 0) continue;
    break;
  }
  return streak;
}

/**
 * Computes real missed scheduled learning days strictly between the most recent
 * completed session date (or active dailyStats date) and `today` (Section 7.4 rule 4).
 * Rest days (including Friday when configured) are NEVER counted as missed.
 */
export function computeMissedLearningDaysSinceLastActivity(
  state: SanadAppState,
  today: LocalDateStr = todayLocalDate()
): number {
  let latestActive: LocalDateStr | null = null;

  for (const s of state.sessions) {
    if (s.appliedAtIso !== null && compareDates(s.startedLocalDate, today) < 0) {
      if (!latestActive || compareDates(s.startedLocalDate, latestActive) > 0) {
        latestActive = s.startedLocalDate;
      }
    }
  }
  for (const st of Object.values(state.dailyStats)) {
    if (
      st.riwayaId === state.settings.activeRiwaya &&
      st.isCompletedDay &&
      compareDates(st.date, today) < 0
    ) {
      if (!latestActive || compareDates(st.date, latestActive) > 0) {
        latestActive = st.date;
      }
    }
  }

  if (!latestActive) return 0;
  return countMissedLearningDays(
    latestActive,
    today,
    state.settings.restWeekdays,
    new Set(),
    state.settings.learningDayHistory
  );
}

/**
 * Validates and migrates a restored backup payload according to schema_version (Section 13.2).
 * Rejects unsupported future versions or malformed state envelopes.
 */
export function applyBackupSchemaMigration(
  raw: unknown,
  headerSchemaVersion: number
): SanadAppState {
  const CURRENT_SCHEMA_VERSION = 1;
  if (!Number.isInteger(headerSchemaVersion) || headerSchemaVersion < 1) {
    throw new Error('إصدار مخطط النسخة الاحتياطية غير صالح.');
  }
  if (headerSchemaVersion > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `إصدار النسخة الاحتياطية (${headerSchemaVersion}) أحدث من الإصدار المدعوم (${CURRENT_SCHEMA_VERSION}). حدّث التطبيق أولاً.`
    );
  }
  if (!raw || typeof raw !== 'object') {
    throw new Error('محتوى النسخة الاحتياطية تالف أو فارغ.');
  }
  const obj = raw as Partial<SanadAppState>;
  if (!obj.settings || typeof obj.progress !== 'object' || !Array.isArray(obj.sessions)) {
    throw new Error('بنية البيانات داخل النسخة لا تطابق مخطط سَنَد.');
  }

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    settings: {
      ...obj.settings,
      activeRiwaya: 'hafs',
      reciterId: obj.settings.reciterId ?? 'alafasy',
      selectedSurahs: obj.settings.selectedSurahs ?? [1, 112, 113, 114],
      tafsirFontSize: obj.settings.tafsirFontSize ?? 'md',
      goalTitle: obj.settings.goalTitle ?? 'إتقان جزء عمّ',
      goalTargetAyahs: obj.settings.goalTargetAyahs ?? 564,
    },
    progress: obj.progress ?? {},
    sessions: obj.sessions ?? [],
    sessionItems: Array.isArray(obj.sessionItems) ? obj.sessionItems : [],
    errors: Array.isArray(obj.errors) ? obj.errors : [],
    history: Array.isArray(obj.history) ? obj.history : [],
    adaptation: obj.adaptation!,
    dailyStats: obj.dailyStats ?? {},
    dailyPlans: obj.dailyPlans ?? {},
    corrections: Array.isArray(obj.corrections) ? obj.corrections : [],
    importedMeta: obj.importedMeta ?? null,
    importedAyahTexts: obj.importedAyahTexts ?? {},
  };
}

/**
 * Purges expired pending items older than `retentionDays` (default 30) per Section 11.4 (PEND-001).
 * Deletes recognized text, expected token, and confidence, closes as CLOSED_UNASSESSED_FINAL,
 * and NEVER modifies mastery level or review due date.
 */
export function purgeExpiredPendingErrors(
  state: SanadAppState,
  today: LocalDateStr = todayLocalDate()
): { nextState: SanadAppState; purgedCount: number } {
  let purgedCount = 0;
  const nowIso = new Date().toISOString();
  const nextErrors = state.errors.map((err) => {
    if (err.decision !== 'UNDECIDED') return err;
    const ageDays = diffDays(today, err.createdLocalDate);
    if (ageDays >= state.settings.pendingRetentionDays) {
      purgedCount++;
      return {
        ...err,
        expectedToken: null,
        recognizedToken: null,
        confidence: null,
        decision: 'CLOSED_UNASSESSED_FINAL' as const,
        decidedAtIso: nowIso,
        decidedLocalDate: today,
      };
    }
    return err;
  });

  if (purgedCount === 0) return { nextState: state, purgedCount: 0 };
  return {
    nextState: { ...state, errors: nextErrors },
    purgedCount,
  };
}

/**
 * Manual immediate purge of all pending items (Section 11.4, PEND-002).
 * Keeps minimal audit record; never mutates mastery or schedule.
 */
export function purgeAllPendingErrorsManually(
  state: SanadAppState,
  today: LocalDateStr = todayLocalDate()
): { nextState: SanadAppState; purgedCount: number } {
  let purgedCount = 0;
  const nowIso = new Date().toISOString();
  const nextErrors = state.errors.map((err) => {
    if (err.decision !== 'UNDECIDED') return err;
    purgedCount++;
    return {
      ...err,
      expectedToken: null,
      recognizedToken: null,
      confidence: null,
      decision: 'CLOSED_UNASSESSED_FINAL' as const,
      decidedAtIso: nowIso,
      decidedLocalDate: today,
    };
  });

  return {
    nextState: { ...state, errors: nextErrors },
    purgedCount,
  };
}

/**
 * Closes any open incomplete session left after a force-close (Section 11.4 item 4, SES-001, DATE-002).
 * Evaluates each item independently using its OWN evaluatedLocalDate (never closure date!).
 */
export function recoverOpenSessions(
  state: SanadAppState,
  today: LocalDateStr = todayLocalDate()
): { nextState: SanadAppState; recoveredCount: number } {
  const openSessions = state.sessions.filter(
    (s) => s.status === SessionStatus.INCOMPLETE && s.appliedAtIso === null
  );
  if (openSessions.length === 0) return { nextState: state, recoveredCount: 0 };

  let nextProgress = { ...state.progress };
  const nextHistory = [...state.history];
  let nextAdaptation = { ...state.adaptation };
  const nowIso = new Date().toISOString();

  const nextSessions = state.sessions.map((session) => {
    if (session.status !== SessionStatus.INCOMPLETE || session.appliedAtIso !== null) {
      return session;
    }

    const items = state.sessionItems.filter((it) => it.sessionUuid === session.sessionUuid);
    let sessionConfirmedErrors = 0;

    for (const item of items) {
      if (item.appliedAtIso !== null) continue;
      sessionConfirmedErrors += item.confirmedErrors;
      const evalDate = item.evaluatedLocalDate ?? session.startedLocalDate;
      const keyStr = ayahKeyToString(item.key);

      if (item.type === 'NEW') {
        if (!nextProgress[keyStr]) {
          const created = createFirstMemorizationState({
            key: item.key,
            memorizedLocalDate: evalDate,
            evaluatedAtIso: item.evaluatedAtIso ?? nowIso,
            isComplete: item.completion === 'COMPLETED',
            confirmedErrors: item.confirmedErrors,
            wordCount: item.wordCount,
            restWeekdays: state.settings.restWeekdays,
          });
          if (created) nextProgress[keyStr] = created;
        }
      } else {
        const current = nextProgress[keyStr];
        if (current) {
          const res = applyReview({
            state: current,
            confirmedErrors: item.confirmedErrors,
            highestHint: item.highestHint,
            isComplete: item.completion === 'COMPLETED',
            hasPending: item.judgment === 'PENDING' || item.pendingCount > 0,
            evaluatedLocalDate: evalDate,
            evaluatedAtIso: item.evaluatedAtIso ?? nowIso,
            restWeekdays: state.settings.restWeekdays,
          });
          if (res.stateChanged) {
            nextProgress[keyStr] = res.nextState;
            nextHistory.unshift({
              id: `hist-${generateUuidV4().slice(0, 8)}`,
              sessionUuid: session.sessionUuid,
              key: item.key,
              reviewLocalDate: evalDate,
              evaluatedAtIso: item.evaluatedAtIso ?? nowIso,
              outcome: res.outcome,
              confirmedErrors: item.confirmedErrors,
              pendingCount: item.pendingCount,
              highestHint: item.highestHint,
              stateBefore: current,
              stateAfter: res.nextState,
              adaptationLevelApplied: nextAdaptation.level,
              adaptationReason: 'استعادة جلسة مقطوعة — تقييم كل موضع بتاريخ تقييمه الأصلي',
              decisionNote: 'أُغلقت الجلسة غير المكتملة دون احتسابها لرفع التعليق.',
              isLateResolutionRecord: false,
              originalHistoryId: null,
            });
          }
        }
      }
    }

    // Tightening only (incomplete session can never lift AdaptationLevel!)
    nextAdaptation = updateAdaptationState({
      current: nextAdaptation,
      confirmedErrors: sessionConfirmedErrors,
      missedLearningDays: 0,
      sessionStatus: SessionStatus.INCOMPLETE,
      isNewOnlySession: session.isNewOnly,
      today,
    });

    return {
      ...session,
      endedAtIso: nowIso,
      appliedAtIso: nowIso,
      isRecoveryClosure: true,
      confirmedErrorCount: sessionConfirmedErrors,
    };
  });

  const nextItems = state.sessionItems.map((it) =>
    it.appliedAtIso === null &&
    openSessions.some((s) => s.sessionUuid === it.sessionUuid)
      ? { ...it, appliedAtIso: nowIso }
      : it
  );

  return {
    nextState: {
      ...state,
      progress: nextProgress,
      sessions: nextSessions,
      sessionItems: nextItems,
      history: nextHistory,
      adaptation: nextAdaptation,
    },
    recoveredCount: openSessions.length,
  };
}
