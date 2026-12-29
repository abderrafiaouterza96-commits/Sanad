import { useMemo, useState } from 'react';
import { CheckCircle2, Eye, HelpCircle, Scale, XCircle } from 'lucide-react';
import { type QuranBundle } from '../domain/quranData';
import {
  discoverMutashabihatPairs,
  type MutashabihatPair,
} from '../domain/arabicMatching';
import { findThematicUnitForAyah, getSurahThematicMeta } from '../domain/thematicData';

interface MutashabihatLabViewProps {
  quran: QuranBundle;
}

export function MutashabihatLabView({ quran }: MutashabihatLabViewProps) {
  const [surahFilter, setSurahFilter] = useState<number>(0);
  const [mode, setMode] = useState<'compare' | 'quiz'>('compare');
  const [selectedPairId, setSelectedPairId] = useState<string | null>(null);
  const [quizAnswer, setQuizAnswer] = useState<Record<string, 'correct' | 'wrong'>>({});
  const [quizRevealed, setQuizRevealed] = useState<Record<string, boolean>>({});

  const pairs = useMemo(
    () => discoverMutashabihatPairs(quran, 50, surahFilter),
    [quran, surahFilter]
  );

  const activePair: MutashabihatPair | null = useMemo(() => {
    if (pairs.length === 0) return null;
    return pairs.find((p) => p.id === selectedPairId) ?? pairs[0];
  }, [pairs, selectedPairId]);

  const handleQuizWordClick = (pair: MutashabihatPair, side: 'A' | 'B', wordIdx: number) => {
    const isDiff =
      side === 'A'
        ? pair.diffIndicesA.includes(wordIdx)
        : pair.diffIndicesB.includes(wordIdx);
    const key = `${pair.id}:${side}`;
    setQuizAnswer((prev) => ({ ...prev, [key]: isDiff ? 'correct' : 'wrong' }));
    if (isDiff) {
      setQuizRevealed((prev) => ({ ...prev, [pair.id]: true }));
    }
  };

  const renderWords = (
    text: string,
    diffIndices: number[],
    pair: MutashabihatPair,
    side: 'A' | 'B',
    hideHighlights: boolean
  ) => {
    const words = text.replace(/^\uFEFF/, '').trim().split(/\s+/).filter(Boolean);
    return (
      <p className="font-display text-2xl leading-[2.2] text-[var(--sanad-ink)]" dir="rtl">
        {words.map((word, idx) => {
          const isDiff = diffIndices.includes(idx);
          if (mode === 'quiz' && hideHighlights) {
            return (
              <button
                key={idx}
                type="button"
                onClick={() => handleQuizWordClick(pair, side, idx)}
                className="inline-block ml-1.5 px-1 rounded hover:bg-[var(--sanad-brass-soft)] cursor-pointer transition-colors"
                title="انقر إذا كانت هذه الكلمة هي موضع الاختلاف"
              >
                {word}
              </button>
            );
          }
          return (
            <span
              key={idx}
              className={`inline-block ml-1.5 px-1 rounded ${
                isDiff
                  ? 'bg-[var(--sanad-brass-soft)] text-[var(--sanad-brass)] font-bold underline decoration-[var(--sanad-brass)]/70 underline-offset-4'
                  : ''
              }`}
            >
              {word}
            </span>
          );
        })}
      </p>
    );
  };

  const themeA = activePair
    ? findThematicUnitForAyah(
        getSurahThematicMeta(quran.surahs[activePair.surahA - 1]),
        activePair.ayahA
      )
    : null;
  const themeB = activePair
    ? findThematicUnitForAyah(
        getSurahThematicMeta(quran.surahs[activePair.surahB - 1]),
        activePair.ayahB
      )
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[var(--sanad-border)] pb-5">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[var(--sanad-ink)]">
            مختبر المتشابهات
          </h1>
          <p className="text-sm text-[var(--sanad-ink-muted)] mt-1">
            مقارنة جنباً إلى جنب، تمييز الكلمات المختلفة، ربط موضوعي، واختبار تحديد الاختلاف (القسم 8.3)
          </p>
        </div>

        <div className="inline-flex rounded-md border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-0.5 text-xs font-medium self-start">
          <button
            type="button"
            onClick={() => setMode('compare')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded cursor-pointer ${
              mode === 'compare'
                ? 'bg-[var(--sanad-accent)] text-white dark:text-[#071A14]'
                : 'text-[var(--sanad-ink-muted)]'
            }`}
          >
            <Scale className="w-3.5 h-3.5" />
            المقارنة المباشرة
          </button>
          <button
            type="button"
            onClick={() => setMode('quiz')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded cursor-pointer ${
              mode === 'quiz'
                ? 'bg-[var(--sanad-accent)] text-white dark:text-[#071A14]'
                : 'text-[var(--sanad-ink-muted)]'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5" />
            اختبار الاختلاف
          </button>
        </div>
      </div>

      {/* Filter toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] text-xs">
        <div className="flex items-center gap-2">
          <span className="text-[var(--sanad-ink-muted)]">تصفية حسب السورة:</span>
          <select
            value={surahFilter}
            onChange={(e) => {
              setSurahFilter(Number(e.target.value));
              setSelectedPairId(null);
            }}
            className="px-2.5 py-1.5 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)]"
          >
            <option value={0}>جميع السور (أعلى تطابقاً)</option>
            {quran.surahs.map((s) => (
              <option key={s.n} value={s.n}>
                {s.n}. {s.name}
              </option>
            ))}
          </select>
        </div>
        <span className="font-mono-data text-[var(--sanad-ink-muted)]">
          عُثر على {pairs.length} زوج متشابه من نص حفص المحلي
        </span>
      </div>

      {!activePair ? (
        <div className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-8 text-center">
          <p className="font-display text-2xl font-bold">
            لا توجد أزواج متشابهة مطابقة لهذه السورة بالتصفية الحالية
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Active Side-by-Side Comparison */}
          <div className="lg:col-span-2 space-y-4">
            {mode === 'quiz' && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-md bg-[var(--sanad-brass-soft)] border border-[var(--sanad-brass)]/30 text-xs">
                <span>
                  انقر على الكلمة المختلفة في إحدى الآيتين لتحديد موضع الاختلاف.
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setQuizRevealed((prev) => ({
                      ...prev,
                      [activePair.id]: !prev[activePair.id],
                    }))
                  }
                  className="inline-flex items-center gap-1 underline font-medium cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  {quizRevealed[activePair.id] ? 'إخفاء التمييز' : 'إظهار الاختلاف'}
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Ayah A */}
              <div className="rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-5 space-y-3">
                <div className="flex items-center justify-between text-xs border-b border-[var(--sanad-border)] pb-2">
                  <span className="font-bold text-[var(--sanad-ink)]">
                    {activePair.surahNameA} · آية {activePair.ayahA}
                  </span>
                  <span className="font-mono-data text-[var(--sanad-ink-muted)]">
                    {activePair.diffIndicesA.length} اختلاف
                  </span>
                </div>
                {renderWords(
                  activePair.textA,
                  activePair.diffIndicesA,
                  activePair,
                  'A',
                  !quizRevealed[activePair.id]
                )}
                {mode === 'quiz' && quizAnswer[`${activePair.id}:A`] && (
                  <p
                    className={`inline-flex items-center gap-1 text-xs font-medium ${
                      quizAnswer[`${activePair.id}:A`] === 'correct'
                        ? 'text-[var(--sanad-accent)]'
                        : 'text-[var(--sanad-danger)]'
                    }`}
                  >
                    {quizAnswer[`${activePair.id}:A`] === 'correct' ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        أحسنت! هذا هو موضع الاختلاف.
                      </>
                    ) : (
                      <>
                        <XCircle className="w-3.5 h-3.5" />
                        هذه الكلمة مشتركة — جرّب كلمة أخرى.
                      </>
                    )}
                  </p>
                )}
                {themeA && (
                  <p className="text-[11px] text-[var(--sanad-ink-muted)] border-t border-[var(--sanad-border)] pt-2">
                    الوحدة الموضوعية: <strong className="text-[var(--sanad-ink)]">{themeA.titleAr}</strong>
                  </p>
                )}
              </div>

              {/* Ayah B */}
              <div className="rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-5 space-y-3">
                <div className="flex items-center justify-between text-xs border-b border-[var(--sanad-border)] pb-2">
                  <span className="font-bold text-[var(--sanad-ink)]">
                    {activePair.surahNameB} · آية {activePair.ayahB}
                  </span>
                  <span className="font-mono-data text-[var(--sanad-ink-muted)]">
                    {activePair.diffIndicesB.length} اختلاف
                  </span>
                </div>
                {renderWords(
                  activePair.textB,
                  activePair.diffIndicesB,
                  activePair,
                  'B',
                  !quizRevealed[activePair.id]
                )}
                {mode === 'quiz' && quizAnswer[`${activePair.id}:B`] && (
                  <p
                    className={`inline-flex items-center gap-1 text-xs font-medium ${
                      quizAnswer[`${activePair.id}:B`] === 'correct'
                        ? 'text-[var(--sanad-accent)]'
                        : 'text-[var(--sanad-danger)]'
                    }`}
                  >
                    {quizAnswer[`${activePair.id}:B`] === 'correct' ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        أحسنت! هذا هو موضع الاختلاف.
                      </>
                    ) : (
                      <>
                        <XCircle className="w-3.5 h-3.5" />
                        هذه الكلمة مشتركة — جرّب كلمة أخرى.
                      </>
                    )}
                  </p>
                )}
                {themeB && (
                  <p className="text-[11px] text-[var(--sanad-ink-muted)] border-t border-[var(--sanad-border)] pt-2">
                    الوحدة الموضوعية: <strong className="text-[var(--sanad-ink)]">{themeB.titleAr}</strong>
                  </p>
                )}
              </div>
            </div>

            <div className="text-xs text-[var(--sanad-ink-muted)] px-1">
              نسبة التشابه المعجمي: <span className="font-mono-data font-semibold text-[var(--sanad-ink)]">{activePair.similarityPct}%</span> · المطلع المشترك: «{activePair.sharedWords.join(' ')}» · مُستخرَج آلياً من نص حفص المحلي دون أي نص مضاف يدوياً.
            </div>
          </div>

          {/* Pairs List */}
          <aside className="rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-4 space-y-2 max-h-[520px] overflow-y-auto">
            <h2 className="text-xs font-semibold text-[var(--sanad-ink-muted)] border-b border-[var(--sanad-border)] pb-2">
              الأزواج المتشابهة ({pairs.length})
            </h2>
            {pairs.map((p) => {
              const selected = p.id === activePair.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPairId(p.id)}
                  className={`w-full text-right rounded-lg border p-2.5 text-xs transition-colors cursor-pointer ${
                    selected
                      ? 'border-[var(--sanad-accent)] bg-[var(--sanad-accent-soft)]'
                      : 'border-[var(--sanad-border)] hover:border-[var(--sanad-accent)]/50'
                  }`}
                >
                  <div className="flex justify-between items-center font-medium text-[var(--sanad-ink)]">
                    <span className="truncate">
                      {p.surahNameA} ({p.ayahA}) ↔ {p.surahNameB} ({p.ayahB})
                    </span>
                    <span className="font-mono-data text-[10px] text-[var(--sanad-accent)] shrink-0 mr-2">
                      {p.similarityPct}%
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--sanad-ink-muted)] truncate mt-0.5">
                    {p.sharedWords.join(' ')}...
                  </p>
                </button>
              );
            })}
          </aside>
        </div>
      )}
    </div>
  );
}
