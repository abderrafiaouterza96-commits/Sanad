import {
  AdaptationLevel,
  ADAPTATION_LABELS_AR,
  MASTERY_LABELS_AR,
  MasteryLevel,
} from '../domain/types';

/**
 * Clean unboxed mastery text label with subtle geometric marker (NO pill capsules, NO color-only signaling).
 */
export function MasteryLabel({ level }: { level: MasteryLevel | 'UNSTARTED' }) {
  if (level === 'UNSTARTED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--sanad-ink-muted)] whitespace-nowrap">
        <span className="inline-block w-2 h-2 rounded-[2px] bg-slate-300 dark:bg-slate-600" aria-hidden="true" />
        لم يبدأ
      </span>
    );
  }

  const colorClass =
    level === MasteryLevel.MASTERED
      ? 'text-[#12503D] dark:text-[#4FC49C]'
      : level === MasteryLevel.WEAK
        ? 'text-[#B42318] dark:text-[#F07167]'
        : 'text-[#8F6519] dark:text-[#E2B45C]';

  const swatchClass =
    level === MasteryLevel.MASTERED
      ? 'bg-[#12503D] dark:bg-[#4FC49C]'
      : level === MasteryLevel.WEAK
        ? 'bg-[#B42318] dark:bg-[#F07167]'
        : 'bg-[#B78223] dark:bg-[#E2B45C]';

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${colorClass}`}>
      <span className={`inline-block w-2 h-2 rounded-[2px] ${swatchClass}`} aria-hidden="true" />
      {MASTERY_LABELS_AR[level]}
    </span>
  );
}

export function AdaptationLabel({ level }: { level: AdaptationLevel }) {
  const colorClass =
    level === AdaptationLevel.A
      ? 'text-[#12503D] dark:text-[#4FC49C]'
      : level === AdaptationLevel.B
        ? 'text-[#8F6519] dark:text-[#E2B45C]'
        : 'text-[#B42318] dark:text-[#F07167]';

  return (
    <span className={`text-sm font-semibold whitespace-nowrap ${colorClass}`}>
      {ADAPTATION_LABELS_AR[level]}
    </span>
  );
}
