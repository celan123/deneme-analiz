import { ONLY_ASSIGNED_EXAMS } from './sinavErisimi';

export const WIZARD_GRADES = [5, 6, 7, 8] as const;
export const TOTAL_WEEKS = 36;

export type WizardMode = 'CUSTOM' | 'SINGLE_SUBJECT' | 'LGS';
export type WizardAccess = 'CLASSES' | 'CLASSES_AND_GUESTS' | 'PUBLIC';
export type WizardStep =
  | 'GRADE'
  | 'MODE'
  | 'CURRICULUM'
  | 'COUNTS'
  | 'ACCESS'
  | 'NAME'
  | 'REVIEW';

export const WIZARD_STEPS: { id: WizardStep; label: string }[] = [
  { id: 'GRADE', label: 'Sınıf' },
  { id: 'MODE', label: 'Sınav modu' },
  { id: 'CURRICULUM', label: 'Müfredat' },
  { id: 'COUNTS', label: 'Soru sayıları' },
  { id: 'ACCESS', label: 'Süre ve katılım' },
  { id: 'NAME', label: 'Sınav adı' },
  { id: 'REVIEW', label: 'Soru onayı' },
];

export interface WizardItem {
  questionId: string;
  subject: string;
  approved: boolean;
  /** Reddedilen bir sorunun yerine geldiyse true */
  replaced: boolean;
}

export interface ExamWizardDraft {
  step: WizardStep;
  grade: number;
  mode: WizardMode;
  singleSubject: string;
  startWeek: number;
  endWeek: number;
  excludedOutcomes: Record<string, string[]>;
  counts: Record<string, number>;
  durationMinutes: number;
  penalty: number;
  scheduled: boolean;
  startsAt: string;
  endsAt: string;
  /** Ödev: sınav yerine, son teslime kadar açık kalır (bkz. utils/odev.ts) */
  odev: boolean;
  /** Ödev yayınlanınca açılır; false ise odevAcilis geçerlidir */
  odevHemen: boolean;
  odevAcilis: string;
  odevTeslim: string;
  access: WizardAccess;
  classIds: string[];
  title: string;
  titleEdited: boolean;
  items: WizardItem[];
  /** items hangi seçimle getirildi; seçim değişirse sorular yeniden çekilir */
  itemsKey: string;
  rejectedIds: string[];
  savedAt: number;
}

// Anahtarlar havuzdaki ders adlarıyla (question_pool.subject) birebir aynı olmalı;
// sorular bu adla çekilir. Sıra, LGS kitapçığındaki ders sırasıdır.
const LGS_QUOTAS: [subject: string, count: number][] = [
  ['Türkçe', 20],
  ['T.C. İnkılap Tarihi ve Atatürkçülük', 10],
  ['Sosyal Bilgiler', 10],
  ['Din Kültürü ve Ahlak Bilgisi', 10],
  ['İngilizce', 10],
  ['Matematik', 20],
  ['Fen Bilimleri', 20],
];
const SUBJECT_ORDER = LGS_QUOTAS.map(([subject]) => subject);

/** LGS soru dağılımı; 5–7. sınıfta İnkılap Tarihi'nin yerini Sosyal Bilgiler alır. */
export function lgsQuotas(grade: number): Record<string, number> {
  const absent =
    grade === 8 ? 'Sosyal Bilgiler' : 'T.C. İnkılap Tarihi ve Atatürkçülük';
  return Object.fromEntries(
    LGS_QUOTAS.filter(([subject]) => subject !== absent)
  );
}

export function sortSubjects(subjects: string[]): string[] {
  const rank = (s: string) => {
    const i = SUBJECT_ORDER.indexOf(s);
    return i === -1 ? SUBJECT_ORDER.length : i;
  };
  return [...subjects].sort(
    (a, b) => rank(a) - rank(b) || a.localeCompare(b, 'tr')
  );
}

export interface MonthSegment {
  label: string;
  shortLabel: string;
  startWeek: number;
  endWeek: number;
  /** Eylül ve Haziran 2 hafta (0.5), diğerleri 4 hafta (1) */
  weight: number;
  /** Date.getMonth() değeri */
  month: number;
}

export const ACADEMIC_MONTHS: MonthSegment[] = [
  { label: 'Eylül', shortLabel: 'Eyl', startWeek: 1, endWeek: 2, weight: 0.5, month: 8 },
  { label: 'Ekim', shortLabel: 'Eki', startWeek: 3, endWeek: 6, weight: 1, month: 9 },
  { label: 'Kasım', shortLabel: 'Kas', startWeek: 7, endWeek: 10, weight: 1, month: 10 },
  { label: 'Aralık', shortLabel: 'Ara', startWeek: 11, endWeek: 14, weight: 1, month: 11 },
  { label: 'Ocak', shortLabel: 'Oca', startWeek: 15, endWeek: 18, weight: 1, month: 0 },
  { label: 'Şubat', shortLabel: 'Şub', startWeek: 19, endWeek: 22, weight: 1, month: 1 },
  { label: 'Mart', shortLabel: 'Mar', startWeek: 23, endWeek: 26, weight: 1, month: 2 },
  { label: 'Nisan', shortLabel: 'Nis', startWeek: 27, endWeek: 30, weight: 1, month: 3 },
  { label: 'Mayıs', shortLabel: 'May', startWeek: 31, endWeek: 34, weight: 1, month: 4 },
  { label: 'Haziran', shortLabel: 'Haz', startWeek: 35, endWeek: 36, weight: 0.5, month: 5 },
];

export function getMonthForWeek(week: number): MonthSegment {
  return (
    ACADEMIC_MONTHS.find((m) => week >= m.startWeek && week <= m.endWeek) ??
    ACADEMIC_MONTHS[0]
  );
}

/** Bugünün yaklaşık eğitim haftası (çizelgedeki ay dağılımına göre). */
export function currentAcademicWeek(now: Date = new Date()): number {
  const segment = ACADEMIC_MONTHS.find((m) => m.month === now.getMonth());
  if (!segment) return TOTAL_WEEKS; // Temmuz–Ağustos: yıl bitti
  // Eylülde okul ayın ortasında açılır
  const day = segment.month === 8 ? now.getDate() - 14 : now.getDate() - 1;
  const offset = Math.max(0, Math.floor(day / 7));
  return Math.min(segment.endWeek, segment.startWeek + offset);
}

export function createWizardDraft(): ExamWizardDraft {
  return {
    step: 'GRADE',
    grade: 5,
    mode: 'CUSTOM',
    singleSubject: '',
    startWeek: 1,
    endWeek: currentAcademicWeek(),
    excludedOutcomes: {},
    counts: {},
    durationMinutes: 40,
    penalty: 0.333,
    scheduled: true,
    startsAt: '',
    endsAt: '',
    odev: false,
    odevHemen: true,
    odevAcilis: '',
    odevTeslim: '',
    access: 'CLASSES',
    classIds: [],
    title: '',
    titleEdited: false,
    items: [],
    itemsKey: '',
    rejectedIds: [],
    savedAt: 0,
  };
}

/** Soruları belirleyen seçimlerin özeti; değişirse sorular yeniden getirilir. */
export function selectionKey(
  draft: ExamWizardDraft,
  subjects: string[]
): string {
  return JSON.stringify([
    draft.grade,
    draft.startWeek,
    draft.endWeek,
    subjects.map((s) => [
      s,
      draft.counts[s] ?? 0,
      [...(draft.excludedOutcomes[s] ?? [])].sort(),
    ]),
  ]);
}

export function suggestExamTitle(draft: ExamWizardDraft): string {
  // Ödevin adında son teslim günü yazar
  const gun = draft.odev
    ? draft.odevTeslim
    : draft.scheduled
      ? draft.startsAt
      : '';
  const date = gun ? new Date(gun) : new Date();
  const dateLabel = date.toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
  });
  if (draft.odev) {
    const ders =
      draft.mode === 'SINGLE_SUBJECT'
        ? `${draft.singleSubject} `
        : draft.mode === 'LGS' && draft.grade === 8
          ? 'LGS '
          : '';
    return `${draft.grade}. Sınıf ${ders}Ödevi – ${dateLabel}`;
  }
  const kind =
    draft.mode === 'SINGLE_SUBJECT'
      ? `${draft.singleSubject} Taraması`
      : draft.mode === 'LGS' && draft.grade === 8
        ? 'LGS Denemesi'
        : 'Genel Deneme';
  return `${draft.grade}. Sınıf ${kind} – ${dateLabel}`;
}

// ---------------------------------------------------------------------------
// Taslak: sayfa yenilense de öğretmen kaldığı adımdan devam eder
// ---------------------------------------------------------------------------
const DRAFT_PREFIX = 'arma_sinav_taslagi_v1_';
const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function loadWizardDraft(teacherId: string): ExamWizardDraft | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_PREFIX + teacherId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ExamWizardDraft>;
    if (
      !parsed.savedAt ||
      Date.now() - parsed.savedAt > DRAFT_MAX_AGE_MS ||
      !WIZARD_STEPS.some((s) => s.id === parsed.step)
    ) {
      return null;
    }
    const draft = { ...createWizardDraft(), ...parsed };
    // "Herkese açık" seçiliyken yarım kalan taslak: önce sınıf seçilsin
    // (ödevde sınıf zaten seçilmiştir)
    if (ONLY_ASSIGNED_EXAMS && draft.access === 'PUBLIC') {
      draft.access = 'CLASSES';
      if (!draft.odev && (draft.step === 'NAME' || draft.step === 'REVIEW')) {
        draft.step = 'ACCESS';
      }
    }
    return draft;
  } catch {
    return null;
  }
}

export function saveWizardDraft(teacherId: string, draft: ExamWizardDraft): void {
  try {
    window.localStorage.setItem(
      DRAFT_PREFIX + teacherId,
      JSON.stringify({ ...draft, savedAt: Date.now() })
    );
  } catch {
    // Depolama kapalıysa sihirbaz yine çalışır, yalnızca taslak saklanmaz
  }
}

export function clearWizardDraft(teacherId: string): void {
  try {
    window.localStorage.removeItem(DRAFT_PREFIX + teacherId);
  } catch {
    // Sessiz geç
  }
}
