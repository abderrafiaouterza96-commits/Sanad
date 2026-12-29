import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Eye,
  Flag,
  Headphones,
  HelpCircle,
  Layers,
  Link2,
  Lock,
  Network,
  Trash2,
} from 'lucide-react';
import {
  ADAPTATION_LABELS_AR,
  ayahKeyToString,
  HINT_LABELS_AR,
  HintLevel,
  MANDATORY_RECITATION_DISCLAIMER_AR,
  MASTERY_LABELS_AR,
  MasteryLevel,
  OUTCOME_LABELS_AR,
  type RecitationError,
  type ReviewHistoryEntry,
  ReviewOutcome,
  type ReviewState,
  type SanadAppState,
  SessionStatus,
} from '../domain/types';
import { compareDates, isRestDay, todayLocalDate } from '../domain/dateUtils';
import {
  applyReview,
  createFirstMemorizationState,
  groupForDisplay,
  maxHint,
  resolveLateError,
} from '../domain/spacedRepetition';
import {
  isLastThreeDaysOfMonth,
  planDailySession,
  SESSION_TEMPLATES,
  updateAdaptationState,
  wordCountAdvisory,
} from '../domain/adaptation';
import {
  computeMissedLearningDaysSinceLastActivity,
  generateUuidV4,
  purgeAllPendingErrorsManually,
} from '../domain/storage';
import { type QuranBundle } from '../domain/quranData';
import {
  formatSurahAyahRef,
  pickNextNewAyahs,
  resolveAyahUnit,
  type ResolvedAyahUnit,
} from '../domain/learningPath';
import { findThematicUnitForAyah, getSurahThematicMeta } from '../domain/thematicData';
import { AudioRecitationBar } from './AudioRecitationBar';
import { MindMapCard } from './MindMapCard';
import { VoiceRecitationPractice } from './VoiceRecitationPractice';

interface DailyWirdViewProps {
  state: SanadAppState;
  quran: QuranBundle;
  tafsir: Record<string, string>;
  initialShowPending?: boolean;
  onUpdateState: (updater: (prev: SanadAppState) => SanadAppState) => void;
}

type StationId = 's1_review' | 's2_understand' | 's3_memorize' | 's4_recall' | 'pending';
type MaskPct = 0 | 30 | 60 | 100;

interface ItemDraft {
  confirmedErrors: number;
  pendingCount: number;
  highestHint: HintLevel;
  completed: boolean;
  revealedFull: boolean;
  firstActionAtMs: number | null;
}

const DEFAULT_DRAFT: ItemDraft = {
  confirmedErrors: 0,
  pendingCount: 0,
  highestHint: HintLevel.NONE,
  completed: false,
  revealedFull: false,
  firstActionAtMs: null,
};

/** Exact ordered hint ladder from Section 4.6 (no direct jump to full reveal!) */
const HINT_SEQUENCE: HintLevel[] = [
  HintLevel.NONE,
  HintLevel.TOPIC,
  HintLevel.KEYWORD,
  HintLevel.AYAH_START,
  HintLevel.FORGOTTEN_PART,
  HintLevel.FULL_REVEAL,
];

function nextHintStep(current: HintLevel): HintLevel {
  const idx = HINT_SEQUENCE.indexOf(current);
  if (idx === -1 || idx >= HINT_SEQUENCE.length - 1) return HintLevel.FULL_REVEAL;
  return HINT_SEQUENCE[idx + 1];
}

interface CumulativeStep {
  labelAr: string;
  descriptionAr: string;
  units: ResolvedAyahUnit[];
  kind: 'SINGLE' | 'LINK_ALL';
}

/** Builds the EXACT Section 4.5 cumulative memorization sequence: 1, 2, 1+2, 3, 1+2+3, ... */
function buildCumulativeSteps(units: ResolvedAyahUnit[]): CumulativeStep[] {
  if (units.length === 0) return [];
  if (units.length === 1) {
    return [
      {
        labelAr: `الآية ${units[0].ayah.n}`,
        descriptionAr: 'تثبيت الآية الوحيدة في خطة اليوم بالقراءة والاستماع والتكرار.',
        units: [units[0]],
        kind: 'SINGLE',
      },
    ];
  }
  const steps: CumulativeStep[] = [];
  steps.push({
    labelAr: `الخطوة ١: حفظ الآية ${units[0].ayah.n}`,
    descriptionAr: 'احفظ الآية الأولى منفردة مع إتقان نهايتها.',
    units: [units[0]],
    kind: 'SINGLE',
  });
  for (let i = 1; i < units.length; i++) {
    steps.push({
      labelAr: `الخطوة ${steps.length + 1}: حفظ الآية ${units[i].ayah.n} مستقلة`,
      descriptionAr: `احفظ الآية ${units[i].ayah.n} بصورة مستقلة قبل دمجها مع ما سبق.`,
      units: [units[i]],
      kind: 'SINGLE',
    });
    steps.push({
      labelAr: `الخطوة ${steps.length + 1}: تسميع المقطع (١ ← ${i + 1})`,
      descriptionAr: `اربط الآية الجديدة بما قبلها وسمّع الآيات من ${units[0].ayah.n} إلى ${units[i].ayah.n} متصلة.`,
      units: units.slice(0, i + 1),
      kind: 'LINK_ALL',
    });
  }
  return steps;
}

function shouldMaskWord(ayahKey: string, wordIdx: number, totalWords: number, mask: MaskPct): boolean {
  if (mask === 0) return false;
  if (mask === 100) return true;
  const hash = (wordIdx * 7 + ayahKey.charCodeAt(0) * 3 + ayahKey.length * 11) % 10;
  if (mask === 30) return hash >= 7 && totalWords > 1;
  if (mask === 60) return hash >= 4;
  return false;
}

export function DailyWirdView({
  state,
  quran,
  tafsir,
  initialShowPending = false,
  onUpdateState,
}: DailyWirdViewProps) {
  const today = todayLocalDate();
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  const reviewOnlyToday =
    (weekday === 5 && state.settings.fridayReviewOnly) ||
    (state.settings.monthEndReviewOnly && isLastThreeDaysOfMonth(today));

  // Reuse today's unapplied INCOMPLETE session UUID on reload to prevent duplicate sessions / double-counting (Section 11.4)
  const existingTodayOpenSession = useMemo(
    () =>
      state.sessions.find(
        (s) =>
          s.status === SessionStatus.INCOMPLETE &&
          s.appliedAtIso === null &&
          s.startedLocalDate === today
      ) ?? null,
    // Deliberately read initial state only for ref init stability
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const sessionStartRef = useRef<number>(
    existingTodayOpenSession
      ? Date.parse(existingTodayOpenSession.startedAtIso) || Date.now()
      : Date.now()
  );
  const sessionUuidRef = useRef<string>(
    existingTodayOpenSession?.sessionUuid ?? `ses-${generateUuidV4().slice(0, 12)}`
  );

  // Real missed scheduled learning days since last active day (Section 7.4 rules 4 & 6)
  const missedLearningDays = useMemo(
    () => computeMissedLearningDaysSinceLastActivity(state, today),
    [state.sessions, state.dailyStats, state.settings.activeRiwaya, state.settings.restWeekdays, state.settings.learningDayHistory, today]
  );

  const dueItems = useMemo(
    () =>
      Object.values(state.progress).filter(
        (p) => compareDates(p.dueDate, today) <= 0
      ),
    [state.progress, today]
  );

  const pendingErrors = useMemo(
    () => state.errors.filter((e) => e.decision === 'UNDECIDED'),
    [state.errors]
  );

  const plan = useMemo(
    () =>
      planDailySession({
        totalMinutes: state.settings.sessionDurationMinutes,
        plannedNewAyahs: reviewOnlyToday ? 0 : state.settings.plannedNewAyahsPerDay,
        dueItems,
        today,
        adaptationLevel: state.adaptation.level,
        secPerWord: state.settings.secPerWord,
        pendingCount: pendingErrors.length,
      }),
    [state.settings, reviewOnlyToday, dueItems, today, state.adaptation.level, pendingErrors.length]
  );

  const template = SESSION_TEMPLATES[state.settings.sessionDurationMinutes];

  // Split due reviews explicitly into Recent (المراجعة القريبة) vs Old (المراجعة القديمة) per Section 6.5
  const recentDue = useMemo(
    () => plan.scheduledDueItems.filter((item) => item.intervalDays <= 7),
    [plan.scheduledDueItems]
  );
  const oldDue = useMemo(
    () => plan.scheduledDueItems.filter((item) => item.intervalDays > 7),
    [plan.scheduledDueItems]
  );
  const groupedRecent = useMemo(() => groupForDisplay(recentDue), [recentDue]);
  const groupedOld = useMemo(() => groupForDisplay(oldDue), [oldDue]);

  const dailyPlanKey = `${state.settings.activeRiwaya}:${today}`;
  const lockedPlanRecord = state.dailyPlans?.[dailyPlanKey] ?? null;

  const newUnits = useMemo(() => {
    if (plan.executableNewAyahs <= 0) return [];
    if (lockedPlanRecord && lockedPlanRecord.plannedKeys.length > 0) {
      const resolved = lockedPlanRecord.plannedKeys
        .slice(0, plan.executableNewAyahs)
        .map((key) => resolveAyahUnit(quran, tafsir, key, state.importedAyahTexts))
        .filter((u): u is ResolvedAyahUnit => u !== null)
        .filter((u) => !state.progress[ayahKeyToString(u.key)]);
      if (resolved.length > 0) return resolved;
    }
    return pickNextNewAyahs(
      quran,
      tafsir,
      state.progress,
      state.settings,
      plan.executableNewAyahs,
      state.importedAyahTexts
    );
  }, [quran, tafsir, state.progress, state.settings, plan.executableNewAyahs, state.importedAyahTexts, lockedPlanRecord]);

  // Lock today's planned ayah range once determined (Section 6.5 rule 3 & 11.2 daily_plans)
  useEffect(() => {
    if (lockedPlanRecord || reviewOnlyToday || newUnits.length === 0) return;
    onUpdateState((prev) => {
      if (prev.dailyPlans?.[dailyPlanKey]) return prev;
      return {
        ...prev,
        dailyPlans: {
          ...(prev.dailyPlans ?? {}),
          [dailyPlanKey]: {
            riwayaId: prev.settings.activeRiwaya,
            date: today,
            plannedKeys: newUnits.map((u) => u.key),
            plannedCount: plan.plannedNewAyahsOriginal,
            createdAtIso: new Date().toISOString(),
          },
        },
      };
    });
  }, [lockedPlanRecord, reviewOnlyToday, newUnits, dailyPlanKey, today, plan.plannedNewAyahsOriginal, onUpdateState]);

  const newWordsTotal = useMemo(
    () => newUnits.reduce((acc, u) => acc + u.words.length, 0),
    [newUnits]
  );
  const wordWarning = wordCountAdvisory(newWordsTotal);

  // Preceding ayah right before the first new ayah (for Section 4.1 & 4.7 transition linking)
  const precedingUnit = useMemo(() => {
    if (newUnits.length === 0) return null;
    const first = newUnits[0];
    if (first.ayah.n > 1) {
      return resolveAyahUnit(
        quran,
        tafsir,
        { riwayaId: 'hafs', surahNumber: first.surah.n, ayahNumber: first.ayah.n - 1 },
        state.importedAyahTexts
      );
    }
    return null;
  }, [newUnits, quran, tafsir, state.importedAyahTexts]);

  // Strict Section 6.5 Rule 1 enforcement: cannot enter new-ayah stations before reviewing due items
  const hasDueToday = plan.scheduledDueItems.length > 0;
  const [reviewCompleted, setReviewCompleted] = useState(!hasDueToday);
  const [understandCompleted, setUnderstandCompleted] = useState(newUnits.length === 0);
  const [station, setStation] = useState<StationId>(
    initialShowPending
      ? 'pending'
      : hasDueToday
      ? 's1_review'
      : newUnits.length > 0
      ? 's2_understand'
      : 'pending'
  );

  // Station 3: Auditory listening counter (Section 4.4: suggested 5–10 listens, customizable)
  const [listenTarget, setListenTarget] = useState<5 | 7 | 10>(5);
  const [listenCount, setListenCount] = useState(0);

  // Station 3: Cumulative steps & progressive masking (0 -> 30 -> 60 -> 100%)
  const cumulativeSteps = useMemo(() => buildCumulativeSteps(newUnits), [newUnits]);
  const [cumIdx, setCumIdx] = useState(0);
  const [maskPct, setMaskPct] = useState<MaskPct>(0);
  const [memPeeked, setMemPeeked] = useState<Record<string, boolean>>({});

  // Station 4: Inter-section linking test (Section 4.7 & q-14: error counts on NEXT ayah!)
  const [linkRevealed, setLinkRevealed] = useState<Record<string, boolean>>({});
  const [linkErrorMarked, setLinkErrorMarked] = useState<Record<string, boolean>>({});

  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [deferredPendingNote, setDeferredPendingNote] = useState<string | null>(null);
  const [correctionModalKey, setCorrectionModalKey] = useState<string | null>(null);
  const [correctionNote, setCorrectionNote] = useState('');

  // Draft evaluations strictly scoped to THIS sessionUuid to prevent double-counting stale items (Section 11.4)
  const [drafts, setDrafts] = useState<Record<string, ItemDraft>>(() => {
    const init: Record<string, ItemDraft> = {};
    for (const item of state.sessionItems) {
      if (
        item.sessionUuid === sessionUuidRef.current &&
        item.appliedAtIso === null &&
        item.evaluatedLocalDate === today
      ) {
        const k = ayahKeyToString(item.key);
        init[k] = {
          confirmedErrors: item.confirmedErrors,
          pendingCount: item.pendingCount,
          highestHint: maxHint(init[k]?.highestHint ?? HintLevel.NONE, item.highestHint),
          completed: item.completion === 'COMPLETED',
          revealedFull: item.highestHint === HintLevel.FULL_REVEAL,
          firstActionAtMs: null,
        };
      }
    }
    return init;
  });

  useEffect(() => {
    if (initialShowPending) setStation('pending');
  }, [initialShowPending]);

  useEffect(() => {
    if (!hasDueToday) setReviewCompleted(true);
  }, [hasDueToday]);

  const getDraft = (k: string): ItemDraft => drafts[k] ?? DEFAULT_DRAFT;

  const persistItemHint = (
    key: ResolvedAyahUnit['key'],
    hint: HintLevel,
    wordCount: number,
    type: 'NEW' | 'REVIEW'
  ) => {
    const nowIso = new Date().toISOString();
    onUpdateState((prev) => {
      const idx = prev.sessionItems.findIndex(
        (it) =>
          it.sessionUuid === sessionUuidRef.current &&
          ayahKeyToString(it.key) === ayahKeyToString(key)
      );
      if (idx >= 0) {
        const nextItems = [...prev.sessionItems];
        nextItems[idx] = {
          ...nextItems[idx],
          highestHint: maxHint(nextItems[idx].highestHint, hint),
          evaluatedLocalDate: today,
          evaluatedAtIso: nowIso,
        };
        return { ...prev, sessionItems: nextItems };
      }
      return {
        ...prev,
        sessionItems: [
          ...prev.sessionItems,
          {
            sessionUuid: sessionUuidRef.current,
            key,
            type,
            completion: 'PARTIAL',
            judgment: 'UNASSESSED',
            confirmedErrors: 0,
            pendingCount: 0,
            highestHint: hint,
            wordCount,
            evaluatedLocalDate: today,
            evaluatedAtIso: nowIso,
            appliedAtIso: null,
            retrievalMs: null,
          },
        ],
      };
    });
  };

  const applyHintToItem = (
    unit: ResolvedAyahUnit,
    hint: HintLevel,
    type: 'NEW' | 'REVIEW'
  ) => {
    const k = ayahKeyToString(unit.key);
    setDrafts((prev) => {
      const cur = prev[k] ?? DEFAULT_DRAFT;
      const merged = maxHint(cur.highestHint, hint);
      return {
        ...prev,
        [k]: {
          ...cur,
          highestHint: merged,
          revealedFull: cur.revealedFull || hint === HintLevel.FULL_REVEAL,
          firstActionAtMs: cur.firstActionAtMs ?? Date.now(),
        },
      };
    });
    persistItemHint(unit.key, hint, unit.words.length, type);
  };

  /** Section 11.4 item 1 & 2: Ensure active INCOMPLETE session row exists and persist item draft immediately */
  const persistItemDraft = (
    key: ResolvedAyahUnit['key'],
    patch: Partial<ItemDraft>,
    wordCount: number,
    type: 'NEW' | 'REVIEW'
  ) => {
    const k = ayahKeyToString(key);
    const prevDraft = drafts[k] ?? DEFAULT_DRAFT;
    const merged: ItemDraft = {
      ...prevDraft,
      ...patch,
      highestHint: maxHint(prevDraft.highestHint, patch.highestHint ?? HintLevel.NONE),
      firstActionAtMs: prevDraft.firstActionAtMs ?? Date.now(),
    };
    const nowIso = new Date().toISOString();
    const sesUuid = sessionUuidRef.current;

    onUpdateState((prev) => {
      const hasSession = prev.sessions.some((s) => s.sessionUuid === sesUuid);
      const nextSessions = hasSession
        ? prev.sessions
        : [
            {
              sessionUuid: sesUuid,
              riwayaId: 'hafs' as const,
              mode: 'SELF' as const,
              engineVersion: 'self-recitation-1.8',
              status: SessionStatus.INCOMPLETE,
              startedAtIso: new Date(sessionStartRef.current).toISOString(),
              startedLocalDate: today,
              endedAtIso: null,
              appliedAtIso: null,
              durationSec: 0,
              targetKeys: [
                ...plan.scheduledDueItems.map((x) => x.key),
                ...newUnits.map((x) => x.key),
              ],
              isNewOnly: plan.scheduledDueItems.length === 0 && newUnits.length > 0,
              isRecoveryClosure: false,
              confirmedErrorCount: 0,
              pendingCount: 0,
            },
            ...prev.sessions,
          ];

      const idx = prev.sessionItems.findIndex(
        (it) => it.sessionUuid === sesUuid && ayahKeyToString(it.key) === k
      );
      const row = {
        sessionUuid: sesUuid,
        key,
        type,
        completion: (merged.completed ? 'COMPLETED' : 'PARTIAL') as 'COMPLETED' | 'PARTIAL',
        judgment: (merged.pendingCount > 0 ? 'PENDING' : 'DECIDED') as 'PENDING' | 'DECIDED',
        confirmedErrors: merged.confirmedErrors,
        pendingCount: merged.pendingCount,
        highestHint: merged.highestHint,
        wordCount,
        evaluatedLocalDate: today,
        evaluatedAtIso: nowIso,
        appliedAtIso: null,
        retrievalMs: merged.firstActionAtMs ? Date.now() - merged.firstActionAtMs : null,
      };
      const nextItems =
        idx >= 0
          ? prev.sessionItems.map((it, i) => (i === idx ? row : it))
          : [...prev.sessionItems, row];

      return { ...prev, sessions: nextSessions, sessionItems: nextItems };
    });
  };

  const updateDraftField = (
    k: string,
    patch: Partial<ItemDraft>,
    unit?: ResolvedAyahUnit,
    type?: 'NEW' | 'REVIEW'
  ) => {
    setDrafts((prev) => {
      const cur = prev[k] ?? DEFAULT_DRAFT;
      return {
        ...prev,
        [k]: {
          ...cur,
          ...patch,
          firstActionAtMs: cur.firstActionAtMs ?? Date.now(),
        },
      };
    });
    if (unit && type) {
      persistItemDraft(unit.key, patch, unit.words.length, type);
    }
  };

  /** Section 4.7, 11.4 & q-14: transition error ALWAYS counts on the NEXT ayah and persists immediately */
  const toggleLinkTransitionError = (linkId: string, nextUnit: ResolvedAyahUnit) => {
    const already = Boolean(linkErrorMarked[linkId]);
    const k = ayahKeyToString(nextUnit.key);
    const cur = drafts[k] ?? DEFAULT_DRAFT;
    const nextConfirmed = Math.max(0, cur.confirmedErrors + (already ? -1 : 1));
    setLinkErrorMarked((prev) => ({ ...prev, [linkId]: !already }));
    updateDraftField(k, { confirmedErrors: nextConfirmed }, nextUnit, 'NEW');
  };

  const handleCommitSession = () => {
    const nowIso = new Date().toISOString();
    const durationSec = Math.max(10, Math.round((Date.now() - sessionStartRef.current) / 1000));
    const sesUuid = sessionUuidRef.current;

    onUpdateState((prev) => {
      const nextProgress = { ...prev.progress };
      const nextHistory: ReviewHistoryEntry[] = [...prev.history];
      const nextErrors: RecitationError[] = [...prev.errors];
      const causingKeys: SanadAppState['adaptation']['causingKeys'] = [];

      let totalConfirmed = 0;
      let totalPending = 0;
      let reviewedCount = 0;
      let newCount = 0;
      let anyIncomplete = false;
      const targetKeys: SanadAppState['adaptation']['causingKeys'] = [];

      for (const rs of plan.scheduledDueItems) {
        const k = ayahKeyToString(rs.key);
        const d = getDraft(k);
        targetKeys.push(rs.key);
        if (!d.completed) anyIncomplete = true;
        totalConfirmed += d.confirmedErrors;
        totalPending += d.pendingCount;
        if (d.confirmedErrors > 0 || d.highestHint === HintLevel.FULL_REVEAL) {
          causingKeys.push(rs.key);
        }

        const before = nextProgress[k];
        if (!before) continue;
        const res = applyReview({
          state: before,
          confirmedErrors: d.confirmedErrors,
          highestHint: d.highestHint,
          isComplete: d.completed,
          hasPending: d.pendingCount > 0,
          evaluatedLocalDate: today,
          evaluatedAtIso: nowIso,
          restWeekdays: prev.settings.restWeekdays,
        });

        const histId = `hist-${generateUuidV4().slice(0, 8)}`;
        if (res.stateChanged) {
          nextProgress[k] = res.nextState;
          reviewedCount++;
          nextHistory.unshift({
            id: histId,
            sessionUuid: sesUuid,
            key: rs.key,
            reviewLocalDate: today,
            evaluatedAtIso: nowIso,
            outcome: res.outcome,
            confirmedErrors: d.confirmedErrors,
            pendingCount: d.pendingCount,
            highestHint: d.highestHint,
            stateBefore: before,
            stateAfter: res.nextState,
            adaptationLevelApplied: prev.adaptation.level,
            adaptationReason: prev.adaptation.reason,
            decisionNote: `نتيجة المراجعة: ${OUTCOME_LABELS_AR[res.outcome]} · تلميح: ${HINT_LABELS_AR[d.highestHint]}`,
            isLateResolutionRecord: false,
            originalHistoryId: null,
          });
        }

        for (let p = 0; p < d.pendingCount; p++) {
          nextErrors.unshift({
            id: `err-${generateUuidV4().slice(0, 8)}`,
            sessionUuid: sesUuid,
            key: rs.key,
            wordPosition: p + 1,
            errorType: 'UNCLEAR',
            expectedToken: null,
            recognizedToken: null,
            confidence: null,
            decision: 'UNDECIDED',
            createdAtIso: nowIso,
            createdLocalDate: today,
            decidedAtIso: null,
            decidedLocalDate: null,
            reviewHistoryId: histId,
            appliedAtIso: null,
          });
        }
      }

      for (const unit of newUnits) {
        const k = ayahKeyToString(unit.key);
        const d = getDraft(k);
        targetKeys.push(unit.key);
        if (!d.completed) anyIncomplete = true;
        totalConfirmed += d.confirmedErrors;
        if (d.confirmedErrors > 0) causingKeys.push(unit.key);

        if (!nextProgress[k]) {
          const created = createFirstMemorizationState({
            key: unit.key,
            memorizedLocalDate: today,
            evaluatedAtIso: nowIso,
            isComplete: d.completed,
            confirmedErrors: d.confirmedErrors,
            wordCount: unit.words.length,
            restWeekdays: prev.settings.restWeekdays,
            sourceId: 'alquran-cloud-hafs-local',
            contentVersion: quran.meta?.quranSha256.slice(0, 12) ?? 'local-v1',
          });
          if (created) {
            nextProgress[k] = created;
            newCount++;
          }
        }
      }

      let completedWordSum = 0;
      for (const rs of plan.scheduledDueItems) {
        if (getDraft(ayahKeyToString(rs.key)).completed) {
          completedWordSum += rs.wordCount || 10;
        }
      }
      for (const unit of newUnits) {
        if (getDraft(ayahKeyToString(unit.key)).completed) {
          completedWordSum += unit.words.length;
        }
      }

      const sessionStatus = anyIncomplete
        ? SessionStatus.INCOMPLETE
        : totalPending > 0
        ? SessionStatus.COMPLETED_WITH_PENDING
        : SessionStatus.COMPLETED;

      const isNewOnly = plan.scheduledDueItems.length === 0 && newUnits.length > 0;
      const nextAdaptation = updateAdaptationState({
        current: prev.adaptation,
        confirmedErrors: totalConfirmed,
        missedLearningDays,
        sessionStatus,
        isNewOnlySession: isNewOnly,
        today,
        causingKeys,
      });

      // Record explicit review_history entry when adaptation level shifts (Section 7.4 rule 9)
      if (nextAdaptation.level !== prev.adaptation.level) {
        const refKey = targetKeys[0] ?? { riwayaId: 'hafs' as const, surahNumber: 1, ayahNumber: 1 };
        nextHistory.unshift({
          id: `adapt-${generateUuidV4().slice(0, 8)}`,
          sessionUuid: sesUuid,
          key: refKey,
          reviewLocalDate: today,
          evaluatedAtIso: nowIso,
          outcome: totalConfirmed >= 2 ? ReviewOutcome.FAILED : totalConfirmed === 1 ? ReviewOutcome.CONSOLIDATE : ReviewOutcome.SUCCESS,
          confirmedErrors: totalConfirmed,
          pendingCount: totalPending,
          highestHint: HintLevel.NONE,
          stateBefore: null,
          stateAfter: null,
          adaptationLevelApplied: nextAdaptation.level,
          adaptationReason: nextAdaptation.reason,
          decisionNote: `تغيّر مستوى التكيف: ${prev.adaptation.level} ← ${nextAdaptation.level} (${nextAdaptation.reason})`,
          isLateResolutionRecord: false,
          originalHistoryId: null,
        });
      }

      const statKey = `${prev.settings.activeRiwaya}:${today}`;
      const existingStat = prev.dailyStats[statKey];
      const nextStats = {
        ...prev.dailyStats,
        [statKey]: {
          riwayaId: prev.settings.activeRiwaya,
          date: today,
          learningMinutes: (existingStat?.learningMinutes ?? 0) + Math.max(1, Math.round(durationSec / 60)),
          newAyahsCount: (existingStat?.newAyahsCount ?? 0) + newCount,
          reviewedAyahsCount: (existingStat?.reviewedAyahsCount ?? 0) + reviewedCount,
          sessionsCount: (existingStat?.sessionsCount ?? 0) + 1,
          isRestDay: isRestDay(today, prev.settings.restWeekdays, new Set(), prev.settings.learningDayHistory),
          isCompletedDay: sessionStatus !== SessionStatus.INCOMPLETE,
        },
      };

      const nextSessionItems = prev.sessionItems.map((it) =>
        it.sessionUuid === sesUuid ? { ...it, appliedAtIso: nowIso } : it
      );

      // Calibrate secPerWord ONLY from completed items & realistic session durations (q-05)
      let nextSecPerWord = prev.settings.secPerWord;
      if (completedWordSum >= 10 && durationSec >= 30) {
        const rawSecPerWord = durationSec / completedWordSum;
        if (rawSecPerWord >= 0.35 && rawSecPerWord <= 6.0) {
          nextSecPerWord = Math.max(0.5, Math.min(3.0, prev.settings.secPerWord * 0.7 + rawSecPerWord * 0.3));
        }
      }
      const clampedSecPerWord = nextSecPerWord;

      const committedSession = {
        sessionUuid: sesUuid,
        riwayaId: 'hafs' as const,
        mode: 'SELF' as const,
        engineVersion: 'self-recitation-1.8',
        status: sessionStatus,
        startedAtIso: new Date(sessionStartRef.current).toISOString(),
        startedLocalDate: today,
        endedAtIso: nowIso,
        appliedAtIso: nowIso,
        durationSec,
        targetKeys,
        isNewOnly,
        isRecoveryClosure: false,
        confirmedErrorCount: totalConfirmed,
        pendingCount: totalPending,
      };

      const existsIdx = prev.sessions.findIndex((s) => s.sessionUuid === sesUuid);
      const nextSessions =
        existsIdx >= 0
          ? prev.sessions.map((s, i) => (i === existsIdx ? committedSession : s))
          : [committedSession, ...prev.sessions];

      return {
        ...prev,
        settings: {
          ...prev.settings,
          secPerWord: Math.round(clampedSecPerWord * 100) / 100,
        },
        progress: nextProgress,
        history: nextHistory,
        errors: nextErrors,
        sessionItems: nextSessionItems,
        adaptation: nextAdaptation,
        dailyStats: nextStats,
        sessions: nextSessions,
      };
    });

    sessionUuidRef.current = `ses-${generateUuidV4().slice(0, 12)}`;
    sessionStartRef.current = Date.now();
    setDrafts({});
    setLinkErrorMarked({});
    setStatusBanner(
      `حُفظت الجلسة بنجاح في IndexedDB (${Math.max(1, Math.round(durationSec / 60))} د). حُدّث جدول المراجعة ومستوى التكيف.`
    );
  };

  const handleResolvePending = (
    err: RecitationError,
    decision: 'CONFIRMED_ERROR' | 'READ_CORRECTLY'
  ) => {
    onUpdateState((prev) => {
      const k = ayahKeyToString(err.key);
      const currentState = prev.progress[k];
      const origHist = prev.history.find((h) => h.id === err.reviewHistoryId);
      if (!currentState || !origHist) {
        return {
          ...prev,
          errors: prev.errors.map((e) =>
            e.id === err.id
              ? {
                  ...e,
                  decision,
                  decidedAtIso: new Date().toISOString(),
                  decidedLocalDate: today,
                  appliedAtIso: new Date().toISOString(),
                }
              : e
          ),
        };
      }

      const hasLaterAssessed = prev.history.some(
        (h) =>
          h.id !== origHist.id &&
          ayahKeyToString(h.key) === k &&
          h.evaluatedAtIso > origHist.evaluatedAtIso &&
          !h.isLateResolutionRecord
      );

      const resolved = resolveLateError({
        error: err,
        decision,
        confirmLocalDate: today,
        currentState,
        originalHistory: origHist,
        hasLaterAssessedReview: hasLaterAssessed,
        restWeekdays: prev.settings.restWeekdays,
      });

      const nextHistory = [...prev.history];
      if (resolved.appliedToCurrentState) {
        nextHistory.unshift({
          id: `late-${generateUuidV4().slice(0, 8)}`,
          sessionUuid: err.sessionUuid,
          key: err.key,
          reviewLocalDate: today,
          evaluatedAtIso: new Date().toISOString(),
          outcome: resolved.nextState.lastOutcome ?? origHist.outcome,
          confirmedErrors: origHist.confirmedErrors + 1,
          pendingCount: 0,
          highestHint: origHist.highestHint,
          stateBefore: currentState,
          stateAfter: resolved.nextState,
          adaptationLevelApplied: prev.adaptation.level,
          adaptationReason: 'حسم متأخر لموضع معلّق',
          decisionNote: resolved.note,
          isLateResolutionRecord: true,
          originalHistoryId: origHist.id,
        });
      }

      return {
        ...prev,
        progress: { ...prev.progress, [k]: resolved.nextState },
        errors: prev.errors.map((e) => (e.id === err.id ? resolved.updatedError : e)),
        history: nextHistory,
      };
    });
  };

  const handleSaveCorrection = () => {
    if (!correctionModalKey || !correctionNote.trim()) return;
    const [riwaya, s, a] = correctionModalKey.split(':');
    onUpdateState((prev) => ({
      ...prev,
      corrections: [
        {
          id: `cor-${generateUuidV4().slice(0, 8)}`,
          key: {
            riwayaId: riwaya as 'hafs',
            surahNumber: Number(s),
            ayahNumber: Number(a),
          },
          engineResult: 'SELF_SESSION',
          userCorrection: correctionNote.trim(),
          confidence: null,
          differenceType: 'USER_REPORTED',
          createdAtIso: new Date().toISOString(),
        },
        ...prev.corrections,
      ],
    }));
    setCorrectionNote('');
    setCorrectionModalKey(null);
    setStatusBanner('سُجّل تصحيحك محلياً في سجل التصحيحات (user_corrections).');
  };

  /** Renders one ayah evaluation card with strict progressive hint ladder (Section 4.6) */
  const renderRecitationCard = (
    unit: ResolvedAyahUnit,
    type: 'NEW' | 'REVIEW',
    rs?: ReviewState
  ) => {
    const k = ayahKeyToString(unit.key);
    const d = getDraft(k);
    const thematic = getSurahThematicMeta(unit.surah);
    const unitMeta = findThematicUnitForAyah(thematic, unit.ayah.n);
    const canShowText = d.revealedFull || d.highestHint === HintLevel.FULL_REVEAL;
    const nextHint = nextHintStep(d.highestHint);
    const isWeak = rs?.level === MasteryLevel.WEAK;

    return (
      <div
        key={k}
        className={`rounded-lg border p-4 space-y-3 ${
          isWeak
            ? 'border-[var(--sanad-danger)]/40 bg-[var(--sanad-danger-soft)]/30'
            : 'border-[var(--sanad-border)] bg-[var(--sanad-bg)]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[var(--sanad-ink)]">
            {unit.surah.name} · آية {unit.ayah.n}
            {rs ? ` · ${MASTERY_LABELS_AR[rs.level]} (كل ${rs.intervalDays} ي)` : ' · حفظ جديد (يوم ٠)'}
          </span>
          <div className="flex items-center gap-3">
            <span className="text-[var(--sanad-ink-muted)] font-mono-data">
              تلميح مسجل: {HINT_LABELS_AR[d.highestHint]}
            </span>
            <button
              type="button"
              onClick={() => setCorrectionModalKey(k)}
              className="inline-flex items-center gap-1 text-[var(--sanad-ink-muted)] hover:text-[var(--sanad-accent)] cursor-pointer"
            >
              <Flag className="w-3.5 h-3.5" />
              تصحيح
            </button>
          </div>
        </div>

        {/* Section 7.4: Weak items show inline audio repetition inside review time */}
        {isWeak && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-[var(--sanad-danger)]">
              موضع ضعيف — استمع وكرّر للتثبيت قبل التسميع (القسم 7.4):
            </p>
            <AudioRecitationBar
              surah={unit.surah.n}
              ayahStart={unit.ayah.n}
              ayahEnd={unit.ayah.n}
              reciterId={state.settings.reciterId ?? 'alafasy'}
              onReciterChange={(recId) =>
                onUpdateState((prev) => ({
                  ...prev,
                  settings: { ...prev.settings, reciterId: recId },
                }))
              }
            />
          </div>
        )}

        {/* Progressive display based strictly on recorded highestHint */}
        {canShowText ? (
          <div className="space-y-2">
            <p className="font-display text-2xl leading-[2.2] text-[var(--sanad-ink)]">
              {unit.text}
            </p>
            <p className="text-xs text-[var(--sanad-ink-muted)] leading-relaxed border-t border-[var(--sanad-border)] pt-2">
              {unit.tafsir}
            </p>
          </div>
        ) : d.highestHint === HintLevel.FORGOTTEN_PART ? (
          <p className="font-display text-2xl leading-[2.1] text-[var(--sanad-ink)]">
            {unit.words.slice(0, Math.max(2, Math.ceil(unit.words.length * 0.55))).join(' ')} ...
          </p>
        ) : d.highestHint === HintLevel.AYAH_START ? (
          <p className="font-display text-2xl leading-[2] text-[var(--sanad-ink)]">
            {unit.words.slice(0, Math.min(2, unit.words.length)).join(' ')} ...
          </p>
        ) : d.highestHint === HintLevel.KEYWORD ? (
          <p className="text-sm text-[var(--sanad-accent)]">
            الكلمة المفتاحية:{' '}
            <strong className="font-display text-xl">
              {unitMeta.keywordsAr[0] ?? unit.words[Math.floor(unit.words.length / 2)]}
            </strong>
          </p>
        ) : d.highestHint === HintLevel.TOPIC ? (
          <p className="text-xs text-[var(--sanad-ink-muted)]">
            الموضوع العام للوحدة: <strong className="text-[var(--sanad-ink)]">{unitMeta.titleAr}</strong> — {unitMeta.summaryAr}
          </p>
        ) : (
          <p className="text-xs text-[var(--sanad-ink-muted)] py-2">
            النص مخفي للتسميع الغيبي. اتّبع التلميح المتدرج خطوة بخطوة عند التعثر (دون كشف النص الكامل مباشرةً).
          </p>
        )}

        {/* Strict sequential hint button (Section 4.6: never jumps straight to FULL_REVEAL!) */}
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {d.highestHint !== HintLevel.FULL_REVEAL && (
            <button
              type="button"
              onClick={() => applyHintToItem(unit, nextHint, type)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded border font-medium cursor-pointer ${
                nextHint === HintLevel.FULL_REVEAL
                  ? 'border-[var(--sanad-danger)]/50 text-[var(--sanad-danger)] bg-[var(--sanad-danger-soft)]/50'
                  : 'border-[var(--sanad-accent)]/50 text-[var(--sanad-accent)] bg-[var(--sanad-surface)]'
              }`}
            >
              {nextHint === HintLevel.FULL_REVEAL ? (
                <Eye className="w-3.5 h-3.5" />
              ) : (
                <HelpCircle className="w-3.5 h-3.5" />
              )}
              الخطوة التالية: {HINT_LABELS_AR[nextHint]}
              {nextHint === HintLevel.TOPIC || nextHint === HintLevel.KEYWORD
                ? ' (لا يؤثر)'
                : nextHint === HintLevel.FULL_REVEAL
                ? ' (غير ناجحة)'
                : ' (تثبيت)'}
            </button>
          )}

          <span className="text-[var(--sanad-ink-muted)]">
            التدرج: موضوع ← كلمة مفتاحية ← بداية الآية ← الجزء المنسي ← كشف كامل
          </span>
        </div>

        {/* Optional live microphone recitation practice (Section 9.1–9.7) */}
        <VoiceRecitationPractice
          expectedText={unit.text}
          onConfirmErrors={(count) =>
            updateDraftField(k, { confirmedErrors: d.confirmedErrors + count }, unit, type)
          }
          onTriggerGentleHint={() => {
            if (d.highestHint === HintLevel.NONE) {
              applyHintToItem(unit, HintLevel.TOPIC, type);
            }
          }}
        />

        {/* Error & completion controls (persisted immediately per Section 11.4) */}
        <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-[var(--sanad-border)] text-xs">
          <label className="inline-flex items-center gap-2">
            <span className="text-[var(--sanad-ink-muted)]">أخطاء مؤكدة:</span>
            <select
              value={d.confirmedErrors}
              onChange={(e) =>
                updateDraftField(k, { confirmedErrors: Number(e.target.value) }, unit, type)
              }
              className="px-2 py-1 rounded border border-[var(--sanad-border)] bg-[var(--sanad-surface)] font-mono-data"
            >
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </label>

          {type === 'REVIEW' && (
            <label className="inline-flex items-center gap-2">
              <span className="text-[var(--sanad-ink-muted)]">مواضع معلّقة:</span>
              <select
                value={d.pendingCount}
                onChange={(e) =>
                  updateDraftField(k, { pendingCount: Number(e.target.value) }, unit, type)
                }
                className="px-2 py-1 rounded border border-[var(--sanad-border)] bg-[var(--sanad-surface)] font-mono-data"
              >
                {[0, 1, 2, 3].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
          )}

          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={d.completed}
              onChange={(e) => updateDraftField(k, { completed: e.target.checked }, unit, type)}
            />
            <span>{type === 'REVIEW' ? 'أتممت المراجعة' : 'تم تسميع الآية'}</span>
          </label>
        </div>
      </div>
    );
  };

  const hasItemsToCommit = plan.scheduledDueItems.length > 0 || newUnits.length > 0;
  const interactedCount =
    plan.scheduledDueItems.filter((rs) => {
      const d = getDraft(ayahKeyToString(rs.key));
      return d.completed || d.confirmedErrors > 0 || d.pendingCount > 0 || d.highestHint !== HintLevel.NONE;
    }).length +
    newUnits.filter((u) => {
      const d = getDraft(ayahKeyToString(u.key));
      return d.completed || d.confirmedErrors > 0 || d.highestHint !== HintLevel.NONE;
    }).length;
  const activeCumStep = cumulativeSteps[Math.min(cumIdx, Math.max(0, cumulativeSteps.length - 1))];

  // Transition link pairs (Section 4.7): [prev_end -> new_start] + consecutive pairs inside newUnits
  const linkPairs = useMemo(() => {
    const pairs: Array<{ id: string; from: ResolvedAyahUnit; to: ResolvedAyahUnit; labelAr: string }> = [];
    if (precedingUnit && newUnits[0]) {
      pairs.push({
        id: 'prev-to-new-0',
        from: precedingUnit,
        to: newUnits[0],
        labelAr: `ربط نهاية المحفوظ السابق (${precedingUnit.surah.name} ${precedingUnit.ayah.n}) ← بداية الجديد (${newUnits[0].ayah.n})`,
      });
    }
    for (let i = 0; i < newUnits.length - 1; i++) {
      pairs.push({
        id: `link-${i}`,
        from: newUnits[i],
        to: newUnits[i + 1],
        labelAr: `انتقال ${newUnits[i].surah.name} · آية ${newUnits[i].ayah.n} ← آية ${newUnits[i + 1].ayah.n}`,
      });
    }
    return pairs;
  }, [precedingUnit, newUnits]);

  const stations: Array<{ id: StationId; label: string; icon: typeof Layers; locked: boolean }> = [
    { id: 's1_review', label: `١. المراجعة (${plan.scheduledDueItems.length})`, icon: Layers, locked: false },
    { id: 's2_understand', label: '٢. مفتاح الفهم', icon: Network, locked: hasDueToday && !reviewCompleted },
    { id: 's3_memorize', label: `٣. التلقين والحفظ (${newUnits.length})`, icon: Headphones, locked: (hasDueToday && !reviewCompleted) || (newUnits.length > 0 && !understandCompleted) },
    { id: 's4_recall', label: '٤. التسميع والربط', icon: Link2, locked: hasDueToday && !reviewCompleted },
    { id: 'pending', label: `المعلّقات (${pendingErrors.length})`, icon: AlertCircle, locked: false },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[var(--sanad-border)] pb-5">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[var(--sanad-ink)]">
            دورة التعلم اليومية
          </h1>
          <p className="text-sm text-[var(--sanad-ink-muted)] mt-1">
            {ADAPTATION_LABELS_AR[state.adaptation.level]} · {state.settings.sessionDurationMinutes} دقيقة · الترتيب المنهجي: مراجعة قريبة ← قديمة ← فهم واستماع ← حفظ تراكمي ← تسميع غيبي
          </p>
        </div>

        {hasItemsToCommit && (
          <button
            type="button"
            disabled={interactedCount === 0}
            onClick={handleCommitSession}
            title={
              interactedCount === 0
                ? 'حدّد «أتممت المراجعة» أو سجّل تقييم آية واحدة على الأقل قبل اعتماد الجلسة'
                : undefined
            }
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-md bg-[var(--sanad-accent)] text-white dark:text-[#071A14] hover:bg-[var(--sanad-accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer self-start"
          >
            <CheckCircle2 className="w-4 h-4" />
            اعتماد وحفظ الجلسة ({interactedCount})
          </button>
        )}
      </div>

      {missedLearningDays > 0 && (
        <div className="px-4 py-3 rounded-lg border border-[var(--sanad-brass)]/40 bg-[var(--sanad-brass-soft)] text-xs text-[var(--sanad-ink)]">
          رُصد انقطاع عن ({missedLearningDays}) {missedLearningDays === 1 ? 'يوم تعلم مجدول' : 'أيام تعلم مجدولة'} (لا تُحتسب أيام الراحة). تُعد هذه الجلسة جلسة إعادة تقييم قبل زيادة الحفظ الجديد وفق القسم 7.4.
        </div>
      )}

      {/* Section 6.5 Default Time Template Split */}
      <div className="grid grid-cols-3 gap-3 p-3.5 rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] text-xs text-center">
        <div>
          <p className="text-[var(--sanad-ink-muted)]">المراجعة القريبة والقديمة</p>
          <p className="font-mono-data font-bold text-sm mt-0.5">
            {plan.reviewAllocatedMinutes} د <span className="text-[var(--sanad-ink-muted)] font-normal">/ {template.defaultReviewMinutes}</span>
          </p>
        </div>
        <div className="border-x border-[var(--sanad-border)]">
          <p className="text-[var(--sanad-ink-muted)]">الفهم والاستماع والحفظ</p>
          <p className="font-mono-data font-bold text-sm mt-0.5">
            {plan.newAllocatedMinutes + plan.optionalUnderstandingMinutes} د <span className="text-[var(--sanad-ink-muted)] font-normal">/ {template.defaultLearningMinutes}</span>
          </p>
        </div>
        <div>
          <p className="text-[var(--sanad-ink-muted)]">تسميع الجديد والربط</p>
          <p className="font-mono-data font-bold text-sm mt-0.5">
            {template.defaultRecitationMinutes} د
          </p>
        </div>
      </div>

      {statusBanner && (
        <div className="px-4 py-3 rounded-lg border border-[var(--sanad-accent)]/40 bg-[var(--sanad-accent-soft)] text-sm text-[var(--sanad-ink)]">
          {statusBanner}
        </div>
      )}

      {reviewOnlyToday && (
        <div className="px-4 py-3 rounded-lg border border-[var(--sanad-accent)]/30 bg-[var(--sanad-accent-soft)] text-xs">
          اليوم مخصص للمراجعة فقط دون حفظ جديد وفق إعداداتك (القسم 7.5).
        </div>
      )}

      {wordWarning && (
        <div className="px-4 py-3 rounded-lg border border-[var(--sanad-brass)]/40 bg-[var(--sanad-brass-soft)] text-xs">
          {wordWarning}
        </div>
      )}

      {/* 4-Station Sequential Stepper (Rule 1 & 10: no skipping to New before due Review) */}
      <div className="flex flex-wrap gap-2 border-b border-[var(--sanad-border)] pb-3 text-xs font-medium">
        {stations.map((s) => {
          const Icon = s.icon;
          return (
            <button
              key={s.id}
              type="button"
              disabled={s.locked}
              onClick={() => setStation(s.id)}
              title={s.locked ? 'أكمل المحطة السابقة أولاً وفق ترتيب المنهج (القسم 6.5)' : undefined}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border transition-colors ${
                station === s.id
                  ? 'border-[var(--sanad-accent)] bg-[var(--sanad-accent-soft)] text-[var(--sanad-accent)] font-semibold cursor-pointer'
                  : s.locked
                  ? 'border-[var(--sanad-border)] text-[var(--sanad-ink-muted)]/50 cursor-not-allowed'
                  : 'border-[var(--sanad-border)] text-[var(--sanad-ink-muted)] hover:text-[var(--sanad-ink)] cursor-pointer'
              }`}
            >
              {s.locked ? <Lock className="w-3.5 h-3.5" /> : <Icon className="w-3.5 h-3.5" />}
              {s.label}
            </button>
          );
        })}
      </div>

      {/* STATION 1: SPACED REVIEW (Recent first, then Old — Section 6.5) */}
      {station === 's1_review' && (
        <div className="space-y-6">
          {plan.scheduledDueItems.length === 0 ? (
            <div className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-8 text-center space-y-3">
              <p className="font-display text-2xl font-bold">لا توجد مراجعات مستحقة اليوم</p>
              <button
                type="button"
                onClick={() => {
                  setReviewCompleted(true);
                  setStation('s2_understand');
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-[var(--sanad-accent)] text-white dark:text-[#071A14] cursor-pointer"
              >
                الانتقال إلى مفتاح الفهم
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <>
              {/* Recent Reviews (interval <= 7 days) */}
              {groupedRecent.length > 0 && (
                <section className="space-y-3">
                  <h2 className="font-display text-2xl font-bold text-[var(--sanad-ink)]">
                    أولاً: المراجعة القريبة ({recentDue.length} آية · فاصل ١–٧ أيام)
                  </h2>
                  {groupedRecent.map((group, gIdx) => (
                    <div
                      key={`rec-${gIdx}`}
                      className="rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-5 space-y-4"
                    >
                      <div className="text-xs text-[var(--sanad-ink-muted)] border-b border-[var(--sanad-border)] pb-2">
                        مقطع متصل ({group.length} آية) · {formatSurahAyahRef(quran, group[0].key)}
                      </div>
                      {group.map((rs) => {
                        const unit = resolveAyahUnit(quran, tafsir, rs.key, state.importedAyahTexts);
                        return unit ? renderRecitationCard(unit, 'REVIEW', rs) : null;
                      })}
                    </div>
                  ))}
                </section>
              )}

              {/* Old Reviews (interval >= 14 days) */}
              {groupedOld.length > 0 && (
                <section className="space-y-3">
                  <h2 className="font-display text-2xl font-bold text-[var(--sanad-ink)]">
                    ثانياً: المراجعة القديمة ({oldDue.length} آية · فاصل ١٤–٣٠ يوماً)
                  </h2>
                  {groupedOld.map((group, gIdx) => (
                    <div
                      key={`old-${gIdx}`}
                      className="rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-5 space-y-4"
                    >
                      <div className="text-xs text-[var(--sanad-ink-muted)] border-b border-[var(--sanad-border)] pb-2">
                        مقطع متصل ({group.length} آية) · {formatSurahAyahRef(quran, group[0].key)}
                      </div>
                      {group.map((rs) => {
                        const unit = resolveAyahUnit(quran, tafsir, rs.key, state.importedAyahTexts);
                        return unit ? renderRecitationCard(unit, 'REVIEW', rs) : null;
                      })}
                    </div>
                  ))}
                </section>
              )}

              {newUnits.length > 0 && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setReviewCompleted(true);
                      setStation('s2_understand');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-md bg-[var(--sanad-accent)] text-white dark:text-[#071A14] cursor-pointer"
                  >
                    إكمال المراجعة والانتقال إلى مفتاح الفهم
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* STATION 2: KEY OF UNDERSTANDING & MIND MAP (Sections 4.1, 4.2, 3.2) */}
      {station === 's2_understand' && (
        <div className="space-y-6">
          {newUnits.length === 0 ? (
            <div className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-8 text-center">
              <p className="font-display text-2xl font-bold">لا توجد آيات جديدة اليوم</p>
            </div>
          ) : (
            <>
              <MindMapCard surah={newUnits[0].surah} activeAyah={newUnits[0].ayah.n} />

              {precedingUnit && (
                <div className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface-muted)]/60 p-4 space-y-1.5 text-xs">
                  <p className="font-semibold text-[var(--sanad-ink)]">
                    الرابط بما يسبق المقطع الجديد ({precedingUnit.surah.name} · آية {precedingUnit.ayah.n}):
                  </p>
                  <p className="font-display text-xl text-[var(--sanad-ink)]">{precedingUnit.text}</p>
                </div>
              )}

              <div className="rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-6 space-y-4">
                <div className="flex items-center gap-2 border-b border-[var(--sanad-border)] pb-3">
                  <BookOpen className="w-4 h-4 text-[var(--sanad-accent)]" />
                  <h2 className="font-display text-2xl font-bold">
                    المعنى الإجمالي (التفسير الميسّر — مفصول عن النص)
                  </h2>
                </div>

                {newUnits.map((u) => (
                  <div
                    key={`${u.surah.n}:${u.ayah.n}`}
                    className="border-b border-[var(--sanad-border)] last:border-b-0 pb-4 last:pb-0 space-y-2"
                  >
                    <p className="font-display text-2xl leading-[2.2] text-[var(--sanad-ink)]">
                      {u.text} <span className="text-base font-mono-data opacity-70">﴿{u.ayah.n}﴾</span>
                    </p>
                    <p className="text-sm text-[var(--sanad-ink-muted)] leading-8 bg-[var(--sanad-bg)] rounded p-3">
                      {u.tafsir}
                    </p>
                  </div>
                ))}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setUnderstandCompleted(true);
                    setStation('s3_memorize');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-md bg-[var(--sanad-accent)] text-white dark:text-[#071A14] cursor-pointer"
                >
                  فهمت المعنى — الانتقال إلى التلقين والحفظ التراكمي
                  <ArrowLeft className="w-4 h-4" />
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* STATION 3: AUDITORY LEARNING + CUMULATIVE MEMORIZATION + PROGRESSIVE MASKING (4.3, 4.4, 4.5) */}
      {station === 's3_memorize' && (
        <div className="space-y-6">
          {newUnits.length === 0 ? (
            <div className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-8 text-center">
              <p className="font-display text-2xl font-bold">لا توجد آيات جديدة اليوم</p>
            </div>
          ) : (
            <>
              {/* Auditory Learning with 5-10 customizable listen tracker (Section 4.4) */}
              <div className="rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-xl font-bold">التلقين السمعي قبل الحفظ</h2>
                    <p className="text-xs text-[var(--sanad-ink-muted)]">
                      مقترح ٥–١٠ مرات استماع قابلة للتخصيص (غير إلزامية — القسم 4.4)
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <select
                      value={listenTarget}
                      onChange={(e) => setListenTarget(Number(e.target.value) as 5 | 7 | 10)}
                      className="px-2 py-1 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] font-mono-data"
                    >
                      <option value={5}>هدف: ٥ مرات</option>
                      <option value={7}>هدف: ٧ مرات</option>
                      <option value={10}>هدف: ١٠ مرات</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setListenCount((c) => c + 1)}
                      className="px-3 py-1 rounded bg-[var(--sanad-accent-soft)] text-[var(--sanad-accent)] font-mono-data font-semibold cursor-pointer"
                    >
                      +١ استماع ({listenCount}/{listenTarget})
                    </button>
                  </div>
                </div>

                <AudioRecitationBar
                  surah={newUnits[0].surah.n}
                  ayahStart={newUnits[0].ayah.n}
                  ayahEnd={
                    newUnits.filter((u) => u.surah.n === newUnits[0].surah.n).slice(-1)[0]?.ayah.n ??
                    newUnits[0].ayah.n
                  }
                  reciterId={state.settings.reciterId ?? 'alafasy'}
                  onReciterChange={(recId) =>
                    onUpdateState((prev) => ({
                      ...prev,
                      settings: { ...prev.settings, reciterId: recId },
                    }))
                  }
                />
              </div>

              {/* Exact 6-step Cumulative Builder + Fixed-slot Progressive Masking (4.3 & 4.5) */}
              {activeCumStep && (
                <div className="rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--sanad-border)] pb-3">
                    <div>
                      <h2 className="font-display text-2xl font-bold">{activeCumStep.labelAr}</h2>
                      <p className="text-xs text-[var(--sanad-ink-muted)] mt-0.5">
                        {activeCumStep.descriptionAr}
                      </p>
                    </div>
                    <span className="text-xs font-mono-data text-[var(--sanad-ink-muted)]">
                      {cumIdx + 1} / {cumulativeSteps.length}
                    </span>
                  </div>

                  {/* Progressive masking control: 0 -> 30 -> 60 -> 100% */}
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[var(--sanad-ink-muted)]">الإخفاء البصري التدريجي:</span>
                      {([0, 30, 60, 100] as MaskPct[]).map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => {
                            setMaskPct(pct);
                            setMemPeeked({});
                          }}
                          className={`px-2.5 py-1 rounded border font-mono-data cursor-pointer ${
                            maskPct === pct
                              ? 'border-[var(--sanad-accent)] bg-[var(--sanad-accent-soft)] text-[var(--sanad-accent)] font-semibold'
                              : 'border-[var(--sanad-border)] text-[var(--sanad-ink-muted)]'
                          }`}
                        >
                          {pct === 0 ? 'كامل' : `${pct}%`}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCumIdx((i) => Math.max(0, i - 1));
                          setMemPeeked({});
                        }}
                        disabled={cumIdx <= 0}
                        className="px-3 py-1.5 rounded border border-[var(--sanad-border)] disabled:opacity-35 cursor-pointer"
                      >
                        الخطوة السابقة
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCumIdx((i) => Math.min(cumulativeSteps.length - 1, i + 1));
                          setMemPeeked({});
                        }}
                        disabled={cumIdx >= cumulativeSteps.length - 1}
                        className="px-3 py-1.5 rounded bg-[var(--sanad-accent)] text-white dark:text-[#071A14] disabled:opacity-35 cursor-pointer"
                      >
                        الخطوة التالية
                      </button>
                    </div>
                  </div>

                  {/* Fixed-slot ayah display so hidden words NEVER shift lines */}
                  <div className="space-y-3">
                    {activeCumStep.units.map((u) => {
                      const aKey = `${u.surah.n}:${u.ayah.n}`;
                      return (
                        <div
                          key={aKey}
                          className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-bg)] p-4"
                        >
                          <p className="font-display text-2xl sm:text-[26px] leading-[2.3] text-justify" dir="rtl">
                            {u.words.map((word, wIdx) => {
                              const tokenId = `${aKey}:${wIdx}`;
                              const masked =
                                !memPeeked[tokenId] &&
                                shouldMaskWord(aKey, wIdx, u.words.length, maskPct);
                              return (
                                <span key={wIdx} className="inline-block ml-1.5 align-baseline">
                                  {masked ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setMemPeeked((prev) => ({ ...prev, [tokenId]: true }))
                                      }
                                      className="inline-block rounded bg-[var(--sanad-ink)]/15 text-transparent select-none px-0.5 hover:bg-[var(--sanad-ink)]/25 cursor-pointer"
                                    >
                                      {word}
                                    </button>
                                  ) : (
                                    <span>{word}</span>
                                  )}
                                </span>
                              );
                            })}
                            <span className="text-base font-mono-data opacity-70 mx-1">﴿{u.ayah.n}﴾</span>
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setStation('s4_recall');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-md bg-[var(--sanad-accent)] text-white dark:text-[#071A14] cursor-pointer"
                >
                  الانتقال إلى التسميع الغيبي واختبار الربط
                  <ArrowLeft className="w-4 h-4" />
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* STATION 4: ACTIVE RECALL + INTER-SECTION LINKING (4.6, 4.7, q-14) */}
      {station === 's4_recall' && (
        <div className="space-y-6">
          {newUnits.length === 0 ? (
            <div className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-8 text-center">
              <p className="font-display text-2xl font-bold">لا توجد آيات جديدة للتسميع اليوم</p>
            </div>
          ) : (
            <>
              <section className="space-y-3">
                <h2 className="font-display text-2xl font-bold">تسميع الآيات الجديدة غيبياً</h2>
                {newUnits.map((u) => renderRecitationCard(u, 'NEW'))}
              </section>

              {linkPairs.length > 0 && (
                <section className="space-y-3">
                  <div>
                    <h2 className="font-display text-2xl font-bold">
                      اختبار الربط بين الآيات (القسم 4.7 · ق-14)
                    </h2>
                    <p className="text-xs text-[var(--sanad-ink-muted)] mt-0.5">
                      الخطأ المؤكد في الانتقال من نهاية آية إلى بداية التالية يُحتسب تلقائياً على الآية التالية.
                    </p>
                  </div>
                  {linkPairs.map((pair) => {
                    const tail = pair.from.words.slice(-3).join(' ');
                    const head = pair.to.words.slice(0, 4).join(' ');
                    const shown = Boolean(linkRevealed[pair.id]);
                    const markedErr = Boolean(linkErrorMarked[pair.id]);

                    return (
                      <div
                        key={pair.id}
                        className="rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-5 space-y-3"
                      >
                        <div className="text-xs text-[var(--sanad-ink-muted)]">{pair.labelAr}</div>
                        <p className="font-display text-2xl text-[var(--sanad-ink)]">
                          ... {tail} ﴿{pair.from.ayah.n}﴾
                        </p>
                        <div className="pt-2 border-t border-[var(--sanad-border)] flex flex-wrap items-center justify-between gap-3">
                          {shown ? (
                            <p className="font-display text-2xl text-[var(--sanad-accent)]">{head} ...</p>
                          ) : (
                            <p className="text-xs text-[var(--sanad-ink-muted)]">
                              استحضر بداية الآية التالية قبل كشفها.
                            </p>
                          )}
                          <div className="flex items-center gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => toggleLinkTransitionError(pair.id, pair.to)}
                              className={`px-3 py-1.5 rounded border cursor-pointer ${
                                markedErr
                                  ? 'border-[var(--sanad-danger)] bg-[var(--sanad-danger-soft)] text-[var(--sanad-danger)] font-semibold'
                                  : 'border-[var(--sanad-border)] text-[var(--sanad-ink-muted)]'
                              }`}
                            >
                              {markedErr
                                ? `✓ سُجل خطأ انتقال على آية ${pair.to.ayah.n}`
                                : 'أخطأت في الانتقال (+١)'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setLinkRevealed((prev) => ({ ...prev, [pair.id]: !prev[pair.id] }))
                              }
                              className="px-3 py-1.5 rounded border border-[var(--sanad-border)] cursor-pointer"
                            >
                              {shown ? 'إخفاء' : 'كشف البداية'}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </section>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleCommitSession}
                  className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold rounded-md bg-[var(--sanad-accent)] text-white dark:text-[#071A14] cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  إنهاء واعتماد الجلسة اليومية
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* PENDING ERRORS RESOLUTION QUEUE (exact 3 spec choices: أخطأت / قرأت صحيحاً / لاحقاً) */}
      {station === 'pending' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[var(--sanad-ink-muted)]">
              المواضع غير المحسومة تُحفظ بحد أقصى {state.settings.pendingRetentionDays} يوماً ثم تُحذف تلقائياً دون تعديل الإتقان.
            </p>
            {pendingErrors.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onUpdateState((prev) => purgeAllPendingErrorsManually(prev, today).nextState)
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-[var(--sanad-danger)]/40 text-[var(--sanad-danger)] hover:bg-[var(--sanad-danger-soft)] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                حذف جميع المعلّقات الآن
              </button>
            )}
          </div>

          {deferredPendingNote && (
            <div className="px-4 py-2.5 rounded border border-[var(--sanad-border)] bg-[var(--sanad-surface-muted)] text-xs">
              {deferredPendingNote}
            </div>
          )}

          {pendingErrors.length === 0 ? (
            <div className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-8 text-center">
              <p className="font-display text-2xl font-bold">لا توجد مواضع معلّقة</p>
            </div>
          ) : (
            pendingErrors.map((err) => (
              <div
                key={err.id}
                className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <p className="text-sm font-semibold">
                    {formatSurahAyahRef(quran, err.key)} · موضع {err.wordPosition}
                  </p>
                  <p className="text-xs text-[var(--sanad-ink-muted)] font-mono-data">
                    أُنشئ في {err.createdLocalDate} · النوع: {err.errorType}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => handleResolvePending(err, 'READ_CORRECTLY')}
                    className="px-3 py-1.5 rounded border border-[var(--sanad-accent)] text-[var(--sanad-accent)] cursor-pointer"
                  >
                    قرأت صحيحاً
                  </button>
                  <button
                    type="button"
                    onClick={() => handleResolvePending(err, 'CONFIRMED_ERROR')}
                    className="px-3 py-1.5 rounded bg-[var(--sanad-danger)] text-white cursor-pointer"
                  >
                    أخطأت
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDeferredPendingNote(
                        `أُبقي الموضع (${formatSurahAyahRef(quran, err.key)}) معلّقاً دون تعديل الإتقان أو الموعد.`
                      )
                    }
                    className="px-3 py-1.5 rounded border border-[var(--sanad-border)] text-[var(--sanad-ink-muted)] cursor-pointer"
                  >
                    لاحقاً
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      <p className="text-[11px] text-[var(--sanad-ink-muted)] border-t border-[var(--sanad-border)] pt-4 leading-relaxed">
        {MANDATORY_RECITATION_DISCLAIMER_AR}
      </p>

      {/* User Correction Modal (Section 8.5) */}
      {correctionModalKey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-6 space-y-4">
            <h3 className="font-display text-2xl font-bold">تسجيل تصحيح يدوي</h3>
            <p className="text-xs text-[var(--sanad-ink-muted)]">
              يُحفظ التصحيح محلياً في جدول <code>user_corrections</code> لتحسين متابعتك الشخصية.
            </p>
            <textarea
              rows={3}
              value={correctionNote}
              onChange={(e) => setCorrectionNote(e.target.value)}
              placeholder="اكتب ملاحظتك أو التصحيح المطلوب لهذه الآية..."
              className="w-full rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] p-3 text-sm outline-none focus:border-[var(--sanad-accent)]"
            />
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setCorrectionModalKey(null);
                  setCorrectionNote('');
                }}
                className="px-3.5 py-2 rounded border border-[var(--sanad-border)] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleSaveCorrection}
                className="px-4 py-2 rounded bg-[var(--sanad-accent)] text-white dark:text-[#071A14] font-semibold cursor-pointer"
              >
                حفظ التصحيح
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
