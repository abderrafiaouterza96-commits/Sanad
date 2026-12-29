import { useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Download,
  Lock,
  Moon,
  Play,
  ShieldAlert,
  Sun,
  Upload,
} from 'lucide-react';
import {
  RIWAYAT_REGISTRY,
  type SanadAppState,
  SessionStatus,
  type UserSettings,
} from '../domain/types';
import { runAllSanadTests, type TestResult } from '../domain/testSuite';
import {
  exportEncryptedBackup,
  importEncryptedBackup,
  sha256Hex,
} from '../domain/backupCrypto';
import {
  applyBackupSchemaMigration,
  purgeAllPendingErrorsManually,
  purgeExpiredPendingErrors,
  recoverOpenSessions,
} from '../domain/storage';
import { LICENSING_REGISTER, ROADMAP_TASKS } from '../domain/syntheticData';
import {
  RECITERS,
  validateHafsImport,
  type QuranBundle,
} from '../domain/quranData';
import { LEARNING_PATH_META } from '../domain/learningPath';
import { simulateOneYear, type YearSimParams } from '../domain/adaptation';
import { PWAInstallButton } from './PWAControls';

export type LabTab = 'tests' | 'sim' | 'backup' | 'settings' | 'governance';

interface EngineeringLabViewProps {
  state: SanadAppState;
  quran: QuranBundle;
  initialTab?: LabTab;
  onUpdateState: (updater: (prev: SanadAppState) => SanadAppState) => void;
  onReplaceAllState: (next: SanadAppState) => void;
  onResetState: () => void;
  onLoadDemoState: () => void;
}

export function EngineeringLabView({
  state,
  quran,
  initialTab = 'tests',
  onUpdateState,
  onReplaceAllState,
  onResetState,
  onLoadDemoState,
}: EngineeringLabViewProps) {
  const [tab, setTab] = useState<LabTab>(initialTab);

  // Test suite state
  const [testResults, setTestResults] = useState<TestResult[] | null>(null);
  const [testsRunning, setTestsRunning] = useState(false);
  const [testDurationMs, setTestDurationMs] = useState<number>(0);
  const [testFilter, setTestFilter] = useState<'ALL' | 'FAILED' | string>('ALL');

  // 1-year simulator state (T32)
  const [simParams, setSimParams] = useState<YearSimParams>({
    juzCount: 10,
    dailyMinutes: 30,
    missedGapDay: 45,
    errorRatePercent: 12,
  });
  const simReport = useMemo(() => simulateOneYear(simParams), [simParams]);

  // Encrypted backup state (.sanadbackup)
  const [exportPass, setExportPass] = useState('');
  const [exportPassConfirm, setExportPassConfirm] = useState('');
  const [importPass, setImportPass] = useState('');
  const [backupMsg, setBackupMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [restorePreview, setRestorePreview] = useState<{
    state: SanadAppState;
    purgedCount: number;
    pendingCount: number;
    deletePendingOnRestore: boolean;
  } | null>(null);

  // Strict content importer state
  const [importStatus, setImportStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const handleRunTests = async () => {
    setTestsRunning(true);
    try {
      const t0 = performance.now();
      const results = await runAllSanadTests();
      setTestDurationMs(performance.now() - t0);
      setTestResults(results);
    } finally {
      setTestsRunning(false);
    }
  };

  const handleExportBackup = async () => {
    setBackupMsg(null);
    if (exportPass.length < 8) {
      setBackupMsg({ kind: 'err', text: 'كلمة المرور يجب أن لا تقل عن ٨ أحرف.' });
      return;
    }
    if (exportPass !== exportPassConfirm) {
      setBackupMsg({ kind: 'err', text: 'كلمتا المرور غير متطابقتين — أعد إدخالهما بدقة (القسم 13.2).' });
      return;
    }
    try {
      // Automatically close any open incomplete session before export (Section 13.1)
      const openCount = state.sessions.filter(
        (s) => s.status === SessionStatus.INCOMPLETE && s.appliedAtIso === null
      ).length;
      const cleanState = openCount > 0 ? recoverOpenSessions(state).nextState : state;
      if (openCount > 0) {
        onReplaceAllState(cleanState);
      }

      const { blobBytes } = await exportEncryptedBackup(cleanState, exportPass);
      const ab = blobBytes.buffer.slice(
        blobBytes.byteOffset,
        blobBytes.byteOffset + blobBytes.byteLength
      ) as ArrayBuffer;
      const blob = new Blob([ab], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sanad-backup-${new Date().toISOString().slice(0, 10)}.sanadbackup`;
      a.click();
      URL.revokeObjectURL(url);
      setBackupMsg({
        kind: 'ok',
        text: `تم تصدير النسخة المشفرة بنجاح${
          openCount > 0 ? ` (مع إغلاق ${openCount} جلسة مفتوحة تلقائياً)` : ''
        }.`,
      });
    } catch (err) {
      setBackupMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'تعذر تصدير النسخة الاحتياطية.',
      });
    }
  };

  const handleImportBackupFile = async (file: File | null) => {
    setBackupMsg(null);
    setRestorePreview(null);
    if (!file) return;
    if (!importPass) {
      setBackupMsg({ kind: 'err', text: 'أدخل كلمة مرور النسخة أولاً.' });
      return;
    }
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const res = await importEncryptedBackup(buf, importPass);
      const migrated = applyBackupSchemaMigration(res.data, res.header.schema_version);
      // Purge expired pending items immediately during restore preview (Section 13.2 / PEND-001)
      const purged = purgeExpiredPendingErrors(migrated);
      const pendingCount = purged.nextState.errors.filter((e) => e.decision === 'UNDECIDED').length;
      setRestorePreview({
        state: purged.nextState,
        purgedCount: purged.purgedCount,
        pendingCount,
        deletePendingOnRestore: false,
      });
    } catch (err) {
      setBackupMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'فشل فك تشفير النسخة أو الملف تالف.',
      });
    }
  };

  const handleConfirmRestore = () => {
    if (!restorePreview) return;
    const finalState = restorePreview.deletePendingOnRestore
      ? purgeAllPendingErrorsManually(restorePreview.state).nextState
      : restorePreview.state;
    onReplaceAllState(finalState);
    setRestorePreview(null);
    setBackupMsg({ kind: 'ok', text: 'تم استبدال البيانات ذرّياً واستعادة النسخة الاحتياطية بنجاح.' });
  };

  const handleImportContentFile = async (file: File | null) => {
    setImportStatus(null);
    if (!file) return;
    try {
      const text = await file.text();
      const sha = await sha256Hex(text);
      let rows: Array<{ surah: number; ayah: number; text: string }> = [];

      if (file.name.toLowerCase().endsWith('.json')) {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) {
          // Support flat [{surah, ayah, text}] OR bundled [{n, ayahs:[{n,t}]}]
          if (parsed[0]?.ayahs && Array.isArray(parsed[0].ayahs)) {
            for (const s of parsed) {
              for (const a of s.ayahs) {
                rows.push({ surah: Number(s.n), ayah: Number(a.n), text: String(a.t ?? '') });
              }
            }
          } else {
            rows = parsed;
          }
        }
      } else {
        // Pipe-delimited Tanzil format: surah|ayah|text
        for (const line of text.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) continue;
          const parts = trimmed.split('|');
          if (parts.length < 3) continue;
          rows.push({
            surah: Number(parts[0]),
            ayah: Number(parts[1]),
            text: parts.slice(2).join('|'),
          });
        }
      }

      const validation = validateHafsImport(rows);
      if (!validation.valid) {
        setImportStatus({ kind: 'err', text: validation.errorAr ?? 'رُفض الملف لمخالفته معيار حفص.' });
        return;
      }

      onUpdateState((prev) => ({
        ...prev,
        importedAyahTexts: validation.entries,
        importedMeta: {
          fileName: file.name,
          sha256: sha,
          surahCount: validation.surahCount,
          ayahCount: validation.ayahCount,
          importedAtIso: new Date().toISOString(),
          sourceLabel: 'ملف مستخدم محلي متحقق منه',
          verifiedHafsCounts: true,
        },
      }));
      setImportStatus({
        kind: 'ok',
        text: `قُبل الملف: ١١٤ سورة / ٦٬٢٣٦ آية بلا تكرار أو فجوات. SHA-256: ${sha.slice(0, 16)}…`,
      });
    } catch {
      setImportStatus({ kind: 'err', text: 'تعذر قراءة الملف. تأكد أنه بصيغة JSON أو TXT (سورة|آية|نص).' });
    }
  };

  const toggleSelectedSurah = (n: number) => {
    const current = state.settings.selectedSurahs ?? [1, 112, 113, 114];
    const next = current.includes(n)
      ? current.filter((x) => x !== n)
      : [...current, n].sort((a, b) => a - b);
    onUpdateState((prev) => ({
      ...prev,
      settings: { ...prev.settings, selectedSurahs: next.length > 0 ? next : [1] },
    }));
  };

  const filteredTests = useMemo(() => {
    if (!testResults) return [];
    if (testFilter === 'ALL') return testResults;
    if (testFilter === 'FAILED') return testResults.filter((r) => !r.passed);
    return testResults.filter((r) => r.group === testFilter);
  }, [testResults, testFilter]);

  const testPassedCount = useMemo(
    () => (testResults ? testResults.filter((r) => r.passed).length : 0),
    [testResults]
  );
  const testFailedCount = useMemo(
    () => (testResults ? testResults.length - testPassedCount : 0),
    [testResults, testPassedCount]
  );

  const maxPeak = Math.max(1, ...simReport.peakMonthLoadMinutes);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[var(--sanad-border)] pb-5">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[var(--sanad-ink)]">
            الإعدادات والنسخ الاحتياطي
          </h1>
          <p className="text-sm text-[var(--sanad-ink-muted)] mt-1">
            مسارات الحفظ والأهداف · حجم خط التفسير · النسخ المشفّر .sanadbackup · التحقق الهندسي
          </p>
        </div>
        <PWAInstallButton />
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[var(--sanad-border)] pb-3 text-xs font-medium">
        {[
          { id: 'settings' as LabTab, label: 'الإعدادات والأهداف' },
          { id: 'backup' as LabTab, label: 'النسخ المشفّر' },
          { id: 'sim' as LabTab, label: 'محاكاة العبء (سنة)' },
          { id: 'tests' as LabTab, label: 'فحص المحرك (١١٢)' },
          { id: 'governance' as LabTab, label: 'المصادر والتراخيص' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 rounded-md border cursor-pointer ${
              tab === t.id
                ? 'border-[var(--sanad-accent)] bg-[var(--sanad-accent-soft)] text-[var(--sanad-accent)] font-semibold'
                : 'border-[var(--sanad-border)] text-[var(--sanad-ink-muted)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB: 112 Tests */}
      {tab === 'tests' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleRunTests}
              disabled={testsRunning}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-[var(--sanad-accent)] text-white dark:text-[#071A14] disabled:opacity-60 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {testsRunning ? 'جارٍ التشغيل...' : 'تشغيل حالات الملحق ت (١١٢ حالة)'}
            </button>

            {testResults && (
              <div className="flex items-center gap-3 text-xs font-mono-data">
                <span className="text-[var(--sanad-accent)] font-bold">
                  نجح: {testPassedCount} / {testResults.length}
                </span>
                <span className={testFailedCount > 0 ? 'text-[var(--sanad-danger)] font-bold' : 'text-[var(--sanad-ink-muted)]'}>
                  فشل: {testFailedCount}
                </span>
                <span className="text-[var(--sanad-ink-muted)]">
                  {testDurationMs.toFixed(1)} ms
                </span>
              </div>
            )}
          </div>

          {testResults && (
            <>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {['ALL', 'FAILED', ...Array.from(new Set(testResults.map((r) => r.group)))].map(
                  (grp) => (
                    <button
                      key={grp}
                      type="button"
                      onClick={() => setTestFilter(grp)}
                      className={`px-2.5 py-1 rounded border cursor-pointer font-mono-data ${
                        testFilter === grp
                          ? 'border-[var(--sanad-accent)] bg-[var(--sanad-accent-soft)] text-[var(--sanad-accent)]'
                          : 'border-[var(--sanad-border)] text-[var(--sanad-ink-muted)]'
                      }`}
                    >
                      {grp === 'ALL' ? 'الكل' : grp === 'FAILED' ? 'الفاشلة' : grp}
                    </button>
                  )
                )}
              </div>

              <div className="overflow-x-auto rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] max-h-[460px]">
                <table className="w-full text-xs text-right">
                  <thead className="sticky top-0 bg-[var(--sanad-surface-muted)] border-b border-[var(--sanad-border)]">
                    <tr>
                      <th className="px-3 py-2">المعرّف</th>
                      <th className="px-3 py-2">المجموعة</th>
                      <th className="px-3 py-2">الحالة</th>
                      <th className="px-3 py-2">الوصف</th>
                      <th className="px-3 py-2">الفعلي</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTests.map((r) => (
                      <tr key={r.id} className="border-b border-[var(--sanad-border)] last:border-b-0">
                        <td className="px-3 py-2 font-mono-data font-medium">{r.id}</td>
                        <td className="px-3 py-2 font-mono-data text-[var(--sanad-ink-muted)]">{r.group}</td>
                        <td className="px-3 py-2">
                          <span className={r.passed ? 'text-[var(--sanad-accent)] font-semibold' : 'text-[var(--sanad-danger)] font-semibold'}>
                            {r.passed ? 'نجح' : 'فشل'}
                          </span>
                        </td>
                        <td className="px-3 py-2">{r.titleAr}</td>
                        <td className="px-3 py-2 font-mono-data text-[11px] text-[var(--sanad-ink-muted)]">
                          {r.actualAr}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB: 1-Year Load Simulator (T32) */}
      {tab === 'sim' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-6 space-y-5">
            <div className="flex items-center gap-2 border-b border-[var(--sanad-border)] pb-3">
              <Activity className="w-4 h-4 text-[var(--sanad-accent)]" />
              <h2 className="font-display text-2xl font-bold">محاكاة العبء لمدة سنة (٣٦٥ يوماً)</h2>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <label className="space-y-1.5">
                <span className="text-[var(--sanad-ink-muted)] block">حجم المحفوظ</span>
                <select
                  value={simParams.juzCount}
                  onChange={(e) =>
                    setSimParams((p) => ({ ...p, juzCount: Number(e.target.value) as YearSimParams['juzCount'] }))
                  }
                  className="w-full px-3 py-2 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] font-mono-data"
                >
                  {[5, 10, 15, 20, 30].map((j) => (
                    <option key={j} value={j}>{j} أجزاء</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="text-[var(--sanad-ink-muted)] block">وقت الجلسة اليومي</span>
                <select
                  value={simParams.dailyMinutes}
                  onChange={(e) =>
                    setSimParams((p) => ({ ...p, dailyMinutes: Number(e.target.value) as YearSimParams['dailyMinutes'] }))
                  }
                  className="w-full px-3 py-2 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] font-mono-data"
                >
                  {[20, 30, 45, 60].map((m) => (
                    <option key={m} value={m}>{m} دقيقة</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="text-[var(--sanad-ink-muted)] block">انقطاع متكرر (٣ أيام كل)</span>
                <select
                  value={simParams.missedGapDay}
                  onChange={(e) =>
                    setSimParams((p) => ({ ...p, missedGapDay: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] font-mono-data"
                >
                  <option value={0}>بلا انقطاع</option>
                  <option value={30}>٣٠ يوماً</option>
                  <option value={45}>٤٥ يوماً</option>
                  <option value={90}>٩٠ يوماً</option>
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="text-[var(--sanad-ink-muted)] block">نسبة الخطأ المتوقعة</span>
                <select
                  value={simParams.errorRatePercent}
                  onChange={(e) =>
                    setSimParams((p) => ({ ...p, errorRatePercent: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] font-mono-data"
                >
                  {[5, 12, 20, 30].map((r) => (
                    <option key={r} value={r}>{r}%</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-2">
              <div className="p-4 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)]">
                <div className="text-[11px] text-[var(--sanad-ink-muted)]">الآيات المتتبَّعة</div>
                <div className="text-xl font-bold font-mono-data mt-1">{simReport.totalAyahsTracked}</div>
              </div>
              <div className="p-4 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)]">
                <div className="text-[11px] text-[var(--sanad-ink-muted)]">متوسط دقائق المراجعة</div>
                <div className="text-xl font-bold font-mono-data mt-1">{simReport.avgReviewMinutes} د</div>
              </div>
              <div className="p-4 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)]">
                <div className="text-[11px] text-[var(--sanad-ink-muted)]">أيام تجاوز السقف</div>
                <div className="text-xl font-bold font-mono-data mt-1">{simReport.overflowDaysCount}</div>
              </div>
              <div className="p-4 rounded border border-[var(--sanad-accent)]/40 bg-[var(--sanad-accent-soft)]">
                <div className="text-[11px] text-[var(--sanad-ink-muted)]">مواضع أُسقطت أو تكررت</div>
                <div className="text-xl font-bold font-mono-data mt-1 text-[var(--sanad-accent)]">
                  {simReport.droppedOrDuplicatedCount}
                </div>
              </div>
            </div>

            {/* Monthly bar chart */}
            <div className="space-y-2 pt-2">
              <h3 className="text-xs font-semibold text-[var(--sanad-ink-muted)]">
                متوسط العبء اليومي عبر ١٢ شهراً (دقيقة)
              </h3>
              <div className="grid grid-cols-12 gap-1.5 items-end h-36 pt-2">
                {simReport.peakMonthLoadMinutes.map((mins, idx) => (
                  <div key={idx} className="flex flex-col items-center justify-end h-full gap-1">
                    <span className="text-[10px] font-mono-data text-[var(--sanad-ink-muted)]">{mins}</span>
                    <div
                      className="w-full rounded-t bg-[var(--sanad-accent)]/85"
                      style={{ height: `${Math.max(4, Math.round((mins / maxPeak) * 100))}%` }}
                    />
                    <span className="text-[10px] font-mono-data text-[var(--sanad-ink-muted)]">{idx + 1}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: Encrypted Backup (.sanadbackup) */}
      {tab === 'backup' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-6 space-y-4">
            <div className="flex items-center gap-2 text-[var(--sanad-accent)]">
              <Lock className="w-4 h-4" />
              <h2 className="font-display text-2xl font-bold text-[var(--sanad-ink)]">تصدير نسخة مشفّرة</h2>
            </div>
            <p className="text-xs text-[var(--sanad-ink-muted)] leading-relaxed">
              تشفير محلي AES-256-GCM + PBKDF2-SHA256 بـ ٦٠٠ ألف دورة. تُغلق أي جلسة مفتوحة تلقائياً قبل التصدير (13.1).
            </p>
            <input
              type="password"
              value={exportPass}
              onChange={(e) => setExportPass(e.target.value)}
              placeholder="كلمة مرور النسخة (٨ أحرف على الأقل)"
              className="w-full rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] px-3 py-2 text-sm"
            />
            <input
              type="password"
              value={exportPassConfirm}
              onChange={(e) => setExportPassConfirm(e.target.value)}
              placeholder="أعد إدخال كلمة المرور للتأكيد"
              className="w-full rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] px-3 py-2 text-sm"
            />
            <p className="text-[11px] text-[var(--sanad-brass)] bg-[var(--sanad-brass-soft)] rounded px-3 py-2">
              تحذير: لا تُحفظ كلمة المرور في التطبيق، ونسيانها يؤدي إلى فقدان النسخة المشفّرة نهائياً (القسم 13.2).
            </p>
            <button
              type="button"
              onClick={handleExportBackup}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-[var(--sanad-accent)] text-white dark:text-[#071A14] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              تصدير .sanadbackup
            </button>
          </div>

          <div className="rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-6 space-y-4">
            <div className="flex items-center gap-2 text-[var(--sanad-brass)]">
              <Upload className="w-4 h-4" />
              <h2 className="font-display text-2xl font-bold text-[var(--sanad-ink)]">استعادة نسخة مشفّرة</h2>
            </div>
            <p className="text-xs text-[var(--sanad-ink-muted)] leading-relaxed">
              يرفض أي ملف تالف أو كلمة مرور خاطئة. يُنظّف المعلّقات المنتهية تلقائياً ويعرض معاينة قبل الاستبدال الذري.
            </p>
            <input
              type="password"
              value={importPass}
              onChange={(e) => setImportPass(e.target.value)}
              placeholder="كلمة مرور النسخة المستعادة"
              className="w-full rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] px-3 py-2 text-sm"
            />
            <input
              type="file"
              accept=".sanadbackup,application/octet-stream"
              onChange={(e) => handleImportBackupFile(e.target.files?.[0] ?? null)}
              className="text-xs w-full"
            />

            {restorePreview && (
              <div className="rounded-lg border border-[var(--sanad-accent)]/40 bg-[var(--sanad-accent-soft)] p-4 space-y-3 text-xs">
                <p className="font-semibold text-[var(--sanad-ink)]">
                  ملخص المعاينة قبل الاستبدال الذري:
                </p>
                <p className="font-mono-data">
                  الآيات: {Object.keys(restorePreview.state.progress).length} · الجلسات: {restorePreview.state.sessions.length} · المعلّقات المنتهية المُنظّفة: {restorePreview.purgedCount} · المعلّقات المتبقية: {restorePreview.pendingCount}
                </p>
                {restorePreview.pendingCount > 0 && (
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={restorePreview.deletePendingOnRestore}
                      onChange={(e) =>
                        setRestorePreview((p) =>
                          p ? { ...p, deletePendingOnRestore: e.target.checked } : p
                        )
                      }
                    />
                    <span>حذف جميع المعلّقات المتبقية عند الاستعادة</span>
                  </label>
                )}
                <button
                  type="button"
                  onClick={handleConfirmRestore}
                  className="px-4 py-2 rounded bg-[var(--sanad-accent)] text-white dark:text-[#071A14] font-semibold cursor-pointer"
                >
                  تأكيد الاستعادة الذرية
                </button>
              </div>
            )}
          </div>

          {backupMsg && (
            <div
              className={`lg:col-span-2 px-4 py-3 rounded-lg border text-xs ${
                backupMsg.kind === 'ok'
                  ? 'border-[var(--sanad-accent)]/40 bg-[var(--sanad-accent-soft)] text-[var(--sanad-ink)]'
                  : 'border-[var(--sanad-danger)]/40 bg-[var(--sanad-danger-soft)] text-[var(--sanad-danger)]'
              }`}
            >
              {backupMsg.text}
            </div>
          )}
        </div>
      )}

      {/* TAB: Settings & Learning Paths */}
      {tab === 'settings' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-6 space-y-4 text-sm">
              <h2 className="font-display text-2xl font-bold border-b border-[var(--sanad-border)] pb-2">
                إعدادات الجلسة والمظهر
              </h2>

              <label className="flex items-center justify-between gap-4">
                <span className="text-[var(--sanad-ink-muted)]">مدة الجلسة اليومية</span>
                <select
                  value={state.settings.sessionDurationMinutes}
                  onChange={(e) =>
                    onUpdateState((prev) => ({
                      ...prev,
                      settings: {
                        ...prev.settings,
                        sessionDurationMinutes: Number(e.target.value) as 20 | 30 | 45 | 60,
                      },
                    }))
                  }
                  className="px-3 py-1.5 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] font-mono-data text-xs"
                >
                  {[20, 30, 45, 60].map((m) => (
                    <option key={m} value={m}>{m} دقيقة</option>
                  ))}
                </select>
              </label>

              <label className="flex items-center justify-between gap-4">
                <span className="text-[var(--sanad-ink-muted)]">الآيات الجديدة المخططة</span>
                <select
                  value={state.settings.plannedNewAyahsPerDay}
                  onChange={(e) =>
                    onUpdateState((prev) => ({
                      ...prev,
                      settings: { ...prev.settings, plannedNewAyahsPerDay: Number(e.target.value) },
                    }))
                  }
                  className="px-3 py-1.5 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] font-mono-data text-xs"
                >
                  {[1, 2, 3, 4, 5, 7, 10].map((n) => (
                    <option key={n} value={n}>{n} آيات</option>
                  ))}
                </select>
              </label>

              <label className="flex items-center justify-between gap-4">
                <span className="text-[var(--sanad-ink-muted)]">القارئ المفضّل</span>
                <select
                  value={state.settings.reciterId ?? 'alafasy'}
                  onChange={(e) =>
                    onUpdateState((prev) => ({
                      ...prev,
                      settings: { ...prev.settings, reciterId: e.target.value },
                    }))
                  }
                  className="px-3 py-1.5 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] text-xs"
                >
                  {RECITERS.map((r) => (
                    <option key={r.id} value={r.id}>{r.nameAr}</option>
                  ))}
                </select>
              </label>

              <label className="flex items-center justify-between gap-4 cursor-pointer">
                <span className="text-[var(--sanad-ink-muted)]">الجمعة مراجعة فقط بدون جديد (7.5)</span>
                <input
                  type="checkbox"
                  checked={state.settings.fridayReviewOnly}
                  onChange={(e) =>
                    onUpdateState((prev) => ({
                      ...prev,
                      settings: { ...prev.settings, fridayReviewOnly: e.target.checked },
                    }))
                  }
                />
              </label>

              <label className="flex items-center justify-between gap-4 cursor-pointer">
                <span className="text-[var(--sanad-ink-muted)]">آخر ٣ أيام من الشهر مراجعة فقط (7.5)</span>
                <input
                  type="checkbox"
                  checked={state.settings.monthEndReviewOnly}
                  onChange={(e) =>
                    onUpdateState((prev) => ({
                      ...prev,
                      settings: { ...prev.settings, monthEndReviewOnly: e.target.checked },
                    }))
                  }
                />
              </label>

              <label className="flex items-center justify-between gap-4">
                <span className="text-[var(--sanad-ink-muted)]">حجم خط التفسير (لا يغيّر المصحف)</span>
                <select
                  value={state.settings.tafsirFontSize ?? 'md'}
                  onChange={(e) =>
                    onUpdateState((prev) => ({
                      ...prev,
                      settings: {
                        ...prev.settings,
                        tafsirFontSize: e.target.value as 'sm' | 'md' | 'lg',
                      },
                    }))
                  }
                  className="px-3 py-1.5 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] text-xs"
                >
                  <option value="sm">صغير</option>
                  <option value="md">متوسط</option>
                  <option value="lg">كبير</option>
                </select>
              </label>

              <div className="space-y-2 pt-2 border-t border-[var(--sanad-border)]">
                <p className="text-xs font-semibold text-[var(--sanad-ink)]">الهدف الشخصي (user_goals)</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={state.settings.goalTitle ?? ''}
                    onChange={(e) =>
                      onUpdateState((prev) => ({
                        ...prev,
                        settings: { ...prev.settings, goalTitle: e.target.value },
                      }))
                    }
                    placeholder="مثال: إتقان جزء عمّ"
                    className="px-3 py-1.5 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] text-xs"
                  />
                  <input
                    type="number"
                    min={1}
                    max={6236}
                    value={state.settings.goalTargetAyahs ?? 564}
                    onChange={(e) =>
                      onUpdateState((prev) => ({
                        ...prev,
                        settings: {
                          ...prev.settings,
                          goalTargetAyahs: Math.max(1, Math.min(6236, Number(e.target.value) || 1)),
                        },
                      }))
                    }
                    placeholder="عدد الآيات المستهدف"
                    className="px-3 py-1.5 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] text-xs font-mono-data"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-[var(--sanad-ink-muted)] pt-1">
                <span>المعدل المعايَر لتقدير الوقت (ق-05)</span>
                <span className="font-mono-data">{state.settings.secPerWord.toFixed(2)} ث/كلمة</span>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[var(--sanad-border)]">
                <span className="text-[var(--sanad-ink-muted)]">المظهر</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateState((prev) => ({
                      ...prev,
                      settings: {
                        ...prev.settings,
                        theme: prev.settings.theme === 'dark' ? 'light' : 'dark',
                      },
                    }))
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded border border-[var(--sanad-border)] cursor-pointer"
                >
                  {state.settings.theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                  {state.settings.theme === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي'}
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-6 space-y-4">
              <h2 className="font-display text-2xl font-bold border-b border-[var(--sanad-border)] pb-2">
                مسار الحفظ (6.1–6.4)
              </h2>

              <div className="space-y-2">
                {(Object.keys(LEARNING_PATH_META) as UserSettings['learningPath'][]).map((pathId) => {
                  const meta = LEARNING_PATH_META[pathId];
                  const active = state.settings.learningPath === pathId;
                  return (
                    <button
                      key={pathId}
                      type="button"
                      onClick={() =>
                        onUpdateState((prev) => ({
                          ...prev,
                          settings: { ...prev.settings, learningPath: pathId },
                        }))
                      }
                      className={`w-full text-right rounded-lg border p-3 transition-colors cursor-pointer ${
                        active
                          ? 'border-[var(--sanad-accent)] bg-[var(--sanad-accent-soft)]'
                          : 'border-[var(--sanad-border)] hover:border-[var(--sanad-accent)]/50'
                      }`}
                    >
                      <div className="text-sm font-semibold text-[var(--sanad-ink)]">{meta.titleAr}</div>
                      <div className="text-xs text-[var(--sanad-ink-muted)] mt-0.5">{meta.subtitleAr}</div>
                    </button>
                  );
                })}
              </div>

              {state.settings.learningPath === 'SELECTED_SURAHS' && (
                <div className="space-y-2 pt-2 border-t border-[var(--sanad-border)]">
                  <p className="text-xs font-medium text-[var(--sanad-ink-muted)]">
                    السور المختارة ({(state.settings.selectedSurahs ?? []).length}):
                  </p>
                  <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                    {quran.surahs.map((s) => {
                      const picked = (state.settings.selectedSurahs ?? []).includes(s.n);
                      return (
                        <button
                          key={s.n}
                          type="button"
                          onClick={() => toggleSelectedSurah(s.n)}
                          className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                            picked
                              ? 'border-[var(--sanad-accent)] bg-[var(--sanad-accent-soft)] text-[var(--sanad-accent)] font-medium'
                              : 'border-[var(--sanad-border)] text-[var(--sanad-ink-muted)]'
                          }`}
                        >
                          {s.n}. {s.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Strict Importer (Section 3.1 / 11.1) */}
          <div className="rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-6 space-y-3">
            <h2 className="font-display text-2xl font-bold">استيراد ملف نص قرآني بديل (حفص فقط)</h2>
            <p className="text-xs text-[var(--sanad-ink-muted)]">
              يُتحقق صارماً من مطابقة ١١٤ سورة / ٦٬٢٣٦ آية بلا تكرار أو فجوات قبل الاستبدال. النص الرسمي المدمج محلياً جاهز بالفعل.
            </p>
            <input
              type="file"
              accept=".json,.txt"
              onChange={(e) => handleImportContentFile(e.target.files?.[0] ?? null)}
              className="text-xs"
            />
            {importStatus && (
              <div
                className={`flex items-start gap-2 text-xs px-3 py-2 rounded border ${
                  importStatus.kind === 'ok'
                    ? 'border-[var(--sanad-accent)]/40 bg-[var(--sanad-accent-soft)]'
                    : 'border-[var(--sanad-danger)]/40 bg-[var(--sanad-danger-soft)] text-[var(--sanad-danger)]'
                }`}
              >
                {importStatus.kind === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 text-[var(--sanad-accent)] shrink-0" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-[var(--sanad-danger)] shrink-0" />
                )}
                <span>{importStatus.text}</span>
              </div>
            )}
          </div>

          {/* Data management */}
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <button
              type="button"
              onClick={onLoadDemoState}
              className="px-3.5 py-2 rounded border border-[var(--sanad-border)] hover:bg-[var(--sanad-surface-muted)] cursor-pointer"
            >
              تحميل بيانات تجريبية للاختبار
            </button>
            <button
              type="button"
              onClick={onResetState}
              className="px-3.5 py-2 rounded border border-[var(--sanad-danger)]/40 text-[var(--sanad-danger)] hover:bg-[var(--sanad-danger-soft)] cursor-pointer"
            >
              تصفير البيانات المحلية (بداية نظيفة)
            </button>
          </div>
        </div>
      )}

      {/* TAB: Sources, Hashes, Riwayat & Roadmap */}
      {tab === 'governance' && (
        <div className="space-y-6">
          {quran.meta && (
            <div className="rounded-xl border border-[var(--sanad-accent)]/30 bg-[var(--sanad-accent-soft)] p-5 space-y-2 text-xs">
              <h2 className="font-display text-xl font-bold text-[var(--sanad-ink)]">
                بصمات المحتوى المدمج محلياً (SHA-256)
              </h2>
              <p className="font-mono-data break-all">
                المصحف ({quran.meta.surahCount} سورة / {quran.meta.ayahCount} آية): {quran.meta.quranSha256}
              </p>
              <p className="font-mono-data break-all">
                التفسير الميسّر ({quran.meta.tafsirEntries} مدخل): {quran.meta.tafsirSha256}
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4">
            {RIWAYAT_REGISTRY.filter((r) => r.status === 'ACTIVE').map((r) => (
              <div key={r.id} className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-4 space-y-1.5 text-xs">
                <div className="flex justify-between items-center">
                  <span className="font-display text-lg font-bold">{r.arabicName}</span>
                  <span className="text-[var(--sanad-accent)] font-semibold">
                    مفعّلة
                  </span>
                </div>
                <p className="text-[var(--sanad-ink-muted)]">{r.note}</p>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)]">
            <table className="w-full text-xs text-right">
              <thead className="bg-[var(--sanad-surface-muted)] border-b border-[var(--sanad-border)]">
                <tr>
                  <th className="px-3 py-2">المصدر</th>
                  <th className="px-3 py-2">النوع</th>
                  <th className="px-3 py-2">الترخيص</th>
                  <th className="px-3 py-2">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {LICENSING_REGISTER.map((row) => (
                  <tr key={row.sourceId} className="border-b border-[var(--sanad-border)] last:border-b-0">
                    <td className="px-3 py-2 font-medium">{row.name}</td>
                    <td className="px-3 py-2 text-[var(--sanad-ink-muted)]">{row.type}</td>
                    <td className="px-3 py-2 text-[var(--sanad-ink-muted)]">{row.license}</td>
                    <td className="px-3 py-2 font-mono-data">{row.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="text-xs text-[var(--sanad-ink-muted)]">
            المهام الهندسية المسجلة: <span className="font-mono-data">{ROADMAP_TASKS.length}</span> مهمة وفق خارطة SANAD v1.8.
          </div>
        </div>
      )}
    </div>
  );
}
