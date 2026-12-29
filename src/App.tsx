import { useEffect, useRef, useState } from 'react';
import { type SanadAppState } from './domain/types';
import { createCleanPersonalAppState, createInitialAppState } from './domain/syntheticData';
import { purgeExpiredPendingErrors, recoverOpenSessions } from './domain/storage';
import { loadStateFromIdb, saveStateToIdb } from './domain/indexedDb';
import { loadQuranBundle, loadTafsirMap, type QuranBundle } from './domain/quranData';
import { HomeView } from './components/HomeView';
import { DailyWirdView } from './components/DailyWirdView';
import { MushafVisualView } from './components/MushafVisualView';
import { MutashabihatLabView } from './components/MutashabihatLabView';
import { MasteryHeatmapView } from './components/MasteryHeatmapView';
import { EngineeringLabView, type LabTab } from './components/EngineeringLabView';
import { OfflineIndicator } from './components/PWAControls';

type ViewId = 'home' | 'wird' | 'mushaf' | 'mutashabihat' | 'heatmap' | 'lab';

export default function App() {
  const [state, setState] = useState<SanadAppState | null>(null);
  const [quran, setQuran] = useState<QuranBundle | null>(null);
  const [tafsir, setTafsir] = useState<Record<string, string> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);

  const [view, setView] = useState<ViewId>('home');
  const [labTab, setLabTab] = useState<LabTab>('settings');
  const [openPendingOnWird, setOpenPendingOnWird] = useState(false);

  const hydratedRef = useRef(false);

  // Initial offline-first boot: load Quran + Tafsir + IndexedDB state
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [qBundle, tMap, saved] = await Promise.all([
          loadQuranBundle(),
          loadTafsirMap(),
          loadStateFromIdb(),
        ]);
        if (!active) return;
        const base = saved ?? createCleanPersonalAppState();
        base.settings = {
          ...base.settings,
          activeRiwaya: 'hafs',
          reciterId: base.settings.reciterId ?? 'alafasy',
          selectedSurahs: base.settings.selectedSurahs ?? [1, 112, 113, 114],
          tafsirFontSize: base.settings.tafsirFontSize ?? 'md',
          goalTitle: base.settings.goalTitle ?? 'إتقان جزء عمّ',
          goalTargetAyahs: base.settings.goalTargetAyahs ?? 564,
        };
        const purged = purgeExpiredPendingErrors(base);
        hydratedRef.current = true;
        setQuran(qBundle);
        setTafsir(tMap);
        setState(purged.nextState);
      } catch (err) {
        if (!active) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : 'تعذر تحميل البيانات المحلية المطلوبة للتشغيل.'
        );
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Sync Tailwind v4 .dark class on <html>
  useEffect(() => {
    if (!state) return;
    const root = document.documentElement;
    if (state.settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [state?.settings.theme]);

  // Transactional IndexedDB persistence — surface errors loudly (no silent swallowing)
  useEffect(() => {
    if (!state || !hydratedRef.current) return;
    let cancelled = false;
    saveStateToIdb(state)
      .then(() => {
        if (!cancelled) setStorageError(null);
      })
      .catch((err) => {
        if (!cancelled) {
          setStorageError(
            `تحذير: تعذر حفظ التقدم محلياً في قاعدة بيانات الجهاز (${
              err instanceof Error ? err.message : 'خطأ مساحة التخزين'
            }). يُنصح بأخذ نسخة احتياطية .sanadbackup الآن.`
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [state]);

  const handleUpdateState = (updater: (prev: SanadAppState) => SanadAppState) => {
    setState((prev) => (prev ? updater(prev) : prev));
  };

  const handleRecoverSessions = () => {
    setState((prev) => (prev ? recoverOpenSessions(prev).nextState : prev));
  };

  const navLinks: Array<{ id: ViewId; label: string }> = [
    { id: 'home', label: 'الرئيسية' },
    { id: 'wird', label: 'الورد اليومي' },
    { id: 'mushaf', label: 'المصحف' },
    { id: 'mutashabihat', label: 'المتشابهات' },
    { id: 'heatmap', label: 'الإتقان' },
    { id: 'lab', label: 'الإعدادات' },
  ];

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--sanad-bg)] text-[var(--sanad-ink)] p-6">
        <div className="max-w-md w-full rounded-lg border border-[var(--sanad-danger)]/40 bg-[var(--sanad-surface)] p-6 space-y-3 text-center">
          <h1 className="font-display text-2xl font-bold">تعذر تشغيل سَنَد</h1>
          <p className="text-sm text-[var(--sanad-ink-muted)] leading-relaxed">{loadError}</p>
          <button
            onClick={() => window.location.reload()}
            className="px-4 py-2 text-xs font-semibold rounded-md bg-[var(--sanad-accent)] text-white dark:text-[#071A14] cursor-pointer"
          >
            إعادة المحاولة
          </button>
        </div>
      </div>
    );
  }

  if (!state || !quran || !tafsir) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--sanad-bg)] text-[var(--sanad-ink)] p-6">
        <div className="text-center space-y-2">
          <div className="font-display text-3xl font-bold text-[var(--sanad-accent)]">سَنَد</div>
          <p className="text-sm text-[var(--sanad-ink-muted)]">
            جارٍ تحميل المصحف (حفص · ١١٤ سورة) والتفسير الميسّر محلياً...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--sanad-bg)] text-[var(--sanad-ink)] transition-colors duration-200">
      {/* Strict 3-Zone Top Bar Contract matching SANAD v1.8 screens */}
      <header className="sticky top-0 z-30 bg-[var(--sanad-bg)]/95 backdrop-blur-sm border-b border-[var(--sanad-border)]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <button
            onClick={() => setView('home')}
            className="font-display text-2xl font-bold text-[var(--sanad-ink)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            سَنَد
          </button>

          <nav className="hidden md:flex items-center gap-5 text-sm font-medium text-[var(--sanad-ink-muted)]">
            {navLinks.map((link) => (
              <button
                key={link.id}
                onClick={() => {
                  setOpenPendingOnWird(false);
                  if (link.id === 'lab') setLabTab('settings');
                  setView(link.id);
                }}
                className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                  view === link.id
                    ? 'text-[var(--sanad-ink)] border-[var(--sanad-accent)]'
                    : 'border-transparent hover:text-[var(--sanad-ink)]'
                }`}
              >
                {link.label}
              </button>
            ))}
          </nav>

          <button
            onClick={() => {
              setOpenPendingOnWird(false);
              setView('wird');
            }}
            className="px-4 py-2 text-xs font-semibold rounded-md bg-[var(--sanad-accent)] text-white dark:text-[#071A14] hover:bg-[var(--sanad-accent-hover)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            ابدأ الجلسة
          </button>
        </div>

        {/* Compact mobile navigation row */}
        <nav className="flex md:hidden items-center justify-around px-2 py-2 border-t border-[var(--sanad-border)] text-xs font-medium text-[var(--sanad-ink-muted)] overflow-x-auto gap-1">
          {navLinks.map((link) => (
            <button
              key={link.id}
              onClick={() => {
                setOpenPendingOnWird(false);
                if (link.id === 'lab') setLabTab('settings');
                setView(link.id);
              }}
              className={`px-2 py-1 whitespace-nowrap shrink-0 cursor-pointer ${
                view === link.id ? 'text-[var(--sanad-accent)] font-semibold' : ''
              }`}
            >
              {link.label}
            </button>
          ))}
        </nav>
      </header>

      {storageError && (
        <div className="bg-[var(--sanad-danger-soft)] border-b border-[var(--sanad-danger)]/30 px-4 py-2.5 text-xs text-[var(--sanad-danger)] text-center font-medium">
          {storageError}
        </div>
      )}

      <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-8 sm:py-10">
        {view === 'home' && (
          <HomeView
            state={state}
            quran={quran}
            tafsir={tafsir}
            onStartSession={() => {
              setOpenPendingOnWird(false);
              setView('wird');
            }}
            onOpenLab={(t = 'settings') => {
              setLabTab(t);
              setView('lab');
            }}
            onOpenHeatmap={() => setView('heatmap')}
            onOpenMushaf={() => setView('mushaf')}
            onOpenMutashabihat={() => setView('mutashabihat')}
            onOpenPendingReview={() => {
              setOpenPendingOnWird(true);
              setView('wird');
            }}
            onRecoverSessions={handleRecoverSessions}
          />
        )}

        {view === 'wird' && (
          <DailyWirdView
            state={state}
            quran={quran}
            tafsir={tafsir}
            initialShowPending={openPendingOnWird}
            onUpdateState={handleUpdateState}
          />
        )}

        {view === 'mushaf' && (
          <MushafVisualView
            state={state}
            quran={quran}
            tafsir={tafsir}
            onUpdateState={handleUpdateState}
          />
        )}

        {view === 'mutashabihat' && <MutashabihatLabView quran={quran} />}

        {view === 'heatmap' && (
          <MasteryHeatmapView
            state={state}
            quran={quran}
            tafsir={tafsir}
            onStartReview={() => {
              setOpenPendingOnWird(false);
              setView('wird');
            }}
          />
        )}

        {view === 'lab' && (
          <EngineeringLabView
            key={labTab}
            state={state}
            quran={quran}
            initialTab={labTab}
            onUpdateState={handleUpdateState}
            onReplaceAllState={(next) => setState(next)}
            onResetState={() => setState(createCleanPersonalAppState())}
            onLoadDemoState={() => setState(createInitialAppState())}
          />
        )}
      </main>

      <footer className="border-t border-[var(--sanad-border)] py-6 mt-12">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[var(--sanad-ink-muted)]">
          <p>سَنَد · نسخة الاستخدام الشخصي · حفظ محلي دون خوادم أو حسابات عبر IndexedDB</p>
          <p>حفص عن عاصم ({quran.surahs.length} سورة · {quran.byKey.size} آية) · التفسير الميسّر مدمج محلياً</p>
        </div>
      </footer>

      <OfflineIndicator />
    </div>
  );
}
