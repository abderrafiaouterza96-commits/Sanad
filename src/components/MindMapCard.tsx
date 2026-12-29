import { Network } from 'lucide-react';
import { type QuranSurah } from '../domain/quranData';
import {
  findThematicUnitForAyah,
  getSurahThematicMeta,
} from '../domain/thematicData';

interface MindMapCardProps {
  surah: QuranSurah;
  activeAyah: number;
}

export function MindMapCard({ surah, activeAyah }: MindMapCardProps) {
  const meta = getSurahThematicMeta(surah);
  const currentUnit = findThematicUnitForAyah(meta, activeAyah);
  const currentIdx = meta.units.indexOf(currentUnit);
  const prevUnit = currentIdx > 0 ? meta.units[currentIdx - 1] : null;
  const nextUnit = currentIdx < meta.units.length - 1 ? meta.units[currentIdx + 1] : null;

  return (
    <div className="rounded-xl border border-[var(--sanad-border)] bg-[var(--sanad-surface)] p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--sanad-border)] pb-3">
        <div className="flex items-center gap-2 text-[var(--sanad-accent)]">
          <Network className="w-4 h-4" />
          <h3 className="font-semibold text-sm">
            الخريطة الذهنية وبنية السورة — {surah.name}
          </h3>
        </div>
        <span className="text-[11px] text-[var(--sanad-ink-muted)]">
          {surah.type === 'Meccan' ? 'مكية' : 'مدنية'} · {surah.ayahs.length} آية
        </span>
      </div>

      {/* Surah central node */}
      <div className="rounded-lg border border-[var(--sanad-accent)]/30 bg-[var(--sanad-accent-soft)] p-4 space-y-1.5">
        <p className="text-xs font-medium text-[var(--sanad-accent)]">المقصد العام للسورة</p>
        <p className="text-sm text-[var(--sanad-ink)] leading-relaxed">{meta.purposeAr}</p>
      </div>

      {/* Connected thematic units */}
      <div className="space-y-2.5">
        <p className="text-xs font-medium text-[var(--sanad-ink-muted)]">
          الوحدات الموضوعية (موضعك الحالي مظلّل):
        </p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {meta.units.map((u, idx) => {
            const isCurrent = u === currentUnit;
            return (
              <div
                key={idx}
                className={`rounded-lg border p-3.5 space-y-2 ${
                  isCurrent
                    ? 'border-[var(--sanad-accent)] bg-[var(--sanad-accent-soft)]/60'
                    : 'border-[var(--sanad-border)] bg-[var(--sanad-bg)]'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-mono-data text-[var(--sanad-ink-muted)]">
                  <span>وحدة {idx + 1}</span>
                  <span>آية {u.startAyah}–{u.endAyah}</span>
                </div>
                <p className="text-sm font-bold text-[var(--sanad-ink)]">{u.titleAr}</p>
                <p className="text-xs text-[var(--sanad-ink-muted)] leading-relaxed">
                  {u.summaryAr}
                </p>
                {u.keywordsAr.length > 0 && (
                  <p className="text-[11px] text-[var(--sanad-accent)] font-medium pt-1 border-t border-[var(--sanad-border)]">
                    كلمات مفتاحية: {u.keywordsAr.join(' · ')}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Before / After thematic linkage */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border-t border-[var(--sanad-border)] pt-3">
        <div>
          <span className="text-[var(--sanad-ink-muted)]">ما قبل الوحدة: </span>
          <span className="font-medium text-[var(--sanad-ink)]">
            {prevUnit ? `${prevUnit.titleAr} (آية ${prevUnit.startAyah}–${prevUnit.endAyah})` : 'مطلع السورة'}
          </span>
        </div>
        <div>
          <span className="text-[var(--sanad-ink-muted)]">ما بعد الوحدة: </span>
          <span className="font-medium text-[var(--sanad-ink)]">
            {nextUnit ? `${nextUnit.titleAr} (آية ${nextUnit.startAyah}–${nextUnit.endAyah})` : 'خاتمة السورة'}
          </span>
        </div>
      </div>

      <p className="text-[11px] text-[var(--sanad-ink-muted)]">
        تنبيه منهجي (القسم 3.2): التقسيم الموضوعي والروابط أعلاه اجتهاد تعليمي لتنظيم الحفظ، وهي مفصولة عن النص القرآني والتفسير الميسّر.
      </p>
    </div>
  );
}
