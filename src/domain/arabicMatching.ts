/**
 * SANAD v1.8 — Pure Arabic Text Normalization, Word-Level Recitation Matching (Section 9.3–9.7),
 * AND Real Algorithmic Mutashabihat Discovery (Section 8.3) from bundled Hafs Quran.
 *
 * Strictly separates displayed Uthmani Quran text (never mutated!) from normalized matching tokens.
 */

import { type QuranBundle } from './quranData';

/** Removes Arabic diacritics, tatweel, and normalizes alif/hamza/yaa/taa marbuta strictly for comparison */
export function normalizeArabicForMatch(input: string): string {
  return input
    .replace(/^\uFEFF/, '')
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '') // diacritics & tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\u0621-\u064A0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeNormalized(input: string): string[] {
  const norm = normalizeArabicForMatch(input);
  return norm ? norm.split(' ') : [];
}

export type WordMatchStatus = 'CORRECT' | 'SUBSTITUTION' | 'DELETION' | 'REPETITION' | 'UNCLEAR';

export interface AlignedWordToken {
  expectedDisplay: string | null;
  expectedNorm: string | null;
  recognized: string | null;
  status: WordMatchStatus;
}

export interface RecitationMatchResult {
  aligned: AlignedWordToken[];
  correctCount: number;
  suspectedSubstitutionCount: number;
  suspectedDeletionCount: number;
  suspectedRepetitionCount: number;
  unclearCount: number;
}

/**
 * Word-level alignment using dynamic programming (Levenshtein on normalized Arabic tokens).
 * Keeps displayed Uthmani words untouched. Marks close phonetic mismatches as UNCLEAR
 * rather than falsely condemning the reciter (Section 9.3, 9.4, 9.7).
 */
export function alignRecitationWords(
  expectedUthmaniText: string,
  recognizedTranscript: string
): RecitationMatchResult {
  const expDisplayWords = expectedUthmaniText
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\s+/)
    .filter((w) => w && normalizeArabicForMatch(w).length > 0);
  const expNormWords = expDisplayWords.map((w) => normalizeArabicForMatch(w));
  const recNormWords = tokenizeNormalized(recognizedTranscript);

  const n = expNormWords.length;
  const m = recNormWords.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 0; i <= n; i++) dp[i][0] = i;
  for (let j = 0; j <= m; j++) dp[0][j] = j;

  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const cost = expNormWords[i - 1] === recNormWords[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }

  const aligned: AlignedWordToken[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (
      i > 0 &&
      j > 0 &&
      expNormWords[i - 1] === recNormWords[j - 1] &&
      dp[i][j] === dp[i - 1][j - 1]
    ) {
      aligned.push({
        expectedDisplay: expDisplayWords[i - 1],
        expectedNorm: expNormWords[i - 1],
        recognized: recNormWords[j - 1],
        status: 'CORRECT',
      });
      i--;
      j--;
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      // Check character similarity: near-match marked UNCLEAR so we never falsely penalize
      const sim = charSimilarity(expNormWords[i - 1], recNormWords[j - 1]);
      aligned.push({
        expectedDisplay: expDisplayWords[i - 1],
        expectedNorm: expNormWords[i - 1],
        recognized: recNormWords[j - 1],
        status: sim >= 0.6 ? 'UNCLEAR' : 'SUBSTITUTION',
      });
      i--;
      j--;
    } else if (j > 0 && dp[i][j] === dp[i][j - 1] + 1) {
      const isRepeat = j > 1 && recNormWords[j - 1] === recNormWords[j - 2];
      aligned.push({
        expectedDisplay: null,
        expectedNorm: null,
        recognized: recNormWords[j - 1],
        status: isRepeat ? 'REPETITION' : 'UNCLEAR',
      });
      j--;
    } else {
      aligned.push({
        expectedDisplay: expDisplayWords[i - 1],
        expectedNorm: expNormWords[i - 1],
        recognized: null,
        status: 'DELETION',
      });
      i--;
    }
  }
  aligned.reverse();

  let correctCount = 0;
  let suspectedSubstitutionCount = 0;
  let suspectedDeletionCount = 0;
  let suspectedRepetitionCount = 0;
  let unclearCount = 0;

  for (const tok of aligned) {
    if (tok.status === 'CORRECT') correctCount++;
    else if (tok.status === 'SUBSTITUTION') suspectedSubstitutionCount++;
    else if (tok.status === 'DELETION') suspectedDeletionCount++;
    else if (tok.status === 'REPETITION') suspectedRepetitionCount++;
    else unclearCount++;
  }

  return {
    aligned,
    correctCount,
    suspectedSubstitutionCount,
    suspectedDeletionCount,
    suspectedRepetitionCount,
    unclearCount,
  };
}

function charSimilarity(a: string, b: string): number {
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  const maxLen = Math.max(a.length, b.length);
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, k) => k);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return 1 - dp[b.length] / maxLen;
}

export interface MutashabihatPair {
  id: string;
  surahA: number;
  ayahA: number;
  surahNameA: string;
  textA: string;
  surahB: number;
  ayahB: number;
  surahNameB: string;
  textB: string;
  sharedWords: string[];
  similarityPct: number;
  diffIndicesA: number[];
  diffIndicesB: number[];
}

/**
 * Computes REAL Mutashabihat pairs directly from the bundled 6,236-ayah Hafs Quran JSON.
 * Finds ayahs sharing identical openings (first 4+ normalized words) or high token overlap
 * with subtle differences — zero fabricated Quranic text.
 */
export function discoverMutashabihatPairs(
  quran: QuranBundle,
  maxPairs: number = 60,
  surahFilter: number = 0
): MutashabihatPair[] {
  const byPrefix = new Map<
    string,
    Array<{
      surah: number;
      name: string;
      ayah: number;
      text: string;
      normTokens: Array<{ norm: string; dispIdx: number }>;
      normWords: string[];
    }>
  >();

  const BISMILLAH_NORM = 'بسم الله الرحمن الرحيم';
  for (const s of quran.surahs) {
    for (const a of s.ayahs) {
      let dispWords = a.t.replace(/^\uFEFF/, '').trim().split(/\s+/).filter(Boolean);
      if (
        s.n !== 1 &&
        a.n === 1 &&
        dispWords.length >= 4 &&
        normalizeArabicForMatch(dispWords.slice(0, 4).join(' ')) === BISMILLAH_NORM
      ) {
        dispWords = dispWords.slice(4);
      }

      const normTokens: Array<{ norm: string; dispIdx: number }> = [];
      for (let idx = 0; idx < dispWords.length; idx++) {
        const norm = normalizeArabicForMatch(dispWords[idx]);
        if (norm) {
          normTokens.push({ norm, dispIdx: idx });
        }
      }
      const normWords = normTokens.map((t) => t.norm);
      if (normWords.length < 4) continue;

      const prefix = normWords.slice(0, 4).join(' ');
      const list = byPrefix.get(prefix) ?? [];
      list.push({
        surah: s.n,
        name: s.name,
        ayah: a.n,
        text: dispWords.join(' '),
        normTokens,
        normWords,
      });
      byPrefix.set(prefix, list);
    }
  }

  const pairs: MutashabihatPair[] = [];
  for (const [prefix, list] of byPrefix.entries()) {
    if (list.length < 2) continue;
    for (let i = 0; i < list.length && pairs.length < maxPairs * 3; i++) {
      for (let j = i + 1; j < list.length && pairs.length < maxPairs * 3; j++) {
        const A = list[i];
        const B = list[j];
        // Keep only pairs with at least 1 differing word so the user can spot the difference
        const setA = new Set(A.normWords);
        const setB = new Set(B.normWords);
        const diffIndicesA = A.normTokens
          .filter((t) => !setB.has(t.norm))
          .map((t) => t.dispIdx);
        const diffIndicesB = B.normTokens
          .filter((t) => !setA.has(t.norm))
          .map((t) => t.dispIdx);

        if (diffIndicesA.length === 0 && diffIndicesB.length === 0) continue;
        if (surahFilter > 0 && A.surah !== surahFilter && B.surah !== surahFilter) continue;

        const unionSize = new Set([...A.normWords, ...B.normWords]).size;
        const interSize = [...setA].filter((w) => setB.has(w)).length;
        const sim = Math.round((interSize / Math.max(1, unionSize)) * 100);
        if (sim < 40) continue;

        pairs.push({
          id: `${A.surah}:${A.ayah}__${B.surah}:${B.ayah}`,
          surahA: A.surah,
          ayahA: A.ayah,
          surahNameA: A.name,
          textA: A.text,
          surahB: B.surah,
          ayahB: B.ayah,
          surahNameB: B.name,
          textB: B.text,
          sharedWords: prefix.split(' '),
          similarityPct: sim,
          diffIndicesA,
          diffIndicesB,
        });
      }
    }
  }

  return pairs
    .sort((a, b) => b.similarityPct - a.similarityPct)
    .slice(0, maxPairs);
}
