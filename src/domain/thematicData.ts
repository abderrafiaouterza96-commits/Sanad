/**
 * SANAD v1.8 — Educational Thematic Understanding & Mind Map Data
 * Implements Sections 3.2, 3.3, 4.1, and 4.2.
 *
 * Strictly separated from Quranic text and Tafsir Al-Muyassar per Section 3.2:
 * These thematic divisions are educational aids (اجتهاد تعليمي) and are NEVER
 * presented as definitive canonical boundaries or Quranic text.
 */

import { type QuranSurah } from './quranData';

export interface ThematicUnit {
  titleAr: string;
  startAyah: number;
  endAyah: number;
  summaryAr: string;
  keywordsAr: string[];
}

export interface SurahThematicMeta {
  purposeAr: string;
  units: ThematicUnit[];
}

/**
 * Curated educational thematic outlines for core memorization Surahs
 * (Al-Fatiha, opening of Al-Baqarah, Juz Tabarak highlights, and Juz Amma 78–114).
 */
const CURATED_THEMES: Record<number, SurahThematicMeta> = {
  1: {
    purposeAr: 'تأسيس أصول الدين الثلاثة: توحيد الله، والبعث والجزاء، والعبودية وطلب الهداية إلى الصراط المستقيم.',
    units: [
      { titleAr: 'الثناء والتمجيد لله وإثبات الجزاء', startAyah: 1, endAyah: 4, summaryAr: 'افتتاح بالبسملة والحمد وإظهار رحمة الله وملكه ليوم الدين.', keywordsAr: ['الحمد', 'الرحمن', 'يوم الدين'] },
      { titleAr: 'إفراد العبادة والاستعانة وطلب الهداية', startAyah: 5, endAyah: 7, summaryAr: 'إقرار العبودية لله وحده والدعاء بسلوك طريق المنعم عليهم.', keywordsAr: ['نعبد', 'نستعين', 'الصراط المستقيم'] },
    ],
  },
  2: {
    purposeAr: 'تأسيس الأمة المسلمة عقيدةً وتشريعاً وإبراز معيار الاستخلاف والاستسلام لأمر الله.',
    units: [
      { titleAr: 'المتقون وصفاتهم', startAyah: 1, endAyah: 5, summaryAr: 'بيان أن القرآن هدى للمتقين الذين يؤمنون بالغيب ويقيمون الصلاة وينفقون.', keywordsAr: ['المتقين', 'الغيب', 'المفلحون'] },
      { titleAr: 'الكافرون والمنافقون', startAyah: 6, endAyah: 20, summaryAr: 'عرض أحوال الجاحدين والمترددين وتحذير من الخداع والنفاق.', keywordsAr: ['لا يؤمنون', 'يخادعون', 'النور'] },
      { titleAr: 'نداء التوحيد وتحدي القرآن', startAyah: 21, endAyah: 29, summaryAr: 'أول نداء للناس بعبادة الخالق وإثبات صدق الرسالة والبعث.', keywordsAr: ['اعبدوا ربكم', 'بسورة مثله', 'الخلق'] },
    ],
  },
  67: {
    purposeAr: 'تعظيم ملك الله وقدرته الباهرة في الخلق لتثبيت الإيمان بالبعث والجزاء.',
    units: [
      { titleAr: 'تمام الملك وإحكام خلق السماوات', startAyah: 1, endAyah: 5, summaryAr: 'بيان الحكمة من خلق الموت والحياة والكمال المطلق في صنع الله.', keywordsAr: ['الملك', 'أحسن عملا', 'فطور'] },
      { titleAr: 'عاقبة الكافرين ورحمة المؤمنين', startAyah: 6, endAyah: 14, summaryAr: 'موازنة بين اعتراف أهل النار ونجاة من يخشى ربه بالغيب.', keywordsAr: ['جهنم', 'الغيب', 'اللطيف الخبير'] },
      { titleAr: 'دلائل القدرة في الأرض والرزق', startAyah: 15, endAyah: 30, summaryAr: 'تذكير بالنعم والقدرة على الرزق والبعث والمساءلة.', keywordsAr: ['ذلولاً', 'الطير', 'ماء معين'] },
    ],
  },
  78: {
    purposeAr: 'إثبات حقيقة البعث واليوم الآخر بأدلة القدرة في الكون وعرض جزاء الفريقين.',
    units: [
      { titleAr: 'التساؤل عن النبأ العظيم وأدلة الكون', startAyah: 1, endAyah: 16, summaryAr: 'الرد على تساؤلات المنكرين بآيات الأرض والجبال والنوم والليل والنهار والمطر.', keywordsAr: ['النبأ العظيم', 'مهاداً', 'المعصرات'] },
      { titleAr: 'مشاهد يوم الفصل وجزاء الطاغين', startAyah: 17, endAyah: 30, summaryAr: 'تصوير قيام الساعة وتفاصيل ما ينتظر المكذبين بآيات الله.', keywordsAr: ['يوم الفصل', 'سراباً', 'مرصاداً'] },
      { titleAr: 'نعيم المتقين ومشهد الحساب الأخير', startAyah: 31, endAyah: 40, summaryAr: 'البشارة بفوز المتقين وتنبيه الغافل قبل أن يقول: يا ليتني كنت تراباً.', keywordsAr: ['مفازاً', 'الصواب', 'يوم ينظر المرء'] },
    ],
  },
  87: {
    purposeAr: 'تنزيه الله وتذكير النبي والمؤمنين بأثر الوحي والفلاح بالتزكية وتقديم الآخرة.',
    units: [
      { titleAr: 'التسبيح ومظاهر الخلق والتقدير', startAyah: 1, endAyah: 5, summaryAr: 'الأمر بالتسبيح واستحضار قدرة الله في الإنبات والخلق.', keywordsAr: ['سبح', 'فقدّر فهدى', 'غثاء'] },
      { titleAr: 'تيسير الوحي والتذكير', startAyah: 6, endAyah: 13, summaryAr: 'وعد بتثبيت الحفظ وبقاء التذكر لمن يخشى الله.', keywordsAr: ['سنقرئك', 'فذكّر', 'يخشى'] },
      { titleAr: 'طريق الفلاح وإيثار الآخرة', startAyah: 14, endAyah: 19, summaryAr: 'حصر الفلاح في التزكي وذكر الله وإقامة الصلاة.', keywordsAr: ['تزكى', 'الآخرة', 'الصحف الأولى'] },
    ],
  },
  93: {
    purposeAr: 'مواساة النبي ﷺ وتثبيت قلبه بذكر نعم الله السابقة وأمره بالإحسان والشكر.',
    units: [
      { titleAr: 'القسم والبشارة بعدم الترك', startAyah: 1, endAyah: 5, summaryAr: 'تطمين النبي ﷺ بأن الآخرة خير له من الأولى وأن ربه سيعطيه فيرضى.', keywordsAr: ['الضحى', 'ما ودعك', 'فترضى'] },
      { titleAr: 'التذكير بالنعم والواجبات المقابلة', startAyah: 6, endAyah: 11, summaryAr: 'ربط نعمة الإيواء والهداية والغنى بإكرام اليتيم والرحمة بالسائل والتحدث بالنعمة.', keywordsAr: ['يتيماً', 'ضالاً فهدى', 'فحدّث'] },
    ],
  },
  94: {
    purposeAr: 'تذكير النبي ﷺ بمنة الانشراح وتيسير الأمور مع غرس الأمل في الفرج بعد العسر.',
    units: [
      { titleAr: 'منن الله على رسوله ﷺ', startAyah: 1, endAyah: 4, summaryAr: 'شرح الصدر ورفع الوزر وإعلاء الذكر.', keywordsAr: ['نشرح', 'وزرك', 'ذكرك'] },
      { titleAr: 'سنة الفرج ودوام الطاعة', startAyah: 5, endAyah: 8, summaryAr: 'تأكيد معية اليسر للعسر والحث على مواصلة العبادة والرغبة إلى الله.', keywordsAr: ['مع العسر يسراً', 'فانصب', 'فارغب'] },
    ],
  },
  103: {
    purposeAr: 'بيان ميزان النجاة والخسران في حياة الإنسان كلها في أربع خصال جامعة.',
    units: [
      { titleAr: 'القسم وحكم الخسران والاستثناء', startAyah: 1, endAyah: 3, summaryAr: 'الإنسان في خسر إلا من جمع الإيمان والعمل الصالح والتواصي بالحق والصبر.', keywordsAr: ['العصر', 'لفي خسر', 'بالحق وبالصبر'] },
    ],
  },
  112: {
    purposeAr: 'إخلاص التوحيد وتنزيه الله عن الشبيه والوالد والولد والكفء.',
    units: [
      { titleAr: 'تقرير الوحدانية والصمدية', startAyah: 1, endAyah: 4, summaryAr: 'بيان صفات الكمال والتفرد المطلق لله جل جلاله.', keywordsAr: ['أحد', 'الصمد', 'كفواً أحد'] },
    ],
  },
  113: {
    purposeAr: 'الاعتصام برب الفلق من الشرور الظاهرة والخفية والحسد.',
    units: [
      { titleAr: 'الاستعاذة من الشرور الخارجية', startAyah: 1, endAyah: 5, summaryAr: 'التحصن بالله من شر المخلوقات وظلمة الليل والسحر والحسد.', keywordsAr: ['الفلق', 'غاسق', 'حاسد'] },
    ],
  },
  114: {
    purposeAr: 'الاعتصام برب الناس وملكهم وإلههم من شر الوسوسة الخفية في الصدور.',
    units: [
      { titleAr: 'الاستعاذة بالربوبية والملك والألوهية', startAyah: 1, endAyah: 6, summaryAr: 'اللجوء إلى الله من وسواس الخناس من الجنة والناس.', keywordsAr: ['رب الناس', 'الوسواس الخناس', 'الصدور'] },
    ],
  },
};

export function getSurahThematicMeta(surah: QuranSurah): SurahThematicMeta {
  const curated = CURATED_THEMES[surah.n];
  if (curated) return curated;

  const total = surah.ayahs.length;
  const purposeAr = `فهم سورة ${surah.name} (${surah.type === 'Meccan' ? 'مكية' : 'مدنية'} · ${total} آية) عبر التدرج في معاني آياتها بالتفسير الميسّر وربط بداياتها بخواتيمها.`;

  // Build balanced educational structural blocks (never presented as canonical boundaries)
  const chunkSize = total <= 10 ? total : total <= 30 ? 10 : Math.ceil(total / 4);
  const units: ThematicUnit[] = [];
  for (let start = 1; start <= total; start += chunkSize) {
    const end = Math.min(total, start + chunkSize - 1);
    const sampleWords = (surah.ayahs[start - 1]?.t ?? '')
      .replace(/^\uFEFF/, '')
      .trim()
      .split(/\s+/)
      .filter((w) => w.length >= 3)
      .slice(0, 3);
    units.push({
      titleAr: units.length === 0 ? 'مقطع استهلالي' : end === total ? 'مقطع ختامي' : `مقطع تعليمي ${units.length + 1}`,
      startAyah: start,
      endAyah: end,
      summaryAr: `وحدة تعليمية تنظيمية تغطي الآيات من ${start} إلى ${end} للمساعدة على التجزئة والتجميع الذهني.`,
      keywordsAr: sampleWords,
    });
  }
  return { purposeAr, units };
}

export function findThematicUnitForAyah(
  meta: SurahThematicMeta,
  ayahNum: number
): ThematicUnit {
  return (
    meta.units.find((u) => ayahNum >= u.startAyah && ayahNum <= u.endAyah) ??
    meta.units[0]
  );
}
