import { useEffect, useRef, useState } from 'react';
import { Play, Pause, SkipForward, SkipBack, Repeat } from 'lucide-react';
import { audioUrlForAyah, RECITERS } from '../domain/quranData';

interface AudioRecitationBarProps {
  surah: number;
  ayahStart: number;
  ayahEnd: number;
  activeAyah?: number;
  onActiveAyahChange?: (ayah: number) => void;
  reciterId?: string;
  onReciterChange?: (reciterId: string) => void;
}

export function AudioRecitationBar({
  surah,
  ayahStart,
  ayahEnd,
  activeAyah,
  onActiveAyahChange,
  reciterId = 'alafasy',
  onReciterChange,
}: AudioRecitationBarProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentAyah, setCurrentAyah] = useState(activeAyah ?? ayahStart);
  const [repeatMax, setRepeatMax] = useState<number>(1);
  const [repeatCount, setRepeatCount] = useState<number>(0);
  const [speed, setSpeed] = useState<number>(1);
  const [rangeLoop, setRangeLoop] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedReciter, setSelectedReciter] = useState(reciterId);

  useEffect(() => {
    if (activeAyah !== undefined) setCurrentAyah(activeAyah);
  }, [activeAyah]);

  useEffect(() => {
    setCurrentAyah(ayahStart);
    setRepeatCount(0);
  }, [surah, ayahStart, ayahEnd]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
    }
  }, [speed]);

  const currentUrl = audioUrlForAyah(selectedReciter, surah, currentAyah);

  const playAyah = async (ayahNum: number) => {
    setErrorMsg(null);
    setCurrentAyah(ayahNum);
    onActiveAyahChange?.(ayahNum);
    setPlaying(true);
    requestAnimationFrame(() => {
      const el = audioRef.current;
      if (!el) return;
      el.playbackRate = speed;
      el.play().catch(() => {
        setPlaying(false);
        setErrorMsg('تعذر تشغيل التلاوة — تحقق من الاتصال عند التشغيل الأول (تُحفظ تلقائياً في الجهاز بعد ذلك).');
      });
    });
  };

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      setErrorMsg(null);
      el.playbackRate = speed;
      el.play().then(() => setPlaying(true)).catch(() => {
        setPlaying(false);
        setErrorMsg('تعذر تشغيل التلاوة — تأكد من الاتصال أول مرة لتحفظ الآية للاستماع دون إنترنت.');
      });
    }
  };

  const handleEnded = () => {
    if (repeatMax === 0 || repeatCount + 1 < repeatMax) {
      setRepeatCount((c) => c + 1);
      playAyah(currentAyah);
      return;
    }
    setRepeatCount(0);
    if (currentAyah < ayahEnd) {
      playAyah(currentAyah + 1);
    } else if (rangeLoop) {
      playAyah(ayahStart);
    } else {
      setPlaying(false);
    }
  };

  return (
    <div className="p-3.5 rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] space-y-2.5">
      <audio
        ref={audioRef}
        src={currentUrl}
        onEnded={handleEnded}
        onPause={() => setPlaying(false)}
        onError={() => {
          if (playing) {
            setPlaying(false);
            setErrorMsg('تعذر تحميل ملف التلاوة لهذه الآية.');
          }
        }}
        preload="none"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => playAyah(Math.max(ayahStart, currentAyah - 1))}
            disabled={currentAyah <= ayahStart}
            className="p-2 rounded border border-[var(--sanad-border)] disabled:opacity-35 hover:bg-[var(--sanad-surface-muted)] cursor-pointer"
            aria-label="الآية السابقة"
          >
            <SkipForward className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={togglePlay}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-[var(--sanad-accent)] text-white dark:text-[#071A14] hover:bg-[var(--sanad-accent-hover)] cursor-pointer"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {playing ? 'إيقاف' : `استماع · آية ${currentAyah}`}
          </button>
          <button
            type="button"
            onClick={() => playAyah(Math.min(ayahEnd, currentAyah + 1))}
            disabled={currentAyah >= ayahEnd}
            className="p-2 rounded border border-[var(--sanad-border)] disabled:opacity-35 hover:bg-[var(--sanad-surface-muted)] cursor-pointer"
            aria-label="الآية التالية"
          >
            <SkipBack className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={selectedReciter}
            onChange={(e) => {
              setSelectedReciter(e.target.value);
              onReciterChange?.(e.target.value);
            }}
            aria-label="اختيار القارئ"
            className="px-2.5 py-1.5 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] text-[var(--sanad-ink)]"
          >
            {RECITERS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.nameAr}
              </option>
            ))}
          </select>

          <select
            value={repeatMax}
            onChange={(e) => {
              setRepeatMax(Number(e.target.value));
              setRepeatCount(0);
            }}
            aria-label="تكرار الآية"
            className="px-2 py-1.5 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] text-[var(--sanad-ink)] font-mono-data"
          >
            <option value={1}>١× تكرار</option>
            <option value={3}>٣× تكرار</option>
            <option value={5}>٥× تكرار</option>
            <option value={7}>٧× تكرار</option>
            <option value={10}>١٠× تكرار</option>
            <option value={0}>∞ مستمر</option>
          </select>

          <select
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
            aria-label="سرعة التلاوة"
            className="px-2 py-1.5 rounded border border-[var(--sanad-border)] bg-[var(--sanad-bg)] text-[var(--sanad-ink)] font-mono-data"
          >
            <option value={0.75}>0.75×</option>
            <option value={1}>1.0×</option>
            <option value={1.25}>1.25×</option>
            <option value={1.5}>1.5×</option>
          </select>

          <button
            type="button"
            onClick={() => setRangeLoop((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded border cursor-pointer ${
              rangeLoop
                ? 'border-[var(--sanad-accent)] bg-[var(--sanad-accent-soft)] text-[var(--sanad-accent)] font-medium'
                : 'border-[var(--sanad-border)] text-[var(--sanad-ink-muted)]'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
            تكرار المقطع
          </button>
        </div>
      </div>

      {errorMsg && (
        <p className="text-xs text-[var(--sanad-brass)]">{errorMsg}</p>
      )}
    </div>
  );
}
