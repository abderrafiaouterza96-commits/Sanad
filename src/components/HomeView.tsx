import { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  Flame,
  Layers,
  RotateCcw,
  Target,
} from 'lucide-react';
import {
  ADAPTATION_LABELS_AR,
  MasteryLevel,
  SESSION_STATUS_LABELS_AR,
  SessionStatus,
  type SanadAppState,
} from '../domain/types';
import { compareDates, isRestDay, todayLocalDate } from '../domain/dateUtils';
import {
  isLastThreeDaysOfMonth,
  planDailySession,
  wordCountAdvisory,
} from '../domain/adaptation';
import { calculateStreakDays } from '../domain/storage';
import { type QuranBundle } from '../domain/quranData';
import {
  formatSurahAyahRef,
  LEARNING_PATH_META,
  pickNextNewAyahs,
} from '../domain/learningPath';
import { PWAInstallButton } from './PWAControls';
import type { LabTab } from './EngineeringLabView';
import manuscriptAccentImg from '../assets/images/sanad_manuscript_accent_1798567413309.jpg';

interface HomeViewProps {
  state: SanadAppState;
  quran: QuranBundle;
  tafsir: Record<string, string>;
  onStartSession: () => void;
  onOpenLab: (tab?: LabTab) => void;
  onOpenHeatmap: () => void;
  onOpenMushaf: () => void;
  onOpenMutashabihat: () => void;
  onOpenPendingReview: () => void;
  onRecoverSessions: () => void;
}

export function HomeView({
  state,
  quran,
  tafsir,
  onStartSession,
  onOpenLab,
  onOpenHeatmap,
  onOpenMushaf,
  onOpenMutashabihat,
  onOpenPendingReview,
  onRecoverSessions,
}: HomeViewProps) {
  const today = todayLocalDate();
  const isTodayRest = isRestDay(
    today,
    state.settings.restWeekdays,
    new Set(),
    state.settings.learningDayHistory
  );
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  const fridayReviewOnlyToday = weekday === 5 && state.settings.fridayReviewOnly;
  const monthEndReviewOnlyToday =
    state.settings.monthEndReviewOnly && isLastThreeDaysOfMonth(today);
  const reviewOnlyToday = fridayReviewOnlyToday || monthEndReviewOnlyToday;

  const progressValues = Object.values(state.progress);
  const dueItems = useMemo(
    () => progressValues.filter((p) => compareDates(p.dueDate, today) <= 0),
    [progressValues, today]
  );
  const masteredCount = useMemo(
    () => progressValues.filter((p) => p.level === MasteryLevel.MASTERED).length,
    [progressValues]
  );
  const weakOrAttentionItems = useMemo(
    () =>
      progressValues
        .filter((p) => p.level === MasteryLevel.WEAK || compareDates(p.dueDate, today) < 0)
        .sort((a, b) => {
          const aw = a.level === MasteryLevel.WEAK ? 0 : 1;
          const bw = b.level === MasteryLevel.WEAK ? 0 : 1;
          if (aw !== bw) return aw - bw;
          return compareDates(a.dueDate, b.dueDate);
        })
        .slice(0, 5),
    [progressValues, today]
  );

  const recentDueCount = useMemo(
    () => dueItems.filter((p) => p.intervalDays <= 7).length,
    [dueItems]
  );
  const oldDueCount = useMemo(
    () => dueItems.filter((p) => p.intervalDays > 7).length,
    [dueItems]
  );

  const pendingErrors = useMemo(
    () => state.errors.filter((e) => e.decision === 'UNDECIDED'),
    [state.errors]
  );
  const openSessions = useMemo(
    () =>
      state.sessions.filter(
        (s) => s.status === SessionStatus.INCOMPLETE && s.appliedAtIso === null
      ),
    [state.sessions]
  );
  const lastCompletedSession = useMemo(
    () => state.sessions.find((s) => s.appliedAtIso !== null) ?? null,
    [state.sessions]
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

  const nextNewUnits = useMemo(
    () =>
      pickNextNewAyahs(
        quran,
        tafsir,
        state.progress,
        state.settings,
        plan.executableNewAyahs,
        state.importedAyahTexts
      ),
    [quran, tafsir, state.progress, state.settings, plan.executableNewAyahs, state.importedAyahTexts]
  );

  const plannedWordCount = useMemo(
    () => nextNewUnits.reduce((sum, u) => sum + u.words.length, 0),
    [nextNewUnits]
  );
  const wordWarning = wordCountAdvisory(plannedWordCount);
  const streak = useMemo(() => calculateStreakDays(state, today), [state, today]);
  const pathMeta = LEARNING_PATH_META[state.settings.learningPath];

  const goalTarget = state.settings.goalTargetAyahs ?? 564;
  const goalPct = Math.min(100, Math.round((progressValues.length / Math.max(1, goalTarget)) * 100));

  const newRangeText =
    nextNewUnits.length > 0
      ? `${nextNewUnits[0].surah.name}: ${nextNewUnits[0].ayah.n}–${
          nextNewUnits[nextNewUnits.length - 1].surah.n === nextNewUnits[0].surah.n
            ? nextNewUnits[nextNewUnits.length - 1].ayah.n
            : `${nextNewUnits[nextNewUnits.length - 1].surah.name} ${nextNewUnits[nextNewUnits.length - 1].ayah.n}`
        }`
      : 'لا جديد اليوم';

  return (
    <div className="space-y-8">
      {/* Open incomplete session recovery banner */}
      {openSessions.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-lg border border-[var(--sanad-brass)]/40 bg-[var(--sanad-brass-soft)]">
          <div className="flex items-start gap-2.5">
            <RotateCcw className="w-4 h-4 text-[var(--sanad-brass)] mt-0.5 shrink-0" />
            <div className="text-sm">
              <p className="font-semibold text-[var(--sanad-ink)]">
                توجد ({openSessions.length}) جلسة مفتوحة لم تُستكمل
              </p>
              <p className="text-xs text-[var(--sanad-ink-muted)] mt-0.5">
                إغلاقها سيُقيّم كل موضع بتاريخ تقييمه الأصلي دون احتسابها لرفع مستوى التكيف.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRecoverSessions}
            className="px-3.5 py-2 text-xs font-semibold rounded-md bg-[var(--sanad-brass)] text-white shrink-0 cursor-pointer"
          >
            إغلاق واستعادة الآن
          </button>
        </div>
      )}

      {/* Gentle pending notice (>= 5 items) */}
      {plan.pendingGentleNotice && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)]">
          <div className="flex items-start gap-2.5 text-sm">
            <AlertTriangle className="w-4 h-4 text-[var(--sanad-brass)] mt-0.5 shrink-0" />
            <p className="text-[var(--sanad-ink)]">{plan.pendingGentleNotice}</p>
          </div>
          <button
            type="button"
            onClick={onOpenPendingReview}
            className="px-3 py-1.5 text-xs font-semibold rounded border border-[var(--sanad-border)] hover:bg-[var(--sanad-surface-muted)] shrink-0 cursor-pointer"
          >
            حسم المعلّقات
          </button>
        </div>
      )}

      {/* Editorial split hero */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-6 sm:p-8">
        <div className="lg:col-span-7 space-y-5">
          <p className="text-xs font-medium text-[var(--sanad-ink-muted)]">
            حفص عن عاصم · مسار {pathMeta.titleAr} · {isTodayRest ? 'يوم راحة لا يكسر السلسلة' : `خطة اليوم (${state.settings.sessionDurationMinutes} دقيقة)`}
          </p>
          <h1 className="font-display text-3xl sm:text-5xl font-bold leading-tight text-[var(--sanad-ink)]">
            رفيقك الشخصي لحفظ القرآن وفهمه ومراجعته وتسميعه
          </h1>
          <p className="text-sm sm:text-base text-[var(--sanad-ink-muted)] leading-relaxed max-w-xl">
            يجمع بين الفهم الموضوعي والخرائط الذهنية والذاكرة البصرية والتلقين السمعي والحفظ التراكمي والاسترجاع النشط والمراجعة المتباعدة المتكيفة.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={onStartSession}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-md bg-[var(--sanad-accent)] text-white dark:text-[#071A14] hover:bg-[var(--sanad-accent-hover)] transition-colors cursor-pointer"
            >
              ابدأ الورد اليومي
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onOpenMushaf}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-md border border-[var(--sanad-border)] hover:bg-[var(--sanad-surface-muted)] transition-colors cursor-pointer"
            >
              <BookOpen className="w-4 h-4" />
              المصحف
            </button>
            <button
              type="button"
              onClick={onOpenMutashabihat}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-md border border-[var(--sanad-border)] hover:bg-[var(--sanad-surface-muted)] transition-colors cursor-pointer"
            >
              المتشابهات
            </button>
            <PWAInstallButton />
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="aspect-[4/3] w-full overflow-hidden rounded-lg border border-[var(--sanad-border)]">
            <img
              src={manuscriptAccentImg}
              alt="زخرفة مخطوطة هادئة"
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      </section>

      {/* Section 8.1 Core Metrics Grid (Due, Progress, Streak, Goal) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-5 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-[var(--sanad-ink-muted)]">
            <Layers className="w-3.5 h-3.5" />
            المراجعة المستحقة
          </div>
          <p className="text-3xl font-bold font-mono-data text-[var(--sanad-ink)]">{dueItems.length}</p>
          <p className="text-xs text-[var(--sanad-ink-muted)] font-mono-data">
            قريبة {recentDueCount} · قديمة {oldDueCount}
          </p>
        </div>

        <div className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-5 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-[var(--sanad-ink-muted)]">
            <CheckCircle2 className="w-3.5 h-3.5" />
            مستوى التقدم
          </div>
          <p className="text-3xl font-bold font-mono-data text-[var(--sanad-accent)]">
            {masteredCount}
          </p>
          <p className="text-xs text-[var(--sanad-ink-muted)] font-mono-data">
            متقن من {progressValues.length} محفوظة
          </p>
        </div>

        <div className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-5 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-[var(--sanad-ink-muted)]">
            <Flame className="w-3.5 h-3.5 text-[var(--sanad-brass)]" />
            سلسلة الإنجاز
          </div>
          <p className="text-3xl font-bold font-mono-data text-[var(--sanad-ink)]">{streak}</p>
          <p className="text-xs text-[var(--sanad-ink-muted)]">يوم (الراحة لا تكسر السلسلة)</p>
        </div>

        <div className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-5 space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs text-[var(--sanad-ink-muted)]">
            <Target className="w-3.5 h-3.5 text-[var(--sanad-accent)]" />
            الهدف الشخصي
          </div>
          <p className="text-sm font-bold text-[var(--sanad-ink)] truncate">
            {state.settings.goalTitle ?? 'إتقان جزء عمّ'}
          </p>
          <div className="h-1.5 w-full rounded bg-[var(--sanad-surface-muted)] overflow-hidden">
            <div className="h-full bg-[var(--sanad-accent)]" style={{ width: `${goalPct}%` }} />
          </div>
          <p className="text-[11px] font-mono-data text-[var(--sanad-ink-muted)]">
            {goalPct}% ({progressValues.length}/{goalTarget} آية)
          </p>
        </div>
      </section>

      {/* Section 8.1 Full Dashboard Cards: Today's Daily Plan + Last Session + Attention Items */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Card 1: Daily Plan (6.5 exact range) */}
        <div className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--sanad-border)] pb-3">
            <h2 className="font-display text-2xl font-bold">الورد اليومي</h2>
            <span className="text-xs font-mono-data text-[var(--sanad-ink-muted)]">{today}</span>
          </div>

          {reviewOnlyToday && (
            <p className="text-xs text-[var(--sanad-accent)] bg-[var(--sanad-accent-soft)] rounded px-3 py-2">
              {fridayReviewOnlyToday
                ? 'اليوم هو الجمعة — مراجعة فقط بدون حفظ جديد (7.5).'
                : 'آخر ٣ أيام من الشهر — مراجعة عامة بدون حفظ جديد (7.5).'}
            </p>
          )}
          {plan.loadWarning && (
            <p className="text-xs text-[var(--sanad-brass)] bg-[var(--sanad-brass-soft)] rounded px-3 py-2">
              {plan.loadWarning}
            </p>
          )}
          {wordWarning && (
            <p className="text-xs text-[var(--sanad-brass)] bg-[var(--sanad-brass-soft)] rounded px-3 py-2">
              {wordWarning}
            </p>
          )}

          <dl className="space-y-2.5 text-xs">
            <div className="flex justify-between">
              <dt className="text-[var(--sanad-ink-muted)]">نطاق الجديد اليوم</dt>
              <dd className="font-medium text-left">{newRangeText}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[var(--sanad-ink-muted)]">عدد الآيات والكلمات</dt>
              <dd className="font-mono-data">{plan.executableNewAyahs} آية ({plannedWordCount} كلمة)</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[var(--sanad-ink-muted)]">وقت المراجعة المقدّر</dt>
              <dd className="font-mono-data">{plan.reviewEstimatedMinutes} د</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[var(--sanad-ink-muted)]">مستوى التكيف</dt>
              <dd className="font-semibold">{ADAPTATION_LABELS_AR[state.adaptation.level]}</dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={() => onOpenLab('settings')}
            className="text-xs text-[var(--sanad-accent)] hover:underline cursor-pointer pt-2 border-t border-[var(--sanad-border)] w-full text-right"
          >
            تعديل الخطة والمسار والهدف ←
          </button>
        </div>

        {/* Card 2: Last Session (Section 8.1) */}
        <div className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-6 space-y-4">
          <div className="flex items-center gap-2 border-b border-[var(--sanad-border)] pb-3">
            <Clock className="w-4 h-4 text-[var(--sanad-accent)]" />
            <h2 className="font-display text-2xl font-bold">آخر جلسة</h2>
          </div>

          {!lastCompletedSession ? (
            <p className="text-sm text-[var(--sanad-ink-muted)] leading-relaxed">
              لم تكمل جلستك الأولى بعد. اضغط «ابدأ الورد اليومي» للبدء بخطوتك الأولى.
            </p>
          ) : (
            <dl className="space-y-2.5 text-xs">
              <div className="flex justify-between">
                <dt className="text-[var(--sanad-ink-muted)]">التاريخ</dt>
                <dd className="font-mono-data">{lastCompletedSession.startedLocalDate}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--sanad-ink-muted)]">المدة الفعلية</dt>
                <dd className="font-mono-data">{Math.max(1, Math.round(lastCompletedSession.durationSec / 60))} د</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--sanad-ink-muted)]">الحالة</dt>
                <dd className="font-medium">{SESSION_STATUS_LABELS_AR[lastCompletedSession.status]}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--sanad-ink-muted)]">الأخطاء المؤكدة</dt>
                <dd className="font-mono-data">{lastCompletedSession.confirmedErrorCount}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--sanad-ink-muted)]">مواضع معلّقة</dt>
                <dd className="font-mono-data">{lastCompletedSession.pendingCount}</dd>
              </div>
            </dl>
          )}

          <button
            type="button"
            onClick={onOpenHeatmap}
            className="text-xs text-[var(--sanad-accent)] hover:underline cursor-pointer pt-2 border-t border-[var(--sanad-border)] w-full text-right"
          >
            عرض سجل المراجعات والإتقان ←
          </button>
        </div>

        {/* Card 3: Attention Items (Section 8.1) */}
        <div className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--sanad-border)] pb-3">
            <h2 className="font-display text-2xl font-bold">مواضع تحتاج اهتماماً</h2>
            <span className="text-xs font-mono-data text-[var(--sanad-danger)]">
              {weakOrAttentionItems.length}
            </span>
          </div>

          {weakOrAttentionItems.length === 0 ? (
            <p className="text-sm text-[var(--sanad-ink-muted)] leading-relaxed">
              لا توجد مواضع ضعيفة أو متأخرة حالياً. استمر بوتيرتك الهادئة.
            </p>
          ) : (
            <ul className="space-y-2.5 text-xs">
              {weakOrAttentionItems.map((item) => (
                <li
                  key={`${item.key.surahNumber}:${item.key.ayahNumber}`}
                  className="flex items-center justify-between border-b border-[var(--sanad-border)] last:border-b-0 pb-2 last:pb-0"
                >
                  <span className="font-medium text-[var(--sanad-ink)]">
                    {formatSurahAyahRef(quran, item.key)}
                  </span>
                  <span
                    className={
                      item.level === MasteryLevel.WEAK
                        ? 'text-[var(--sanad-danger)] font-semibold'
                        : 'text-[var(--sanad-brass)] font-mono-data'
                    }
                  >
                    {item.level === MasteryLevel.WEAK ? 'ضعيف' : `مستحق ${item.dueDate}`}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {pendingErrors.length > 0 && (
            <button
              type="button"
              onClick={onOpenPendingReview}
              className="text-xs text-[var(--sanad-brass)] hover:underline cursor-pointer pt-2 border-t border-[var(--sanad-border)] w-full text-right"
            >
              حسم المواضع المعلّقة ({pendingErrors.length}) ←
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
