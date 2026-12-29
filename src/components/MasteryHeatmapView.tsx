import { useMemo, useState } from 'react';
import { ArrowLeft, Calendar, CheckCircle2, Flame } from 'lucide-react';
import {
  ayahKeyToString,
  MASTERY_LABELS_AR,
  MasteryLevel,
  OUTCOME_LABELS_AR,
  type ReviewState,
  type SanadAppState,
} from '../domain/types';
import { addDays, compareDates, todayLocalDate } from '../domain/dateUtils';
import { calculateStreakDays } from '../domain/storage';
import { type QuranBundle } from '../domain/quranData';

interface MasteryHeatmapViewProps {
  state: SanadAppState;
  quran: QuranBundle;
  tafsir: Record<string, string>;
  onStartReview: () => void;
}

type FourState = 'UNSTARTED' | 'NEEDS_REVIEW' | 'PROGRESSING' | 'MASTERED';

function toFourState(rs: ReviewState | undefined): FourState {
  if (!rs) return 'UNSTARTED';
  if (rs.level === MasteryLevel.MASTERED) return 'MASTERED';
  if (rs.level === MasteryLevel.WEAK) return 'NEEDS_REVIEW';
  return 'PROGRESSING';
}

const FOUR_STATE_STYLE: Record<
  FourState,
  { label: string; cellClass: string; swatchClass: string }
> = {
  UNSTARTED: {
    label: 'لم يُبدأ',
    cellClass: 'bg-[var(--sanad-surface-muted)] text-[var(--sanad-ink-muted)] border-[var(--sanad-border)]',
    swatchClass: 'bg-[var(--sanad-surface-muted)] border border-[var(--sanad-border)]',
  },
  NEEDS_REVIEW: {
    label: 'ضعيف / يحتاج تثبيت',
    cellClass: 'bg-[var(--sanad-danger-soft)] text-[var(--sanad-danger)] border-[var(--sanad-danger)]/40',
    swatchClass: 'bg-[var(--sanad-danger)]',
  },
  PROGRESSING: {
    label: 'قيد التقدم',
    cellClass: 'bg-[var(--sanad-brass-soft)] text-[var(--sanad-brass)] border-[var(--sanad-brass)]/40',
    swatchClass: 'bg-[var(--sanad-brass)]',
  },
  MASTERED: {
    label: 'متقن',
    cellClass: 'bg-[var(--sanad-accent-soft)] text-[var(--sanad-accent)] border-[var(--sanad-accent)]/40',
    swatchClass: 'bg-[var(--sanad-accent)]',
  },
};

export function MasteryHeatmapView({
  state,
  quran,
  tafsir,
  onStartReview,
}: MasteryHeatmapViewProps) {
  const today = todayLocalDate();
  const [juzFilter, setJuzFilter] = useState<number>(0); // 0 = all 114 surahs
  const [selectedSurahNum, setSelectedSurahNum] = useState<number>(1);
  const [inspectedAyah, setInspectedAyah] = useState<number>(1);

  const streak = useMemo(() => calculateStreakDays(state, today), [state, today]);

  const weeklyStats = useMemo(() => {
    let mins = 0;
    let newA = 0;
    let revA = 0;
    let days = 0;
    for (let i = 0; i < 7; i++) {
      const d = addDays(today, -i);
      const st = state.dailyStats[`${state.settings.activeRiwaya}:${d}`];
      if (st) {
        mins += st.learningMinutes;
        newA += st.newAyahsCount;
        revA += st.reviewedAyahsCount;
        if (st.isCompletedDay) days++;
      }
    }
    return { mins, newA, revA, days };
  }, [state.dailyStats, state.settings.activeRiwaya, today]);

  const monthlyStats = useMemo(() => {
    let mins = 0;
    let newA = 0;
    let revA = 0;
    let days = 0;
    for (let i = 0; i < 30; i++) {
      const d = addDays(today, -i);
      const st = state.dailyStats[`${state.settings.activeRiwaya}:${d}`];
      if (st) {
        mins += st.learningMinutes;
        newA += st.newAyahsCount;
        revA += st.reviewedAyahsCount;
        if (st.isCompletedDay) days++;
      }
    }
    return { mins, newA, revA, days };
  }, [state.dailyStats, state.settings.activeRiwaya, today]);

  const surahSummaries = useMemo(() => {
    return quran.surahs
      .filter((s) => {
        if (juzFilter === 0) return true;
        return s.ayahs.some((a) => a.j === juzFilter);
      })
      .map((s) => {
        let mastered = 0;
        let weak = 0;
        let progressing = 0;
        let due = 0;
        for (const a of s.ayahs) {
          const rs = state.progress[ayahKeyToString({ riwayaId: 'hafs', surahNumber: s.n, ayahNumber: a.n })];
          if (!rs) continue;
          if (compareDates(rs.dueDate, today) <= 0) due++;
          if (rs.level === MasteryLevel.MASTERED) mastered++;
          else if (rs.level === MasteryLevel.WEAK) weak++;
          else progressing++;
        }
        const total = s.ayahs.length;
        return {
          surah: s,
          total,
          mastered,
          weak,
          progressing,
          due,
          pct: total > 0 ? Math.round((mastered / total) * 100) : 0,
        };
      });
  }, [quran.surahs, juzFilter, state.progress, today]);

  const activeSurah = quran.surahs[selectedSurahNum - 1] ?? quran.surahs[0];
  const inspectedAyahObj =
    activeSurah.ayahs.find((a) => a.n === inspectedAyah) ?? activeSurah.ayahs[0];
  const inspectedKeyStr = ayahKeyToString({
    riwayaId: 'hafs',
    surahNumber: activeSurah.n,
    ayahNumber: inspectedAyahObj.n,
  });
  const inspectedProgress = state.progress[inspectedKeyStr];

  const totalTracked = Object.keys(state.progress).length;
  const totalMastered = Object.values(state.progress).filter(
    (p) => p.level === MasteryLevel.MASTERED
  ).length;
  const totalWeak = Object.values(state.progress).filter(
    (p) => p.level === MasteryLevel.WEAK
  ).length;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[var(--sanad-border)] pb-5">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[var(--sanad-ink)]">
            خريطة الإتقان الكاملة
          </h1>
          <p className="text-sm text-[var(--sanad-ink-muted)] mt-1">
            تغطية شاملة لجميع السور (١١٤ سورة · ٦٬٢٣٦ آية) مع التسمية النصية بجانب كل لون
          </p>
        </div>
        <button
          type="button"
          onClick={onStartReview}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-[var(--sanad-accent)] text-white dark:text-[#071A14] hover:bg-[var(--sanad-accent-hover)] cursor-pointer self-start"
        >
          انتقل للمراجعة
          <ArrowLeft className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Top stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-4">
          <div className="text-xs text-[var(--sanad-ink-muted)] flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--sanad-accent)]" />
            متقن من ٦٬٢٣٦
          </div>
          <p className="text-2xl font-bold font-mono-data mt-1 text-[var(--sanad-accent)]">
            {totalMastered}
          </p>
          <p className="text-[11px] text-[var(--sanad-ink-muted)] font-mono-data">
            {totalTracked} آية بدأتها · {totalWeak} ضعيفة
          </p>
        </div>

        <div className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-4">
          <div className="text-xs text-[var(--sanad-ink-muted)] flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 text-[var(--sanad-brass)]" />
            السلسلة الحالية
          </div>
          <p className="text-2xl font-bold font-mono-data mt-1">{streak} يوم</p>
          <p className="text-[11px] text-[var(--sanad-ink-muted)]">أيام الراحة لا تكسرها</p>
        </div>

        <div className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-4">
          <div className="text-xs text-[var(--sanad-ink-muted)] flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5" />
            آخر ٧ أيام
          </div>
          <p className="text-2xl font-bold font-mono-data mt-1">{weeklyStats.mins} د</p>
          <p className="text-[11px] text-[var(--sanad-ink-muted)] font-mono-data">
            {weeklyStats.days} أيام مكتملة
          </p>
        </div>

        <div className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-4">
          <div className="text-xs text-[var(--sanad-ink-muted)]">الإنجاز الشهري (٣٠ ي)</div>
          <p className="text-2xl font-bold font-mono-data mt-1">
            {monthlyStats.mins} د
          </p>
          <p className="text-[11px] text-[var(--sanad-ink-muted)] font-mono-data">
            {monthlyStats.days} ي · {monthlyStats.revA} مراجعة · {monthlyStats.newA} جديدة
          </p>
        </div>
      </div>

      {/* Explicit Color + Arabic Text Legend (Accessibility rule) */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[var(--sanad-ink-muted)]">
        {(['MASTERED', 'PROGRESSING', 'NEEDS_REVIEW', 'UNSTARTED'] as FourState[]).map((st) => (
          <div key={st} className="inline-flex items-center gap-2">
            <span className={`w-3 h-3 rounded-sm ${FOUR_STATE_STYLE[st].swatchClass}`} />
            <span>{FOUR_STATE_STYLE[st].label}</span>
          </div>
        ))}
      </div>

      {/* Surah Drilldown & Inspector */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--sanad-border)] pb-3">
            <div>
              <h2 className="font-display text-2xl font-bold">{activeSurah.name}</h2>
              <p className="text-xs text-[var(--sanad-ink-muted)] font-mono-data">
                سورة {activeSurah.n} · {activeSurah.ayahs.length} آية · {activeSurah.type === 'Meccan' ? 'مكية' : 'مدنية'}
              </p>
            </div>
            <select
              value={activeSurah.n}
              onChange={(e) => {
                setSelectedSurahNum(Number(e.target.value));
                setInspectedAyah(1);
              }}
              aria-label="اختيار سورة للتفاصيل"
              className="px-3 py-1.5 text-xs rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)]"
            >
              {quran.surahs.map((s) => (
                <option key={s.n} value={s.n}>
                  {s.n}. {s.name} ({s.ayahs.length})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-6 sm:grid-cols-10 md:grid-cols-12 gap-1.5 max-h-[340px] overflow-y-auto p-1">
            {activeSurah.ayahs.map((a) => {
              const rs = state.progress[ayahKeyToString({
                riwayaId: 'hafs',
                surahNumber: activeSurah.n,
                ayahNumber: a.n,
              })];
              const four = toFourState(rs);
              const isSelected = inspectedAyahObj.n === a.n;
              return (
                <button
                  key={a.n}
                  type="button"
                  onClick={() => setInspectedAyah(a.n)}
                  title={`آية ${a.n} — ${rs ? MASTERY_LABELS_AR[rs.level] : 'لم يُبدأ'}`}
                  className={`h-8 rounded border text-[11px] font-mono-data font-medium cursor-pointer transition-transform ${
                    FOUR_STATE_STYLE[four].cellClass
                  } ${isSelected ? 'ring-2 ring-[var(--sanad-ink)] ring-offset-1 ring-offset-[var(--sanad-surface)]' : ''}`}
                >
                  {a.n}
                </button>
              );
            })}
          </div>
        </div>

        {/* Ayah Inspector */}
        <aside className="rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-5 space-y-3">
          <div className="border-b border-[var(--sanad-border)] pb-2.5">
            <h3 className="font-semibold text-sm">
              {activeSurah.name} · آية {inspectedAyahObj.n}
            </h3>
            <p className="text-[11px] text-[var(--sanad-ink-muted)] font-mono-data">
              ص {inspectedAyahObj.p} · الجزء {inspectedAyahObj.j}
            </p>
          </div>

          <p className="font-display text-xl leading-[2] text-[var(--sanad-ink)]">
            {inspectedAyahObj.t}
          </p>

          <p className="text-xs text-[var(--sanad-ink-muted)] leading-relaxed border-t border-[var(--sanad-border)] pt-2.5">
            {tafsir[`${activeSurah.n}:${inspectedAyahObj.n}`] ?? ''}
          </p>

          <div className="border-t border-[var(--sanad-border)] pt-3 space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-[var(--sanad-ink-muted)]">الحالة</span>
              <span className="font-semibold">
                {inspectedProgress ? MASTERY_LABELS_AR[inspectedProgress.level] : 'لم يُبدأ بعد'}
              </span>
            </div>
            {inspectedProgress && (
              <>
                <div className="flex justify-between">
                  <span className="text-[var(--sanad-ink-muted)]">الفاصل الحالي</span>
                  <span className="font-mono-data">{inspectedProgress.intervalDays} يوم</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--sanad-ink-muted)]">الموعد المستحق</span>
                  <span className="font-mono-data">{inspectedProgress.dueDate}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--sanad-ink-muted)]">تثبيتات متتالية</span>
                  <span className="font-mono-data">{inspectedProgress.consecutiveConsolidations} / 2</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--sanad-ink-muted)]">نجاحات الخروج من الضعف</span>
                  <span className="font-mono-data">{inspectedProgress.weakExitSuccesses} / 2</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--sanad-ink-muted)]">إجمالي الأخطاء المؤكدة</span>
                  <span className="font-mono-data">{inspectedProgress.totalConfirmedErrors}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--sanad-ink-muted)]">آخر نتيجة</span>
                  <span>
                    {inspectedProgress.lastOutcome
                      ? OUTCOME_LABELS_AR[inspectedProgress.lastOutcome]
                      : 'حفظ أول'}
                  </span>
                </div>
              </>
            )}
          </div>
        </aside>
      </section>

      {/* All 114 Surahs Overview Grid */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-bold">جميع السور ({surahSummaries.length})</h2>
          <select
            value={juzFilter}
            onChange={(e) => setJuzFilter(Number(e.target.value))}
            aria-label="تصفية حسب الجزء"
            className="px-3 py-1.5 text-xs rounded border border-[var(--sanad-border)] bg-[var(--sanad-surface)] font-mono-data"
          >
            <option value={0}>كل الأجزاء (1–30)</option>
            {Array.from({ length: 30 }, (_, i) => i + 1).map((j) => (
              <option key={j} value={j}>
                الجزء {j}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
          {surahSummaries.map(({ surah, total, mastered, weak, due, pct }) => (
            <button
              key={surah.n}
              type="button"
              onClick={() => {
                setSelectedSurahNum(surah.n);
                setInspectedAyah(1);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`text-right rounded-lg border p-3 transition-colors cursor-pointer ${
                activeSurah.n === surah.n
                  ? 'border-[var(--sanad-accent)] bg-[var(--sanad-accent-soft)]'
                  : 'border-[var(--sanad-border)] bg-[var(--sanad-surface)] hover:border-[var(--sanad-accent)]/50'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] text-[var(--sanad-ink-muted)] font-mono-data">
                <span>{surah.n}</span>
                <span>{mastered}/{total}</span>
              </div>
              <p className="font-display text-base font-bold text-[var(--sanad-ink)] truncate mt-0.5">
                {surah.name}
              </p>
              <div className="h-1.5 w-full rounded bg-[var(--sanad-surface-muted)] overflow-hidden mt-2">
                <div
                  className="h-full bg-[var(--sanad-accent)]"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p className="text-[10px] text-[var(--sanad-ink-muted)] mt-1.5 font-mono-data">
                {weak > 0
                  ? `${weak} ضعيف`
                  : due > 0
                  ? `${due} مستحق`
                  : mastered === total
                  ? 'متقنة كاملة'
                  : mastered > 0
                  ? `${pct}% متقن`
                  : 'لم يُبدأ'}
              </p>
            </button>
          ))}
        </div>
      </section>

      {/* Review History Audit Log (Section 11.2 review_history) */}
      <section className="space-y-3 pt-4 border-t border-[var(--sanad-border)]">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl font-bold">سجل المراجعات والتقييمات ({state.history.length})</h2>
          <span className="text-xs text-[var(--sanad-ink-muted)]">أحدث ٢٠ قرار مراجعة</span>
        </div>

        {state.history.length === 0 ? (
          <p className="text-xs text-[var(--sanad-ink-muted)]">
            لم تُسجل أي مراجعات بعد. سيظهر هنا كل انتقال إتقان ومستوى تكيف وسببه.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)]">
            <table className="w-full text-xs text-right">
              <thead className="bg-[var(--sanad-surface-muted)] border-b border-[var(--sanad-border)]">
                <tr>
                  <th className="px-3 py-2">التاريخ</th>
                  <th className="px-3 py-2">الآية</th>
                  <th className="px-3 py-2">النتيجة</th>
                  <th className="px-3 py-2">التحول</th>
                  <th className="px-3 py-2">التكيف</th>
                  <th className="px-3 py-2">ملاحظة القرار</th>
                </tr>
              </thead>
              <tbody>
                {state.history.slice(0, 20).map((h) => {
                  const s = quran.surahs[h.key.surahNumber - 1];
                  return (
                    <tr key={h.id} className="border-b border-[var(--sanad-border)] last:border-b-0">
                      <td className="px-3 py-2 font-mono-data">{h.reviewLocalDate}</td>
                      <td className="px-3 py-2 font-medium">
                        {s ? s.name : `سورة ${h.key.surahNumber}`} · {h.key.ayahNumber}
                      </td>
                      <td className="px-3 py-2">{OUTCOME_LABELS_AR[h.outcome]}</td>
                      <td className="px-3 py-2 font-mono-data">
                        {h.stateBefore ? MASTERY_LABELS_AR[h.stateBefore.level] : 'جديد'} ←{' '}
                        {h.stateAfter ? MASTERY_LABELS_AR[h.stateAfter.level] : '—'}
                      </td>
                      <td className="px-3 py-2 font-mono-data">{h.adaptationLevelApplied}</td>
                      <td className="px-3 py-2 text-[var(--sanad-ink-muted)]">{h.decisionNote}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
