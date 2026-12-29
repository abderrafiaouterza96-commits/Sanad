import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Network,
  ScanLine,
} from 'lucide-react';
import { ayahKeyToString, MASTERY_LABELS_AR, MasteryLevel, type SanadAppState } from '../domain/types';
import { type QuranBundle } from '../domain/quranData';
import { AudioRecitationBar } from './AudioRecitationBar';
import { MindMapCard } from './MindMapCard';

type MaskLevel = 0 | 30 | 60 | 100;
type MushafTheme = 'parchment' | 'stone' | 'night';

interface MushafVisualViewProps {
  state: SanadAppState;
  quran: QuranBundle;
  tafsir: Record<string, string>;
  onUpdateState: (updater: (prev: SanadAppState) => SanadAppState) => void;
}

const MASTERY_DOT_COLORS: Record<MasteryLevel, string> = {
  [MasteryLevel.NEW]: 'bg-[#8C9B95]',
  [MasteryLevel.LEARNING]: 'bg-[#6B8E7E]',
  [MasteryLevel.WEAK]: 'bg-[var(--sanad-danger)]',
  [MasteryLevel.INTERMEDIATE]: 'bg-[var(--sanad-brass)]',
  [MasteryLevel.GOOD]: 'bg-[#2C7A62]',
  [MasteryLevel.MASTERED]: 'bg-[var(--sanad-accent)]',
};

export function MushafVisualView({
  state,
  quran,
  tafsir,
  onUpdateState,
}: MushafVisualViewProps) {
  const [page, setPage] = useState(1);
  const [mode, setMode] = useState<'read' | 'test'>('read');
  const [maskLevel, setMaskLevel] = useState<MaskLevel>(0);
  const [lineLens, setLineLens] = useState(false);
  const [theme, setTheme] = useState<MushafTheme>(
    state.settings.theme === 'dark' ? 'night' : 'parchment'
  );
  const [selectedAyahKey, setSelectedAyahKey] = useState<string>('1:1');
  const [peekedTokens, setPeekedTokens] = useState<Record<string, boolean>>({});
  const [peekCount, setPeekCount] = useState(0);
  const [showMindMap, setShowMindMap] = useState(false);
  const [pageZoom, setPageZoom] = useState<number>(100);

  const pageEntries = useMemo(() => quran.byPage.get(page) ?? [], [quran, page]);

  // Keep selected ayah within the active page when turning pages
  useEffect(() => {
    if (pageEntries.length === 0) return;
    const stillOnPage = pageEntries.some(
      (e) => `${e.surah.n}:${e.ayah.n}` === selectedAyahKey
    );
    if (!stillOnPage) {
      setSelectedAyahKey(`${pageEntries[0].surah.n}:${pageEntries[0].ayah.n}`);
    }
    setPeekedTokens({});
    setPeekCount(0);
  }, [page, pageEntries]);

  const currentJuz = pageEntries[0]?.ayah.j ?? 1;
  const currentSurah = pageEntries[0]?.surah ?? quran.surahs[0];

  // Determine contiguous ayah range for the active Surah on this page (for audio player)
  const audioRange = useMemo(() => {
    const selectedEntry =
      pageEntries.find((e) => `${e.surah.n}:${e.ayah.n}` === selectedAyahKey) ??
      pageEntries[0];
    if (!selectedEntry) return { surah: 1, start: 1, end: 7, active: 1 };
    const sameSurah = pageEntries.filter((e) => e.surah.n === selectedEntry.surah.n);
    return {
      surah: selectedEntry.surah.n,
      start: sameSurah[0].ayah.n,
      end: sameSurah[sameSurah.length - 1].ayah.n,
      active: selectedEntry.ayah.n,
    };
  }, [pageEntries, selectedAyahKey]);

  const selectedTafsirEntry = useMemo(() => {
    const found = pageEntries.find(
      (e) => `${e.surah.n}:${e.ayah.n}` === selectedAyahKey
    );
    const entry = found ?? pageEntries[0];
    if (!entry) return null;
    const textKey = `${entry.surah.n}:${entry.ayah.n}`;
    return {
      entry,
      text: tafsir[textKey] ?? 'لا يتوفر نص تفسير لهذه الآية في الملف المحلي.',
    };
  }, [pageEntries, selectedAyahKey, tafsir]);

  const jumpToSurah = (surahNum: number) => {
    const s = quran.surahs[surahNum - 1];
    if (!s || s.ayahs.length === 0) return;
    setPage(s.ayahs[0].p);
    setSelectedAyahKey(`${s.n}:${s.ayahs[0].n}`);
  };

  const jumpToJuz = (juzNum: number) => {
    const list = quran.byJuz.get(juzNum);
    if (!list || list.length === 0) return;
    setPage(list[0].ayah.p);
    setSelectedAyahKey(`${list[0].surah.n}:${list[0].ayah.n}`);
  };

  const shouldMaskWord = (ayahKey: string, wordIdx: number, totalWords: number) => {
    if (mode !== 'test' || maskLevel === 0) return false;
    if (peekedTokens[`${ayahKey}:${wordIdx}`]) return false;
    if (maskLevel === 100) return true;
    // Stable deterministic pseudo-mask so word positions never shift
    const hash = (wordIdx * 7 + ayahKey.charCodeAt(0) * 3 + ayahKey.length * 11) % 10;
    if (maskLevel === 30) return hash >= 7 && totalWords > 1;
    if (maskLevel === 60) return hash >= 4;
    return false;
  };

  const handlePeekWord = (ayahKey: string, wordIdx: number) => {
    const tokenKey = `${ayahKey}:${wordIdx}`;
    if (peekedTokens[tokenKey]) return;
    setPeekedTokens((prev) => ({ ...prev, [tokenKey]: true }));
    setPeekCount((c) => c + 1);
  };

  const handleModeSwitch = (next: 'read' | 'test') => {
    setMode(next);
    if (next === 'read') {
      setMaskLevel(0);
      setPeekedTokens({});
      setPeekCount(0);
    } else if (maskLevel === 0) {
      setMaskLevel(30);
    }
  };

  const themeClasses: Record<MushafTheme, string> = {
    parchment: 'bg-[#FAF7F0] text-[#1A2420] border-[#DFD8C8]',
    stone: 'bg-[#F0EFEA] text-[#1E2421] border-[#D6D4CC]',
    night: 'bg-[#0F1916] text-[#ECF2EF] border-[#24352F]',
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[var(--sanad-border)] pb-5">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[var(--sanad-ink)]">
            المصحف البصري
          </h1>
          <p className="text-sm text-[var(--sanad-ink-muted)] mt-1">
            حفص عن عاصم · ٦٠٤ صفحات · ١١٤ سورة · التفسير الميسّر مفصولاً عن النص
          </p>
        </div>

        {/* Mode toggle: Free reading vs Masked self-test */}
        <div className="inline-flex rounded-md border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-0.5 text-xs font-medium shrink-0 self-start">
          <button
            type="button"
            onClick={() => handleModeSwitch('read')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded cursor-pointer ${
              mode === 'read'
                ? 'bg-[var(--sanad-accent)] text-white dark:text-[#071A14]'
                : 'text-[var(--sanad-ink-muted)]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            وضع القراءة
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('test')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded cursor-pointer ${
              mode === 'test'
                ? 'bg-[var(--sanad-accent)] text-white dark:text-[#071A14]'
                : 'text-[var(--sanad-ink-muted)]'
            }`}
          >
            <EyeOff className="w-3.5 h-3.5" />
            اختبار الإخفاء
          </button>
        </div>
      </div>

      {/* Navigation & controls toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={currentSurah.n}
            onChange={(e) => jumpToSurah(Number(e.target.value))}
            aria-label="اختيار السورة"
            className="px-2.5 py-1.5 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] text-[var(--sanad-ink)]"
          >
            {quran.surahs.map((s) => (
              <option key={s.n} value={s.n}>
                {s.n}. {s.name}
              </option>
            ))}
          </select>

          <select
            value={currentJuz}
            onChange={(e) => jumpToJuz(Number(e.target.value))}
            aria-label="اختيار الجزء"
            className="px-2.5 py-1.5 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] text-[var(--sanad-ink)] font-mono-data"
          >
            {Array.from({ length: 30 }, (_, i) => i + 1).map((j) => (
              <option key={j} value={j}>
                الجزء {j}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center gap-1 border border-[var(--sanad-border)] rounded bg-[var(--sanad-bg)] px-1.5 py-1">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="p-0.5 disabled:opacity-30 cursor-pointer"
              aria-label="الصفحة السابقة"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <input
              type="number"
              min={1}
              max={604}
              value={page}
              onChange={(e) => {
                const v = Math.max(1, Math.min(604, Number(e.target.value) || 1));
                setPage(v);
              }}
              aria-label="رقم الصفحة"
              className="w-12 text-center bg-transparent font-mono-data outline-none"
            />
            <span className="text-[var(--sanad-ink-muted)] font-mono-data">/ 604</span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(604, p + 1))}
              disabled={page >= 604}
              className="p-0.5 disabled:opacity-30 cursor-pointer"
              aria-label="الصفحة التالية"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === 'test' && (
            <div className="inline-flex items-center gap-1">
              {([30, 60, 100] as MaskLevel[]).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => {
                    setMaskLevel(lvl);
                    setPeekedTokens({});
                  }}
                  className={`px-2.5 py-1 rounded border font-mono-data cursor-pointer ${
                    maskLevel === lvl
                      ? 'border-[var(--sanad-accent)] bg-[var(--sanad-accent-soft)] text-[var(--sanad-accent)] font-semibold'
                      : 'border-[var(--sanad-border)] text-[var(--sanad-ink-muted)]'
                  }`}
                >
                  {lvl}%
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => setLineLens((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded border cursor-pointer ${
              lineLens
                ? 'border-[var(--sanad-accent)] bg-[var(--sanad-accent-soft)] text-[var(--sanad-accent)]'
                : 'border-[var(--sanad-border)] text-[var(--sanad-ink-muted)]'
            }`}
          >
            <ScanLine className="w-3.5 h-3.5" />
            عدسة التركيز
          </button>

          <button
            type="button"
            onClick={() => setShowMindMap((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded border cursor-pointer ${
              showMindMap
                ? 'border-[var(--sanad-accent)] bg-[var(--sanad-accent-soft)] text-[var(--sanad-accent)]'
                : 'border-[var(--sanad-border)] text-[var(--sanad-ink-muted)]'
            }`}
          >
            <Network className="w-3.5 h-3.5" />
            الخريطة الذهنية
          </button>

          <select
            value={pageZoom}
            onChange={(e) => setPageZoom(Number(e.target.value))}
            aria-label="تكبير الصفحة متناسباً"
            className="px-2 py-1.5 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] text-[var(--sanad-ink)] font-mono-data"
          >
            <option value={85}>85%</option>
            <option value={100}>100%</option>
            <option value={115}>115%</option>
            <option value={130}>130%</option>
          </select>

          <select
            value={theme}
            onChange={(e) => setTheme(e.target.value as MushafTheme)}
            aria-label="خلفية الصفحة"
            className="px-2 py-1.5 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] text-[var(--sanad-ink)]"
          >
            <option value="parchment">رق هادئ</option>
            <option value="stone">حجر فاتح</option>
            <option value="night">ليلي</option>
          </select>
        </div>
      </div>

      {mode === 'test' && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-md bg-[var(--sanad-brass-soft)] border border-[var(--sanad-brass)]/30 text-xs">
          <span className="text-[var(--sanad-ink)]">
            وضع الاختبار نشط — الكلمات المخفية تحافظ على نفس العرض الثابت. النقر على كلمة مخفية يُعد «كشفاً/تلميحاً».
          </span>
          <span className="font-mono-data text-[var(--sanad-brass)] font-semibold">
            عدد الكشوفات في هذه الصفحة: {peekCount}
          </span>
        </div>
      )}

      {/* Audio recitation player scoped to current page's selected Surah */}
      <AudioRecitationBar
        surah={audioRange.surah}
        ayahStart={audioRange.start}
        ayahEnd={audioRange.end}
        activeAyah={audioRange.active}
        reciterId={state.settings.reciterId ?? 'alafasy'}
        onReciterChange={(recId) =>
          onUpdateState((prev) => ({
            ...prev,
            settings: { ...prev.settings, reciterId: recId },
          }))
        }
        onActiveAyahChange={(ayahNum) => setSelectedAyahKey(`${audioRange.surah}:${ayahNum}`)}
      />

      {showMindMap && (
        <MindMapCard
          surah={quran.surahs[audioRange.surah - 1] ?? currentSurah}
          activeAyah={audioRange.active}
        />
      )}

      {/* Main split: Mushaf Page (2/3) + Separated Tafsir Panel (1/3) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 overflow-x-auto pb-2">
        <article
          className={`min-w-[600px] rounded-xl border p-8 transition-colors origin-top-right ${themeClasses[theme]}`}
          style={{
            transform: pageZoom !== 100 ? `scale(${pageZoom / 100})` : undefined,
            marginBottom: pageZoom > 100 ? `${Math.round((pageZoom - 100) * 5)}px` : undefined,
          }}
        >
          <div className="flex items-center justify-between text-xs opacity-70 border-b border-current/15 pb-3 mb-6">
            <span>الجزء {currentJuz} · {currentSurah.name}</span>
            <span className="font-mono-data">صفحة {page} / 604</span>
          </div>

          <div className="space-y-4">
            {pageEntries.map((entry, idx) => {
              const keyStr = `${entry.surah.n}:${entry.ayah.n}`;
              const isSelected = selectedAyahKey === keyStr;
              const isNewSurah = idx === 0 || pageEntries[idx - 1].surah.n !== entry.surah.n;
              const mastery = state.progress[ayahKeyToString({
                riwayaId: 'hafs',
                surahNumber: entry.surah.n,
                ayahNumber: entry.ayah.n,
              })];
              const imported = state.importedAyahTexts[keyStr];
              const words = imported
                ? imported.replace(/^\uFEFF/, '').trim().split(/\s+/).filter(Boolean)
                : entry.words;

              return (
                <div key={keyStr}>
                  {isNewSurah && entry.ayah.n === 1 && (
                    <div className="text-center my-4 py-2.5 border-y border-current/20">
                      <h2 className="font-display text-2xl font-bold">{entry.surah.name}</h2>
                      <p className="text-xs opacity-65 mt-0.5">
                        {entry.surah.type === 'Meccan' ? 'مكية' : 'مدنية'} · {entry.surah.ayahs.length} آية
                      </p>
                    </div>
                  )}

                  <div
                    onClick={() => setSelectedAyahKey(keyStr)}
                    className={`rounded-lg px-3 py-2.5 transition-opacity cursor-pointer ${
                      isSelected ? 'bg-[var(--sanad-accent)]/10' : 'hover:bg-current/5'
                    } ${lineLens && !isSelected ? 'opacity-25' : 'opacity-100'}`}
                  >
                    <p
                      className="font-display text-[25px] leading-[2.3] text-justify"
                      dir="rtl"
                    >
                      {words.map((word, wIdx) => {
                        const masked = shouldMaskWord(keyStr, wIdx, words.length);
                        return (
                          <span key={wIdx} className="inline-block ml-1.5 align-baseline">
                            {masked ? (
                              <button
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  handlePeekWord(keyStr, wIdx);
                                }}
                                title="انقر لكشف الكلمة (يُسجّل كشفاً)"
                                className="inline-block rounded bg-current/15 text-transparent select-none px-0.5 hover:bg-current/25 transition-colors cursor-pointer"
                              >
                                {word}
                              </button>
                            ) : (
                              <span>{word}</span>
                            )}
                          </span>
                        );
                      })}
                      <span className="inline-flex items-center gap-1 mx-1 text-base font-mono-data opacity-75">
                        ﴿{entry.ayah.n}﴾
                        {mastery && (
                          <span
                            title={`حالة الإتقان: ${MASTERY_LABELS_AR[mastery.level]}`}
                            className={`inline-block w-2 h-2 rounded-full ${MASTERY_DOT_COLORS[mastery.level]}`}
                          />
                        )}
                      </span>
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </article>
        </div>

        {/* Separated Tafsir Al-Muyassar Panel (Section 3.2) */}
        <aside className="rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-5 space-y-4 lg:sticky lg:top-20">
          <div className="flex items-center gap-2 text-[var(--sanad-accent)] border-b border-[var(--sanad-border)] pb-3">
            <BookOpen className="w-4 h-4" />
            <h3 className="font-semibold text-sm">التفسير الميسّر (مفصول عن النص)</h3>
          </div>

          {selectedTafsirEntry ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-[var(--sanad-ink-muted)]">
                <span className="font-medium text-[var(--sanad-ink)]">
                  {selectedTafsirEntry.entry.surah.name} · آية {selectedTafsirEntry.entry.ayah.n}
                </span>
                <span className="font-mono-data">
                  {selectedTafsirEntry.entry.words.length} كلمة
                </span>
              </div>
              <p
                className={`leading-8 text-[var(--sanad-ink)] ${
                  state.settings.tafsirFontSize === 'lg'
                    ? 'text-lg leading-9'
                    : state.settings.tafsirFontSize === 'sm'
                    ? 'text-xs leading-7'
                    : 'text-sm leading-8'
                }`}
              >
                {selectedTafsirEntry.text}
              </p>
              <p className="text-[11px] text-[var(--sanad-ink-muted)] border-t border-[var(--sanad-border)] pt-3">
                انقر على أي آية في الصفحة لعرض تفسيرها الميسّر وتشغيل تلاوتها.
              </p>
            </div>
          ) : (
            <p className="text-sm text-[var(--sanad-ink-muted)]">اختر آية لعرض تفسيرها.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
