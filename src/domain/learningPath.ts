/**
 * SANAD v1.8 — Learning Paths Selector (Sections 6.1–6.4)
 * Picks next unstarted ayahs from the real 114-surah / 6,236-ayah Hafs QuranBundle.
 */

import { ayahKeyToString, type AyahKey, type UserSettings } from './types';
import { type QuranAyah, type QuranBundle, type QuranSurah } from './quranData';

export interface ResolvedAyahUnit {
  key: AyahKey;
  surah: QuranSurah;
  ayah: QuranAyah;
  words: string[];
  text: string;
  tafsir: string;
  isImportedText: boolean;
}

export const LEARNING_PATH_META: Record<
  UserSettings['learningPath'],
  { titleAr: string; subtitleAr: string; sectionRef: string }
> = {
  START_ZERO: {
    titleAr: 'البداية من الصفر',
    subtitleAr: 'جزء عمّ أولاً (الفاتحة ثم الناس صعوداً نحو النبأ).',
    sectionRef: '6.1',
  },
  GRADUAL: {
    titleAr: 'البناء التدريجي',
    subtitleAr: 'جزء عمّ، ثم جزء تبارك، ثم بقية الأجزاء من البقرة.',
    sectionRef: '6.2',
  },
  SELECTED_SURAHS: {
    titleAr: 'سور مختارة',
    subtitleAr: 'التركيز على السور التي تحددها بنفسك في الإعدادات.',
    sectionRef: '6.3',
  },
  GRADUAL_KHATMA: {
    titleAr: 'الختمة التدريجية',
    subtitleAr: 'ترتيب المصحف من الفاتحة حتى الناس.',
    sectionRef: '6.4',
  },
};

export function orderedSurahSequence(
  path: UserSettings['learningPath'],
  selectedSurahs: number[] = [1, 112, 113, 114]
): number[] {
  const all114 = Array.from({ length: 114 }, (_, i) => i + 1);
  const juzAmmaDesc = Array.from({ length: 37 }, (_, i) => 114 - i); // 114..78
  const juzTabarakDesc = Array.from({ length: 11 }, (_, i) => 77 - i); // 77..67

  switch (path) {
    case 'START_ZERO':
      return [1, ...juzAmmaDesc, ...all114.filter((n) => n !== 1 && n < 78)];
    case 'GRADUAL':
      return [
        1,
        ...juzAmmaDesc,
        ...juzTabarakDesc,
        ...all114.filter((n) => n !== 1 && n < 67),
      ];
    case 'SELECTED_SURAHS': {
      const valid = Array.from(new Set(selectedSurahs.filter((n) => n >= 1 && n <= 114)));
      return valid.length > 0 ? valid : [1, 112, 113, 114];
    }
    case 'GRADUAL_KHATMA':
      return all114;
  }
}

export function resolveAyahUnit(
  quran: QuranBundle,
  tafsir: Record<string, string>,
  key: AyahKey,
  importedAyahTexts: Record<string, string> = {}
): ResolvedAyahUnit | null {
  const entry = quran.byKey.get(`${key.surahNumber}:${key.ayahNumber}`);
  if (!entry) return null;
  const imported = importedAyahTexts[`${key.surahNumber}:${key.ayahNumber}`];
  const text = imported ? imported.replace(/^\uFEFF/, '').trim() : entry.ayah.t;
  const words = text.split(/\s+/).filter(Boolean);
  return {
    key,
    surah: entry.surah,
    ayah: entry.ayah,
    words,
    text,
    tafsir: tafsir[`${key.surahNumber}:${key.ayahNumber}`] ?? 'لا يتوفر نص تفسير لهذه الآية في الملف المحلي.',
    isImportedText: Boolean(imported),
  };
}

export function pickNextNewAyahs(
  quran: QuranBundle,
  tafsir: Record<string, string>,
  progress: Record<string, unknown>,
  settings: UserSettings,
  count: number,
  importedAyahTexts: Record<string, string> = {}
): ResolvedAyahUnit[] {
  if (count <= 0) return [];
  const sequence = orderedSurahSequence(settings.learningPath, settings.selectedSurahs);
  const picked: ResolvedAyahUnit[] = [];

  for (const surahNum of sequence) {
    const surah = quran.surahs[surahNum - 1];
    if (!surah) continue;
    for (const ayah of surah.ayahs) {
      const key: AyahKey = { riwayaId: 'hafs', surahNumber: surah.n, ayahNumber: ayah.n };
      if (!progress[ayahKeyToString(key)]) {
        const resolved = resolveAyahUnit(quran, tafsir, key, importedAyahTexts);
        if (resolved) picked.push(resolved);
        if (picked.length >= count) return picked;
      }
    }
  }

  return picked;
}

export function formatSurahAyahRef(quran: QuranBundle, key: AyahKey): string {
  const s = quran.surahs[key.surahNumber - 1];
  return s ? `${s.name} · آية ${key.ayahNumber}` : `سورة ${key.surahNumber} · آية ${key.ayahNumber}`;
}
