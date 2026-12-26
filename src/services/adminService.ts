import { generateExamCode } from '../utils/codeGenerator';
import {
  inferGradeFromOutcomeCode,
  type PoolCheckRow,
  type PoolUnitRef,
} from '../utils/questionValidator';
import { supabase } from '../lib/supabase';
import { tumSayfalar } from '../lib/tumSayfalar';
import type { UserProfile, UserRole } from '../types/auth';
import type {
  AgentQuestionInput,
  Exam,
  ExamScope,
  ExamStatus,
  PoolQuestion,
  ValidOption,
} from '../types/exam';
import {
  okullarOnce,
  varsayilanSinifOnce,
  type KurumOzeti,
  type OgrenciSinifi,
} from '../utils/ogrenciSiniflari';

const VALID_OPTIONS: ValidOption[] = ['A', 'B', 'C', 'D', 'E'];

type AgentQuestionWithWeek = AgentQuestionInput & {
  mufredatHaftasi?: number | string | null;
  curriculum_week?: number | string | null;
};

type PoolQuestionWithWeek = PoolQuestion & {
  curriculum_week?: number | null;
};

/**
 * Kopya kontrolü için yalnızca verilen ünitelerin (ders + sınıf + ünite)
 * havuz sorularını okur; havuzun tamamı hiçbir zaman indirilmez.
 * Bir ünite 1000 sorudan fazlaysa sayfa sayfa çeker.
 */
export async function fetchUnitPoolRows(
  units: PoolUnitRef[]
): Promise<PoolCheckRow[]> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  const rows: PoolCheckRow[] = [];
  const pageSize = 1000;
  for (const ref of units) {
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await supabase
        .from('question_pool')
        .select('id, subject, grade, unit, question_text, options, archived_at')
        .eq('subject', ref.subject)
        .eq('grade', ref.grade)
        .eq('unit', ref.unit)
        .order('id', { ascending: true })
        .range(from, from + pageSize - 1);

      if (error) throw error;
      rows.push(...((data ?? []) as PoolCheckRow[]));
      if (!data || data.length < pageSize) break;
    }
  }
  return rows;
}

// Hem sayı (9) hem de soru üretim promptundaki yazı biçimini ("9. Hafta") kabul eder.
export function parseCurriculumWeek(value: unknown): number {
  const num =
    typeof value === 'number'
      ? value
      : Number(String(value ?? '').match(/\d+/)?.[0] ?? NaN);
  if (Number.isFinite(num) && num >= 1 && num <= 36) {
    return Math.round(num);
  }
  return 1;
}

// ============================================================================
// 1. MERKEZİ SORU HAVUZU İŞLEMLERİ
// ============================================================================

// Supabase API'si tek istekte en çok 1000 satır döndürür; fazlası sessizce kesilir.
// Havuzun TAMAMI hiçbir zaman istemciye indirilmez: sayılar havuz_ozeti()
// fonksiyonundan gelir, listeler ünite ünite çekilir.
const PAGE_SIZE = 1000;

/** Sınıf × ders × ünite başına aktif / arşiv soru sayısı (veritabanında sayılır). */
export interface PoolSummaryRow {
  grade: number | null;
  subject: string;
  unit: string | null;
  aktif: number;
  arsiv: number;
}

export async function fetchPoolSummary(): Promise<PoolSummaryRow[]> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { data, error } = await supabase.rpc('havuz_ozeti');
  if (error) throw error;
  return (data ?? []) as PoolSummaryRow[];
}

/** Sınıf × ders × ünite başına kontrol edilmiş aktif soru sayısı (veritabanında sayılır). */
export interface PoolCheckSummaryRow {
  grade: number | null;
  subject: string;
  unit: string | null;
  temiz: number;
  duzeltildi: number;
  itiraz: number;
}

export async function fetchPoolCheckSummary(): Promise<PoolCheckSummaryRow[]> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { data, error } = await supabase.rpc('havuz_kontrol_ozeti');
  if (error) throw error;
  return (data ?? []) as PoolCheckSummaryRow[];
}

/**
 * Tek bir ünitenin sorularını döndürür. Ünite başına 1000 sorunun altında
 * kalınacak olsa da güvence için sayfa sayfa okur.
 */
export async function fetchPoolUnitQuestions(params: {
  grade: number | null;
  subject: string;
  unit: string | null;
  includeArchived?: boolean;
}): Promise<PoolQuestion[]> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  const rows: PoolQuestion[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = supabase
      .from('question_pool')
      .select('*')
      .eq('subject', params.subject);
    query =
      params.grade == null
        ? query.is('grade', null)
        : query.eq('grade', params.grade);
    query =
      params.unit == null ? query.is('unit', null) : query.eq('unit', params.unit);
    if (!params.includeArchived) query = query.is('archived_at', null);

    const { data, error } = await query
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) throw error;
    rows.push(...((data ?? []) as PoolQuestion[]));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
}

export async function fetchPoolQuestionById(
  id: string
): Promise<PoolQuestion | null> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { data, error } = await supabase
    .from('question_pool')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return (data as PoolQuestion | null) ?? null;
}

/**
 * Soruyu arşivler ya da arşivden çıkarır. Soru SİLİNMEZ: silme, geçmiş sınavların
 * sorularını ve öğrenci cevaplarını da (CASCADE) siler.
 */
export async function setPoolQuestionArchived(
  id: string,
  archived: boolean
): Promise<PoolQuestion> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { data, error } = await supabase
    .from('question_pool')
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw error;
  return data as PoolQuestion;
}

/** Sınav sihirbazı için kazanım özeti (havuz indirilmeden). */
export interface WizardOutcomeRow {
  subject: string;
  outcome_code: string;
  outcome_title: string;
  min_week: number;
  soru_sayisi: number;
}

export async function fetchWizardOutcomeSummary(
  grades: number[]
): Promise<WizardOutcomeRow[]> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { data, error } = await supabase.rpc('sihirbaz_kazanim_ozeti', {
    p_grades: grades,
  });
  if (error) throw error;
  return (data ?? []) as WizardOutcomeRow[];
}

/** Bir ders için koşullara uyan rastgele soru kimliklerini veritabanında seçer. */
export async function pickWizardQuestionIds(params: {
  subject: string;
  count: number;
  grades: number[];
  startWeek: number;
  endWeek: number;
  allTopics: boolean;
  excludedOutcomeCodes: string[];
}): Promise<string[]> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { data, error } = await supabase.rpc('sihirbaz_soru_sec', {
    p_subject: params.subject,
    p_count: params.count,
    p_grades: params.grades,
    p_start_week: params.startWeek,
    p_end_week: params.endWeek,
    p_all_topics: params.allTopics,
    p_excluded: params.excludedOutcomeCodes,
  });
  if (error) throw error;
  return (data ?? []) as string[];
}

export async function importQuestionsToPool(
  agentQuestions: AgentQuestionInput[],
  createdBy?: string
): Promise<number> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  const batchPrefix = `pool-${Date.now()}`;
  const rows = agentQuestions.map((rawItem, idx) => {
    const item = rawItem as AgentQuestionWithWeek;
    const rawCorrect = String(item.dogruCevap ?? 'A')
      .trim()
      .toUpperCase() as ValidOption;
    const correctOption: ValidOption = VALID_OPTIONS.includes(rawCorrect)
      ? rawCorrect
      : 'A';

    const hasValidSvg =
      typeof item.svgKodu === 'string' && item.svgKodu.includes('<svg');

    const curriculumWeek = parseCurriculumWeek(
      item.mufredatHaftasi ?? item.curriculum_week
    );

    return {
      id: `${batchPrefix}-${idx + 1}`,
      subject: item.ders?.trim() || 'Genel',
      grade:
        typeof item.sinif === 'number'
          ? item.sinif
          : inferGradeFromOutcomeCode(item.kazanimKodu),
      unit: item.unite?.trim() || null,
      curriculum_week: curriculumWeek,
      outcome_code: item.kazanimKodu?.trim() || `KZN-${idx + 1}`,
      outcome_title: item.kazanimAdi?.trim() || 'Kazanım açıklaması girilmedi',
      difficulty: item.zorluk?.trim() || null,
      question_text: item.soruMetni?.trim() || '',
      options: item.secenekler ?? {},
      correct_option: correctOption,
      svg_code: hasValidSvg ? item.svgKodu : null,
      solution: item.cozum?.trim() || null,
      distractor_analysis: item.celdiriciAnalizi ?? null,
      created_by: createdBy ?? null,
    };
  });

  const { error } = await supabase.from('question_pool').insert(rows);
  if (error) throw error;
  return rows.length;
}

export async function updatePoolQuestion(
  id: string,
  updates: Partial<PoolQuestionWithWeek>
): Promise<PoolQuestion> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  const payload: Record<string, unknown> = {
    subject: updates.subject,
    grade: updates.grade,
    unit: updates.unit,
    outcome_code: updates.outcome_code,
    outcome_title: updates.outcome_title,
    difficulty: updates.difficulty,
    question_text: updates.question_text,
    correct_option: updates.correct_option,
    svg_code: updates.svg_code,
    solution: updates.solution,
    distractor_analysis: updates.distractor_analysis,
  };

  if (updates.curriculum_week !== undefined) {
    payload.curriculum_week = parseCurriculumWeek(updates.curriculum_week);
  }

  const { data, error } = await supabase
    .from('question_pool')
    .update(payload)
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw error;
  return data as PoolQuestion;
}

// ============================================================================
// 2. OTOMATİK SINAV SİHİRBAZI VE YAYIN YÖNETİMİ
// ============================================================================

export async function createExamFromPoolSelection(params: {
  title: string;
  examDate: string;
  wrongPenaltyRatio: number;
  examScope: ExamScope;
  allowGuests: boolean;
  status: ExamStatus;
  showSolutionsAfterFinish: boolean;
  durationMinutes: number;
  questionIds: string[];
  ownerId?: string;
  startsAt?: string | null;
  endsAt?: string | null;
}): Promise<string> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  if (params.questionIds.length === 0) {
    throw new Error('Sınav oluşturmak için en az 1 soru seçilmelidir.');
  }

  const examId = `exam-${Date.now()}`;

  // Seçilen sorulardan sınıf seviyesini otomatik algıla
  const { data: gradeRows } = await supabase
    .from('question_pool')
    .select('grade')
    .in('id', params.questionIds)
    .not('grade', 'is', null)
    .limit(1);

  const inferredGrade = gradeRows?.[0]?.grade ?? null;

  let inserted = false;
  for (let attempt = 0; attempt < 8; attempt++) {
    const examCode = generateExamCode(attempt >= 5);
    const { error: examError } = await supabase.from('exams').insert({
      starts_at: params.startsAt ?? null,
      ends_at: params.endsAt ?? null,
      id: examId,
      title: params.title.trim(),
      exam_date: params.examDate,
      wrong_penalty_ratio: params.wrongPenaltyRatio,
      exam_scope: params.examScope,
      allow_guests: params.allowGuests,
      status: params.status,
      show_solutions_after_finish: params.showSolutionsAfterFinish,
      duration_minutes: params.durationMinutes,
      owner_id: params.ownerId ?? null,
      grade: inferredGrade,
      exam_code: examCode,
    });

    if (!examError) {
      inserted = true;
      break;
    }
    if (examError.code !== '23505') throw examError;
  }

  if (!inserted) {
    throw new Error('Benzersiz sınav kodu üretilemedi.');
  }

  const linkRows = params.questionIds.map((qId, idx) => ({
    exam_id: examId,
    question_id: qId,
    question_number: idx + 1,
  }));

  const { error: linkError } = await supabase
    .from('exam_questions')
    .insert(linkRows);

  if (linkError) {
    await supabase.from('exams').delete().eq('id', examId);
    throw linkError;
  }

  return examId;
}

export async function updateExamSettings(
  examId: string,
  updates: Partial<
    Pick<
      Exam,
      | 'title'
      | 'status'
      | 'allow_guests'
      | 'show_solutions_after_finish'
      | 'exam_scope'
      | 'starts_at'
      | 'ends_at'
    >
  >
): Promise<void> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { error } = await supabase
    .from('exams')
    .update(updates)
    .eq('id', examId);

  if (error) throw error;
}

export async function deleteExam(examId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { error } = await supabase.from('exams').delete().eq('id', examId);
  if (error) throw error;
}

// ============================================================================
// 3. KULLANICI VE ROL YÖNETİMİ
// ============================================================================

/** Yönetici listesindeki kişi: okulu ve şubesi sınıflarından gelir. */
export interface KullaniciKaydi extends UserProfile {
  /** Öğrencinin sınıfları; ilki varsayılan okulu ve şubesi */
  siniflar: OgrenciSinifi[];
  /** Öğretmenin kurumları, resmî okul önce */
  kurumlar: KurumOzeti[];
}

const tekKurum = (school: unknown): KurumOzeti | null =>
  ((Array.isArray(school) ? school[0] : school) as KurumOzeti | null) ?? null;

export async function fetchAllProfiles(): Promise<KullaniciKaydi[]> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  const client = supabase;
  // Öğrencilerle birlikte kullanıcı sayısı 1000'i aşar; sayfa sayfa okunur.
  const [profiller, siniflar, uyelikler, baglar] = await Promise.all([
    tumSayfalar((from, to) =>
      client
        .from('profiles')
        .select('id, full_name, role, school_name, grade, classroom')
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to)
    ),
    tumSayfalar((from, to) =>
      client
        .from('classrooms')
        .select('id, name, teacher_id, school:schools(id, ad, tur, ilce)')
        .order('id', { ascending: true })
        .range(from, to)
    ),
    tumSayfalar((from, to) =>
      client
        .from('classroom_members')
        .select('classroom_id, student_id, joined_at')
        .order('classroom_id', { ascending: true })
        .order('student_id', { ascending: true })
        .range(from, to)
    ),
    tumSayfalar((from, to) =>
      client
        .from('teacher_schools')
        .select('teacher_id, created_at, school:schools(id, ad, tur, ilce)')
        .order('created_at', { ascending: true })
        .order('teacher_id', { ascending: true })
        .order('school_id', { ascending: true })
        .range(from, to)
    ),
  ]);

  const kurumlar = new Map<string, KurumOzeti[]>();
  for (const b of baglar) {
    const kurum = tekKurum(b.school);
    if (!kurum) continue;
    kurumlar.set(b.teacher_id, [...(kurumlar.get(b.teacher_id) ?? []), kurum]);
  }
  for (const liste of kurumlar.values()) liste.sort(okullarOnce);

  // Kurumu seçilmemiş sınıf, öğretmeninin kurumuna sayılır
  const sinifBilgisi = new Map(
    siniflar.map((s) => [
      s.id as string,
      {
        ad: s.name as string,
        kurum: tekKurum(s.school) ?? kurumlar.get(s.teacher_id)?.[0] ?? null,
      },
    ])
  );

  const ogrenciSiniflari = new Map<string, OgrenciSinifi[]>();
  for (const u of uyelikler) {
    const sinif = sinifBilgisi.get(u.classroom_id);
    if (!sinif) continue;
    ogrenciSiniflari.set(u.student_id, [
      ...(ogrenciSiniflari.get(u.student_id) ?? []),
      { classroom_id: u.classroom_id, joined_at: u.joined_at, ...sinif },
    ]);
  }

  return (profiller as UserProfile[]).map((p) => ({
    ...p,
    siniflar: varsayilanSinifOnce(ogrenciSiniflari.get(p.id) ?? []),
    kurumlar: kurumlar.get(p.id) ?? [],
  }));
}

export async function updateUserRole(
  userId: string,
  role: UserRole
): Promise<void> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  // Yetki ya da oturum yoksa güncelleme hata vermeden 0 satır döner;
  // single() bunu da hata sayar
  const { error } = await supabase
    .from('profiles')
    .update({ role })
    .eq('id', userId)
    .select('id')
    .single();

  if (error) throw error;
}