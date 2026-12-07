import { supabase } from '../lib/supabase';
import type { PoolQuestion } from '../types/exam';

export type ReviewDecision = 'APPROVE' | 'REJECT';

export type ReviewablePoolQuestion = PoolQuestion & {
  curriculum_week?: number | null;
  review_status?: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
  approve_count?: number | null;
  reject_count?: number | null;
};

export async function fetchAvailablePoolSubjects(): Promise<string[]> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  // Ders listesi havuz özetinden çıkar (satır indirmeden, 1000 sınırından bağımsız)
  const { data, error } = await supabase.rpc('havuz_ozeti');
  if (error) throw error;

  const set = new Set<string>();
  ((data ?? []) as { subject?: string | null; aktif?: number }[]).forEach(
    (row) => {
      if (row.subject?.trim() && (row.aktif ?? 0) > 0) set.add(row.subject.trim());
    }
  );

  return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr'));
}

export async function updateReviewerSubject(
  userId: string,
  subject: string
): Promise<void> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  const { error } = await supabase
    .from('profiles')
    .update({ subject })
    .eq('id', userId);

  if (error) throw error;
}

export interface ReviewQueueUnit {
  /** Sınıf; sınıfı girilmemiş sorular için null */
  grade: number | null;
  /** Ünite adı; ünitesi boş sorular için '' */
  unit: string;
  kalan: number;
}

/**
 * İnceleme süzgeci.
 * grade: null = tüm sınıflar, 0 = sınıfı girilmemiş sorular.
 * unit:  null = tüm üniteler, '' = ünitesi boş sorular.
 */
export interface ReviewFilter {
  grade: number | null;
  unit: string | null;
}

export const ALL_REVIEW_FILTER: ReviewFilter = { grade: null, unit: null };

export interface ReviewQueue {
  /** Sıradaki parti (en az oy almıştan başlayarak) */
  questions: ReviewablePoolQuestion[];
  /** Öğretmenin tüm derslerdeki toplam incelemesi */
  reviewedCount: number;
  /** Bu derste öğretmenin henüz oylamadığı aktif soru sayısı */
  remainingTotal: number;
  units: ReviewQueueUnit[];
}

export const REVIEW_BATCH_SIZE = 100;

/**
 * Oturumdaki öğretmenin bu derste henüz oylamadığı soruları partiler hâlinde getirir.
 * Seçim veritabanında yapılır (incelenecek_sorular); ders 1000 soruyu aşsa da eksik okumaz.
 */
export async function fetchUnreviewedQuestions(
  subject: string,
  filter: ReviewFilter = ALL_REVIEW_FILTER
): Promise<ReviewQueue> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  const { data, error } = await supabase.rpc('incelenecek_sorular', {
    p_subject: subject,
    p_grade: filter.grade,
    p_unit: filter.unit,
    p_limit: REVIEW_BATCH_SIZE,
  });
  if (error) throw error;

  const res = (data ?? {}) as {
    sorular?: ReviewablePoolQuestion[];
    incelenen_sayisi?: number;
    kalan_toplam?: number;
    uniteler?: Partial<ReviewQueueUnit>[];
  };

  return {
    questions: res.sorular ?? [],
    reviewedCount: res.incelenen_sayisi ?? 0,
    remainingTotal: res.kalan_toplam ?? 0,
    units: (res.uniteler ?? []).map((u) => ({
      grade: u.grade ?? null,
      unit: u.unit ?? '',
      kalan: u.kalan ?? 0,
    })),
  };
}

/** Öğretmenin daha önce karar verdiği bir soru */
export interface ReviewedEntry {
  question: ReviewablePoolQuestion;
  decision: ReviewDecision;
  note: string;
  durationSeconds: number;
}

export const REVIEW_HISTORY_SIZE = 50;

/**
 * Öğretmenin bu derste (süzgece uyan) son oyladığı soruları eskiden yeniye döndürür;
 * panel bunlara geri dönüp kararı değiştirtir.
 */
export async function fetchMyReviewedQuestions(
  subject: string,
  filter: ReviewFilter = ALL_REVIEW_FILTER
): Promise<ReviewedEntry[]> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  const { data, error } = await supabase.rpc('incelediklerim', {
    p_subject: subject,
    p_grade: filter.grade,
    p_unit: filter.unit,
    p_limit: REVIEW_HISTORY_SIZE,
  });
  if (error) throw error;

  const rows = (data ?? []) as {
    soru: ReviewablePoolQuestion;
    karar: ReviewDecision;
    not: string | null;
    sure: number | null;
  }[];

  // Sunucu en yeniden başlar; geri dönüş sırası için eskiden yeniye çevir
  return rows
    .map((r) => ({
      question: r.soru,
      decision: r.karar,
      note: r.not ?? '',
      durationSeconds: r.sure ?? 0,
    }))
    .reverse();
}

export async function submitQuestionReview(params: {
  questionId: string;
  reviewerId: string;
  decision: ReviewDecision;
  note?: string;
  durationSeconds?: number;
}): Promise<void> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  const { error } = await supabase.from('question_reviews').upsert(
    {
      question_id: params.questionId,
      reviewer_id: params.reviewerId,
      decision: params.decision,
      note: params.note?.trim() || null,
      duration_seconds:
        typeof params.durationSeconds === 'number'
          ? params.durationSeconds
          : null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'question_id,reviewer_id' }
  );

  if (error) throw error;
}

export async function fetchReviewerCount(reviewerId: string): Promise<number> {
  if (!supabase) return 0;

  const { count, error } = await supabase
    .from('question_reviews')
    .select('*', { count: 'exact', head: true })
    .eq('reviewer_id', reviewerId);

  if (error) return 0;
  return count ?? 0;
}

export interface AdminQuestionReviewRow {
  id: string;
  question_id: string;
  reviewer_id: string;
  decision: ReviewDecision;
  note: string | null;
  created_at: string;
  updated_at?: string | null;
  duration_seconds?: number | null;
}

/** Toplam inceleme kaydı sayısı (satır indirmeden). */
export async function countQuestionReviews(): Promise<number> {
  if (!supabase) return 0;
  const { count, error } = await supabase
    .from('question_reviews')
    .select('id', { count: 'exact', head: true });
  if (error) throw error;
  return count ?? 0;
}

/**
 * Tek bir ünitedeki soruların incelemelerini döndürür (yönetim paneli listesi için).
 * İnceleme sayısı 1000'i aşabileceği için sayfa sayfa okur.
 */
export async function fetchReviewsForUnit(params: {
  grade: number | null;
  subject: string;
  unit: string | null;
}): Promise<AdminQuestionReviewRow[]> {
  if (!supabase) return [];

  const pageSize = 1000;
  const rows: AdminQuestionReviewRow[] = [];
  for (let from = 0; ; from += pageSize) {
    let query = supabase
      .from('question_reviews')
      .select(
        'id, question_id, reviewer_id, decision, note, created_at, updated_at, duration_seconds, question_pool!inner(subject, grade, unit)'
      )
      .eq('question_pool.subject', params.subject);
    query =
      params.grade == null
        ? query.is('question_pool.grade', null)
        : query.eq('question_pool.grade', params.grade);
    query =
      params.unit == null
        ? query.is('question_pool.unit', null)
        : query.eq('question_pool.unit', params.unit);

    const { data, error } = await query
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) throw error;
    for (const raw of (data ?? []) as (AdminQuestionReviewRow & {
      question_pool?: unknown;
    })[]) {
      const { question_pool: _omit, ...row } = raw;
      void _omit;
      rows.push(row);
    }
    if (!data || data.length < pageSize) break;
  }
  return rows;
}