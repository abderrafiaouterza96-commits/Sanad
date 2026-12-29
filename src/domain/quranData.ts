/**
 * SANAD — Local Verified Quran (Hafs Uthmani) & Tafsir Al-Muyassar Loader
 * Loads bundled JSON files from /public/data/ (100% offline once precached by PWA).
 * Zero hardcoded verses inside TypeScript source code.
 */

export interface QuranAyah {
  n: number; // numberInSurah
  t: string; // exact Uthmani text (trimmed of BOM)
  p: number; // page (1..604)
  j: number; // juz (1..30)
  h: number; // hizbQuarter (1..240)
}

export interface QuranSurah {
  n: number; // 1..114
  name: string; // Arabic name
  en: string; // English name
  type: 'Meccan' | 'Medinan';
  ayahs: QuranAyah[];
}

export interface QuranContentMeta {
  source: string;
  riwaya: string;
  surahCount: number;
  ayahCount: number;
  quranSha256: string;
  tafsirEntries: number;
  tafsirSha256: string;
  generatedAt: string;
}

export interface ReciterOption {
  id: string;
  nameAr: string;
  folder: string; // EveryAyah folder
  styleAr: string;
}

export const RECITERS: ReciterOption[] = [
  { id: 'alafasy', nameAr: 'مشاري راشد العفاسي', folder: 'Alafasy_128kbps', styleAr: 'مرتل' },
  { id: 'husary', nameAr: 'محمود خليل الحصري', folder: 'Husary_128kbps', styleAr: 'مرتل (تعليمي)' },
  { id: 'minshawi', nameAr: 'محمد صديق المنشاوي', folder: 'Minshawy_Murattal_128kbps', styleAr: 'مرتل' },
];

export function audioUrlForAyah(reciterId: string, surah: number, ayah: number): string {
  const rec = RECITERS.find((r) => r.id === reciterId) ?? RECITERS[0];
  const s = String(surah).padStart(3, '0');
  const a = String(ayah).padStart(3, '0');
  return `https://everyayah.com/data/${rec.folder}/${s}${a}.mp3`;
}

export function tokenizeAyah(text: string): string[] {
  return text
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

export interface QuranBundle {
  surahs: QuranSurah[];
  byKey: Map<string, { surah: QuranSurah; ayah: QuranAyah; words: string[] }>;
  byPage: Map<number, Array<{ surah: QuranSurah; ayah: QuranAyah; words: string[] }>>;
  byJuz: Map<number, Array<{ surah: QuranSurah; ayah: QuranAyah }>>;
  meta: QuranContentMeta | null;
}

let cachedQuranPromise: Promise<QuranBundle> | null = null;
let cachedTafsirPromise: Promise<Record<string, string>> | null = null;

export function loadQuranBundle(): Promise<QuranBundle> {
  if (!cachedQuranPromise) {
    cachedQuranPromise = (async () => {
      const base = import.meta.env.BASE_URL || './';
      const [qRes, mRes] = await Promise.all([
        fetch(`${base}data/quran-hafs.json`),
        fetch(`${base}data/content-meta.json`).catch(() => null),
      ]);
      if (!qRes.ok) {
        cachedQuranPromise = null;
        throw new Error('تعذر تحميل ملف القرآن المحلي (/data/quran-hafs.json).');
      }
      const rawSurahs = (await qRes.json()) as QuranSurah[];
      const meta = mRes && mRes.ok ? ((await mRes.json()) as QuranContentMeta) : null;

      const byKey = new Map<string, { surah: QuranSurah; ayah: QuranAyah; words: string[] }>();
      const byPage = new Map<number, Array<{ surah: QuranSurah; ayah: QuranAyah; words: string[] }>>();
      const byJuz = new Map<number, Array<{ surah: QuranSurah; ayah: QuranAyah }>>();

      const surahs: QuranSurah[] = rawSurahs.map((s) => ({
        ...s,
        ayahs: s.ayahs.map((a) => {
          const cleanText = a.t.replace(/^\uFEFF/, '').trim();
          const cleanedAyah: QuranAyah = { ...a, t: cleanText };
          const words = tokenizeAyah(cleanText);
          const entry = { surah: s, ayah: cleanedAyah, words };
          byKey.set(`${s.n}:${a.n}`, entry);

          const pageList = byPage.get(a.p) ?? [];
          pageList.push(entry);
          byPage.set(a.p, pageList);

          const juzList = byJuz.get(a.j) ?? [];
          juzList.push({ surah: s, ayah: cleanedAyah });
          byJuz.set(a.j, juzList);
          return cleanedAyah;
        }),
      }));

      return { surahs, byKey, byPage, byJuz, meta };
    })();
  }
  return cachedQuranPromise;
}

export function loadTafsirMap(): Promise<Record<string, string>> {
  if (!cachedTafsirPromise) {
    cachedTafsirPromise = (async () => {
      const base = import.meta.env.BASE_URL || './';
      const res = await fetch(`${base}data/tafsir-muyassar.json`);
      if (!res.ok) {
        cachedTafsirPromise = null;
        throw new Error('تعذر تحميل ملف التفسير المحلي (/data/tafsir-muyassar.json).');
      }
      return (await res.json()) as Record<string, string>;
    })();
  }
  return cachedTafsirPromise;
}

export interface ImportValidationResult {
  valid: boolean;
  surahCount: number;
  ayahCount: number;
  duplicates: number;
  gaps: number;
  errorAr: string | null;
  entries: Record<string, string>;
}

/**
 * STRICT Hafs content validator (fixes Audit Defect #2):
 * Rejects files not matching 114 surahs / 6,236 ayahs, duplicate keys, or sequence gaps.
 */
export function validateHafsImport(
  rawRows: Array<{ surah: number; ayah: number; text: string }>
): ImportValidationResult {
  const entries: Record<string, string> = {};
  const bySurah = new Map<number, number[]>();
  let duplicates = 0;

  for (const row of rawRows) {
    const s = Number(row.surah);
    const a = Number(row.ayah);
    const t = String(row.text ?? '').replace(/^\uFEFF/, '').trim();
    if (!Number.isInteger(s) || !Number.isInteger(a) || s < 1 || a < 1 || !t) {
      return {
        valid: false,
        surahCount: bySurah.size,
        ayahCount: Object.keys(entries).length,
        duplicates,
        gaps: 0,
        errorAr: 'يحتوي الملف على صف غير صالح (رقم سورة/آية غير صحيح أو نص فارغ).',
        entries: {},
      };
    }
    const key = `${s}:${a}`;
    if (entries[key] !== undefined) {
      duplicates++;
      continue;
    }
    entries[key] = t;
    const list = bySurah.get(s) ?? [];
    list.push(a);
    bySurah.set(s, list);
  }

  let gaps = 0;
  for (let s = 1; s <= 114; s++) {
    const list = bySurah.get(s);
    if (!list || list.length === 0) {
      gaps++;
      continue;
    }
    list.sort((x, y) => x - y);
    for (let i = 0; i < list.length; i++) {
      if (list[i] !== i + 1) {
        gaps++;
        break;
      }
    }
  }

  const surahCount = bySurah.size;
  const ayahCount = Object.keys(entries).length;

  if (duplicates > 0) {
    return {
      valid: false,
      surahCount,
      ayahCount,
      duplicates,
      gaps,
      errorAr: `رُفض الملف: وُجد (${duplicates}) موضع مكرر.`,
      entries: {},
    };
  }
  if (surahCount !== 114 || ayahCount !== 6236 || gaps > 0) {
    return {
      valid: false,
      surahCount,
      ayahCount,
      duplicates,
      gaps,
      errorAr: `رُفض الملف: الأعداد (${surahCount} سورة / ${ayahCount} آية، فجوات: ${gaps}) لا تطابق ترقيم حفص الرسمي (114 سورة / 6236 آية بلا فجوات).`,
      entries: {},
    };
  }

  return {
    valid: true,
    surahCount,
    ayahCount,
    duplicates: 0,
    gaps: 0,
    errorAr: null,
    entries,
  };
}
