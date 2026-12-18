import { supabase } from '../lib/supabase';
import type { ParticipationType, Question } from '../types/exam';

/**
 * Sunucudaki sınav oturumu (supabase/sql/2026-12-18_sinav_oturumu_1.sql).
 *
 * Öğrencinin sınava ne zaman başladığına, sürenin ne zaman bittiğine ve
 * katılımın resmi mi gölge mi sayılacağına sunucu karar verir. Sorular
 * yalnızca sınav saati gelince, başlatma isteğinin yanıtında gelir.
 */

export type ExamSessionStatus =
  /** Sınav saati gelmedi; bekleme odası. */
  | 'BEKLIYOR'
  /** Başlatılabilir. */
  | 'ACIK'
  /** Başlamış oturum; sayfa yenilenirse kaldığı yerden devam eder. */
  | 'BASLADI'
  | 'TESLIM_EDILDI'
  /** Girilemez; sebep yazılır. */
  | 'KAPALI';

export interface ExamSessionState {
  status: ExamSessionStatus;
  reason: string | null;
  participationType: ParticipationType | null;
  startsAt: string | null;
  endsAt: string | null;
  questionCount: number | null;
  startedAt: string | null;
  deadlineAt: string | null;
}

export interface StartedExamSession extends ExamSessionState {
  /** Yalnızca status 'BASLADI' iken dolu. */
  questions: Question[] | null;
}

interface RawSession {
  durum?: string;
  sebep?: string | null;
  katilim?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  soru_sayisi?: number | null;
  started_at?: string | null;
  deadline_at?: string | null;
  sorular?: unknown;
}

const DURUMLAR: ExamSessionStatus[] = [
  'BEKLIYOR',
  'ACIK',
  'BASLADI',
  'TESLIM_EDILDI',
  'KAPALI',
];

function requireClient() {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  return supabase;
}

function parseSession(data: unknown): ExamSessionState {
  const raw = (data ?? {}) as RawSession;
  const status = DURUMLAR.includes(raw.durum as ExamSessionStatus)
    ? (raw.durum as ExamSessionStatus)
    : 'KAPALI';
  return {
    status,
    reason: raw.sebep ?? null,
    participationType:
      raw.katilim === 'OFFICIAL' || raw.katilim === 'GUEST' ? raw.katilim : null,
    startsAt: raw.starts_at ?? null,
    endsAt: raw.ends_at ?? null,
    questionCount: typeof raw.soru_sayisi === 'number' ? raw.soru_sayisi : null,
    startedAt: raw.started_at ?? null,
    deadlineAt: raw.deadline_at ?? null,
  };
}

/** get_exam_questions ve sınav kâğıdı çıktısını (cevapsız) uygulama modeline çevirir. */
export function parseQuestionPaper(examId: string, data: unknown): Question[] {
  const rows = Array.isArray(data)
    ? (data as Omit<Question, 'exam_id' | 'correct_option'>[])
    : [];
  return rows.map((q) => ({
    ...q,
    exam_id: examId,
    correct_option: null,
    question_type: q.question_type ?? undefined,
    question_text: q.question_text ?? undefined,
    options: q.options ?? undefined,
  }));
}

/**
 * Sınav ekranı açılınca ve bekleme odasında aralıklarla çağrılır: öğrencinin
 * ekranda olduğunu sunucuya bildirir, durumu ve sınav saatini döndürür.
 * Soru vermez.
 */
export async function openExamSession(examId: string): Promise<ExamSessionState> {
  const { data, error } = await requireClient().rpc('sinav_oturumu_ac', {
    p_exam_id: examId,
  });
  if (error) throw error;
  return parseSession(data);
}

/**
 * Sınavı başlatır (ya da başlamış oturuma döner). Sınav saati gelmediyse
 * 'BEKLIYOR' döner ve soru gelmez.
 */
export async function startExamSession(examId: string): Promise<StartedExamSession> {
  const { data, error } = await requireClient().rpc('sinav_oturumu_baslat', {
    p_exam_id: examId,
  });
  if (error) throw error;
  const state = parseSession(data);
  const raw = (data ?? {}) as RawSession;
  return {
    ...state,
    questions:
      state.status === 'BASLADI' ? parseQuestionPaper(examId, raw.sorular) : null,
  };
}

/** Sınav sırasında "buradayım" sinyali; sunucudaki bitiş saatini döndürür. */
export async function sendExamHeartbeat(
  examId: string,
  answeredCount: number
): Promise<{ deadlineAt: string | null }> {
  const { data, error } = await requireClient().rpc('sinav_nabiz', {
    p_exam_id: examId,
    p_cevaplanan: answeredCount,
  });
  if (error) throw error;
  const raw = (data ?? {}) as { deadline_at?: string | null };
  return { deadlineAt: raw.deadline_at ?? null };
}

/** Öğretmen yoklamasındaki öğrenci durumu (sunucu kendi saatiyle hesaplar). */
export type AttendanceStatus =
  | 'TESLIM_ETTI'
  | 'COZUYOR'
  | 'BAGLANTI_YOK'
  | 'SURE_DOLDU'
  | 'TESLIM_ETMEDI'
  | 'BEKLIYOR'
  | 'AYRILDI'
  | 'GIRMEDI'
  | 'KATILMADI';

export interface AttendanceEntry {
  userId: string;
  fullName: string;
  classroomId: string;
  classroomName: string;
  status: AttendanceStatus;
  joinedAt: string | null;
  lastSeenAt: string | null;
  startedAt: string | null;
  deadlineAt: string | null;
  answeredCount: number | null;
  submittedAt: string | null;
  participationType: ParticipationType | null;
}

export interface ExamAttendance {
  /** Yanıtın üretildiği sunucu anı (ms). */
  serverMs: number;
  startsAt: string | null;
  endsAt: string | null;
  students: AttendanceEntry[];
}

const YOKLAMA_DURUMLARI: AttendanceStatus[] = [
  'TESLIM_ETTI',
  'COZUYOR',
  'BAGLANTI_YOK',
  'SURE_DOLDU',
  'TESLIM_ETMEDI',
  'BEKLIYOR',
  'AYRILDI',
  'GIRMEDI',
  'KATILMADI',
];

interface RawAttendanceRow {
  user_id: string;
  full_name: string | null;
  classroom_id: string;
  classroom_name: string | null;
  durum: string;
  joined_at: string | null;
  last_seen_at: string | null;
  started_at: string | null;
  deadline_at: string | null;
  answered_count: number | null;
  submitted_at: string | null;
  participation_type: string | null;
}

export async function fetchExamAttendance(examId: string): Promise<ExamAttendance> {
  const { data, error } = await requireClient().rpc('sinav_yoklamasi', {
    p_exam_id: examId,
  });
  if (error) throw error;
  const raw = (data ?? {}) as {
    sunucu_ms?: number;
    starts_at?: string | null;
    ends_at?: string | null;
    ogrenciler?: RawAttendanceRow[];
  };
  return {
    serverMs: typeof raw.sunucu_ms === 'number' ? raw.sunucu_ms : Date.now(),
    startsAt: raw.starts_at ?? null,
    endsAt: raw.ends_at ?? null,
    students: (raw.ogrenciler ?? []).map((r) => ({
      userId: r.user_id,
      fullName: r.full_name ?? 'Öğrenci',
      classroomId: r.classroom_id,
      classroomName: r.classroom_name ?? '',
      status: YOKLAMA_DURUMLARI.includes(r.durum as AttendanceStatus)
        ? (r.durum as AttendanceStatus)
        : 'GIRMEDI',
      joinedAt: r.joined_at,
      lastSeenAt: r.last_seen_at,
      startedAt: r.started_at,
      deadlineAt: r.deadline_at,
      answeredCount: r.answered_count,
      submittedAt: r.submitted_at,
      participationType:
        r.participation_type === 'OFFICIAL' || r.participation_type === 'GUEST'
          ? r.participation_type
          : null,
    })),
  };
}

/**
 * Öğretmen "Şimdi Başlat" dediğinde sınav sunucu saatiyle o an başlar; bitiş
 * süre kadar ileri alınır. Yalnızca sınavın sahibi ve yönetici yapabilir.
 */
export async function startExamNow(
  examId: string
): Promise<{ starts_at: string; ends_at: string }> {
  const { data, error } = await requireClient().rpc('sinavi_simdi_baslat', {
    p_exam_id: examId,
  });
  if (error) throw error;
  return data as { starts_at: string; ends_at: string };
}

/**
 * Öğretmen hesabıyla (oturum açılmayan) bekleme odası için sınav saatini okur.
 */
export async function fetchExamSchedule(examId: string): Promise<{
  starts_at: string | null;
  ends_at: string | null;
} | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('exams')
    .select('starts_at, ends_at')
    .eq('id', examId)
    .single();
  if (error) return null;
  return data;
}
