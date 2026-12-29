import { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, MicOff, RotateCcw } from 'lucide-react';
import {
  alignRecitationWords,
  type WordMatchStatus,
} from '../domain/arabicMatching';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface VoiceRecitationPracticeProps {
  expectedText: string;
  onConfirmErrors: (count: number) => void;
  onTriggerGentleHint: () => void;
}

const STATUS_STYLE: Record<WordMatchStatus, { label: string; cls: string }> = {
  CORRECT: {
    label: 'صحيح',
    cls: 'bg-[var(--sanad-accent-soft)] text-[var(--sanad-accent)] border-[var(--sanad-accent)]/30',
  },
  UNCLEAR: {
    label: 'يحتاج مراجعة',
    cls: 'bg-[var(--sanad-brass-soft)] text-[var(--sanad-brass)] border-[var(--sanad-brass)]/30',
  },
  SUBSTITUTION: {
    label: 'خطأ محتمل (إبدال)',
    cls: 'bg-[var(--sanad-danger-soft)] text-[var(--sanad-danger)] border-[var(--sanad-danger)]/30',
  },
  DELETION: {
    label: 'خطأ محتمل (حذف)',
    cls: 'bg-[var(--sanad-danger-soft)] text-[var(--sanad-danger)] border-[var(--sanad-danger)]/30',
  },
  REPETITION: {
    label: 'تكرار',
    cls: 'bg-[var(--sanad-surface-muted)] text-[var(--sanad-ink-muted)] border-[var(--sanad-border)]',
  },
};

export function VoiceRecitationPractice({
  expectedText,
  onConfirmErrors,
  onTriggerGentleHint,
}: VoiceRecitationPracticeProps) {
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [silenceHintShown, setSilenceHintShown] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [confirmedMsg, setConfirmedMsg] = useState<string | null>(null);

  const SpeechCtor = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
  }, []);

  const clearSilenceTimer = () => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  };

  // Section 9.5: 3-second silence detector triggers faint hint without recording an error
  const resetSilenceTimer = () => {
    clearSilenceTimer();
    setSilenceHintShown(false);
    silenceTimerRef.current = window.setTimeout(() => {
      setSilenceHintShown(true);
      onTriggerGentleHint();
    }, 3000);
  };

  useEffect(() => {
    return () => {
      clearSilenceTimer();
      recRef.current?.stop();
    };
  }, []);

  const startListening = () => {
    setStatusError(null);
    setConfirmedMsg(null);
    if (!SpeechCtor) {
      setStatusError('متصفحك لا يدعم التعرّف الصوتي المدمج. استخدم التسميع الذاتي بأعلى البطاقة.');
      return;
    }
    try {
      const rec = new SpeechCtor();
      rec.lang = 'ar-SA';
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (ev) => {
        resetSilenceTimer();
        let full = '';
        for (let i = 0; i < ev.results.length; i++) {
          full += ev.results[i][0].transcript + ' ';
        }
        setTranscript(full.trim());
      };
      rec.onerror = (ev) => {
        setListening(false);
        clearSilenceTimer();
        setStatusError(
          ev.error === 'not-allowed'
            ? 'لم يُمنح إذن الميكروفون. يمكنك مواصلة التسميع الذاتي بحرية.'
            : 'تعذر إكمال التقاط الصوت. تأكد من هدوء المكان أو استخدم التسميع الذاتي.'
        );
      };
      rec.onend = () => {
        setListening(false);
        clearSilenceTimer();
      };
      recRef.current = rec;
      rec.start();
      setListening(true);
      resetSilenceTimer();
    } catch {
      setStatusError('تعذر بدء الميكروفون.');
    }
  };

  const stopListening = () => {
    clearSilenceTimer();
    recRef.current?.stop();
    setListening(false);
  };

  const matchResult = useMemo(
    () => (transcript.trim() ? alignRecitationWords(expectedText, transcript) : null),
    [expectedText, transcript]
  );

  const suspectedTotal = matchResult
    ? matchResult.suspectedSubstitutionCount + matchResult.suspectedDeletionCount
    : 0;

  return (
    <div className="rounded-lg border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-3.5 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={listening ? stopListening : startListening}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded font-semibold cursor-pointer ${
              listening
                ? 'bg-[var(--sanad-danger)] text-white'
                : 'border border-[var(--sanad-accent)] text-[var(--sanad-accent)] hover:bg-[var(--sanad-accent-soft)]'
            }`}
          >
            {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            {listening ? 'إيقاف التسميع الصوتي' : 'تجربة التسميع الصوتي بالميكروفون'}
          </button>
          {transcript && (
            <button
              type="button"
              onClick={() => {
                setTranscript('');
                setConfirmedMsg(null);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--sanad-border)] text-[var(--sanad-ink-muted)] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              مسح
            </button>
          )}
        </div>
        <span className="text-[11px] text-[var(--sanad-ink-muted)]">
          مقارنة أولية مساعدة — لا يُحتسب أي خطأ إلا بتأكيدك (9.7)
        </span>
      </div>

      <p className="text-[11px] text-[var(--sanad-ink-muted)] leading-relaxed">
        تنويه الخصوصية (2.3): هذه الميزة تستخدم واجهة التعرّف الصوتي في المتصفح وقد تعتمد على خدمة المتصفح/النظام، لذا يبقى <strong>التسميع الذاتي</strong> هو الوضع المعتمد افتراضياً حتى اعتماد محرك صوتي محلي (Whisper ONNX).
      </p>

      {silenceHintShown && listening && (
        <p className="text-[11px] text-[var(--sanad-brass)] bg-[var(--sanad-brass-soft)] px-2.5 py-1.5 rounded">
          توقف لأكثر من ٣ ثوانٍ — عُرض تلميح خفيف دون احتساب التوقف خطأً (القسم 9.5).
        </p>
      )}

      {statusError && (
        <p className="text-[11px] text-[var(--sanad-danger)]">{statusError}</p>
      )}

      {matchResult && (
        <div className="space-y-2.5 pt-2 border-t border-[var(--sanad-border)]">
          <div className="flex flex-wrap gap-1.5">
            {matchResult.aligned.map((tok, i) => (
              <span
                key={i}
                title={`${STATUS_STYLE[tok.status].label}${tok.recognized ? ` · الملتقَط: ${tok.recognized}` : ''}`}
                className={`inline-block px-2 py-1 rounded border font-display text-base ${STATUS_STYLE[tok.status].cls}`}
              >
                {tok.expectedDisplay ?? tok.recognized}
              </span>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-mono-data text-[var(--sanad-ink-muted)]">
              مطابق: {matchResult.correctCount} · يحتاج مراجعة: {matchResult.unclearCount} · اختلافات محتملة: {suspectedTotal}
            </span>
            {suspectedTotal > 0 && !confirmedMsg && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onConfirmErrors(suspectedTotal);
                    setConfirmedMsg(`تم اعتماد (${suspectedTotal}) خطأ مؤكد بناءً على اختيارك.`);
                  }}
                  className="px-2.5 py-1 rounded bg-[var(--sanad-danger)] text-white font-medium cursor-pointer"
                >
                  تأكيد الأخطاء المحتملة ({suspectedTotal})
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmedMsg('رُفض الحكم الآلي ولم يُحتسب أي خطأ.')}
                  className="px-2.5 py-1 rounded border border-[var(--sanad-border)] cursor-pointer"
                >
                  رفض الحكم (قرأت صحيحاً)
                </button>
              </div>
            )}
          </div>
          {confirmedMsg && (
            <p className="text-[11px] font-medium text-[var(--sanad-accent)]">{confirmedMsg}</p>
          )}
        </div>
      )}
    </div>
  );
}
