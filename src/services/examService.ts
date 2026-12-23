import { supabase } from '../lib/supabase';
import { tumSayfalar } from '../lib/tumSayfalar';
import { parseQuestionPaper } from './examSessionService';
import type {
  AgentQuestionInput,
  Exam,
  ExamDataset,
  OgrenciKurumlari,
  ParticipationType,
  Question,
  Student,
  StudentAnswer,
  StudentCompletedAttempt,
  ValidOption,
} from '../types/exam';
import type { SinifKurumu } from '../types/classroom';
import { generateExamCode } from '../utils/codeGenerator';
import { inferGradeFromOutcomeCode } from '../utils/questionValidator';

const VALID_OPTIONS: ValidOption[] = ['A', 'B', 'C', 'D', 'E'];

/**
 * Veritabanındaki tüm deneme sınavlarını Resmi/Misafir sayıları ve
 * çoklu sınıf atamalarıyla birlikte listeler.
 */
export async function fetchAllExams(): Promise<Exam[]> {
  if (!supabase) {
    throw new Error('Supabase ortam değişkenleri (.env.local) tanımlı değil.');
  }

  const client = supabase;
  // Üç liste de zamanla 1000 satırı aşar; sayfa sayfa okunur.
  // İstatistik ve sınıf bağlantıları okunamazsa liste yine gösterilir.
  const [examRows, statRows, classLinkRows] = await Promise.all([
    tumSayfalar((from, to) =>
      client
        .from('exams')
        .select(
          'id, starts_at, ends_at,title, exam_date, wrong_penalty_ratio, exam_scope, allow_guests, status, show_solutions_after_finish, duration_minutes, classroom_id, owner_id, grade, exam_code'
        )
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to)
    ),
    tumSayfalar((from, to) =>
      client
        .from('exam_stats')
        .select('exam_id, participant_count, official_count, guest_count')
        .order('exam_id', { ascending: true })
        .range(from, to)
    ).catch(() => []),
    tumSayfalar((from, to) =>
      client
        .from('exam_classrooms')
        .select('exam_id, classroom_id')
        .order('exam_id', { ascending: true })
        .order('classroom_id', { ascending: true })
        .range(from, to)
    ).catch(() => []),
  ]);

  const statsMap = new Map<
    string,
    { participant_count: number; official_count: number; guest_count: number }
  >();
  for (const row of statRows) {
    statsMap.set(row.exam_id, {
      participant_count: Number(row.participant_count ?? 0),
      official_count: Number(row.official_count ?? 0),
      guest_count: Number(row.guest_count ?? 0),
    });
  }

  const classesByExam = new Map<string, string[]>();
  for (const row of classLinkRows) {
    const list = classesByExam.get(row.exam_id) ?? [];
    list.push(row.classroom_id);
    classesByExam.set(row.exam_id, list);
  }

  return (examRows as Exam[]).map((ex) => {
    const st = statsMap.get(ex.id);
    const linked = classesByExam.get(ex.id) ?? [];
    const mergedClassIds =
      linked.length > 0
        ? linked
        : ex.classroom_id
          ? [ex.classroom_id]
          : [];

    return {
      ...ex,
      assigned_classroom_ids: mergedClassIds,
      participant_count: st?.participant_count ?? 0,
      official_count: st?.official_count ?? 0,
      guest_count: st?.guest_count ?? 0,
    };
  });
}

/** get_exam_results çıktısını uygulama modeline çevirir. */
function parseExamResults(
  data: unknown
): Pick<ExamDataset, 'students' | 'answers'> {
  const results = (data ?? {}) as {
    students?: Student[];
    answers?: StudentAnswer[];
  };
  return {
    answers: results.answers ?? [],
    students: (results.students ?? []).map((s) => ({
      ...s,
      participation_type:
        (s.participation_type as ParticipationType | undefined) ?? 'OFFICIAL',
      school_name: s.school_name ?? null,
    })),
  };
}

interface AnswerKeyEntry {
  id: string;
  correct_option: ValidOption;
  solution: string | null;
  distractor_analysis: Question['distractor_analysis'];
  iptal_nedeni?: string | null;
}

interface AnswerKeyResult {
  revealed: boolean;
  /** Cevapların açılmasına kalan saniye; sınav teslim edilmediyse null. */
  waitSeconds: number | null;
  key: AnswerKeyEntry[];
}

/** get_exam_answer_key çıktısını uygulama modeline çevirir. */
function parseAnswerKey(data: unknown): AnswerKeyResult {
  const raw = (data ?? {}) as {
    revealed?: boolean;
    wait_seconds?: number | null;
    key?: AnswerKeyEntry[];
  };
  return {
    revealed: raw.revealed === true,
    waitSeconds: raw.wait_seconds ?? null,
    key: raw.key ?? [],
  };
}

function applyAnswerKey(
  questions: Question[],
  key: AnswerKeyEntry[]
): Question[] {
  const byId = new Map(key.map((k) => [k.id, k]));
  return questions.map((q) => {
    const entry = byId.get(q.id);
    return entry
      ? {
          ...q,
          correct_option: entry.correct_option,
          solution: entry.solution,
          distractor_analysis: entry.distractor_analysis,
          iptal_nedeni: entry.iptal_nedeni ?? null,
        }
      : q;
  });
}

/**
 * Bitmiş sınavda soruyu iptal eder; neden null ise iptali geri alır.
 * Yetkiyi ve sınavın bittiğini veritabanı denetler. Kaydedilen nedeni döndürür.
 */
export async function soruIptaliKaydet(
  examId: string,
  questionId: string,
  neden: string | null
): Promise<string | null> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { data, error } = await supabase.rpc('sinav_sorusu_iptal', {
    p_exam_id: examId,
    p_question_id: questionId,
    p_neden: neden,
  });
  if (error) throw error;
  return (data as string | null) ?? null;
}

/**
 * Belirtilen sınavın sorularını merkezi havuzdan, öğrencilerini, cevaplarını
 * ve Resmi/Misafir katılım türlerini getirir.
 */
export async function fetchExamDataset(examId: string): Promise<ExamDataset> {
  if (!supabase) {
    throw new Error('Supabase ortam değişkenleri (.env.local) tanımlı değil.');
  }

  // Öğrenci/cevap/katılım verisi RLS ile kapalı; get_exam_results RPC'si
  // öğretmen/admin'e tam veriyi, öğrenciye yalnızca katıldığı sınavda
  // maskeli ad + anonim kimlikle diğer katılımcıların sonuçlarını döndürür.
  // Sorular cevapsız gelir; anahtar öğrenciye ancak sınav bitince verilir.
  const [examRes, questionsRes, keyRes, resultsRes, classLinksRes] =
    await Promise.all([
      supabase
        .from('exams')
        .select(
          'id, title, exam_date,starts_at, ends_at, wrong_penalty_ratio, exam_scope, allow_guests, status, show_solutions_after_finish, duration_minutes, classroom_id, owner_id, grade, exam_code'
        )
        .eq('id', examId)
        .single(),
      supabase.rpc('get_exam_questions', { p_exam_id: examId }),
      supabase.rpc('get_exam_answer_key', { p_exam_id: examId }),
      supabase.rpc('get_exam_results', { p_exam_id: examId }),
      supabase
        .from('exam_classrooms')
        .select('classroom_id')
        .eq('exam_id', examId),
    ]);

  if (examRes.error) throw examRes.error;
  if (questionsRes.error) throw questionsRes.error;
  if (keyRes.error) throw keyRes.error;
  if (resultsRes.error) throw resultsRes.error;

  const answerKey = parseAnswerKey(keyRes.data);
  const questions = applyAnswerKey(
    parseQuestionPaper(examId, questionsRes.data),
    answerKey.key
  );

  const { students, answers } = parseExamResults(resultsRes.data);

  const examRow = examRes.data as Exam;
  const linkedClassIds =
    !classLinksRes.error && classLinksRes.data && classLinksRes.data.length > 0
      ? classLinksRes.data.map((r) => r.classroom_id)
      : examRow.classroom_id
        ? [examRow.classroom_id]
        : [];

  const guestCount = students.filter(
    (s) => s.participation_type === 'GUEST'
  ).length;

  return {
    exam: {
      ...examRow,
      assigned_classroom_ids: linkedClassIds,
      participant_count: students.length,
      official_count: students.length - guestCount,
      guest_count: guestCount,
    },
    questions,
    students,
    answers,
    answers_revealed: answerKey.revealed,
  };
}

/**
 * Sonuçlardaki öğrencilerin kurumlarını getirir. Sınavın sahibine ve
 * yöneticiye bütün öğrenciler, diğer öğretmenlere yalnızca kendi öğrencileri
 * gelir. Kurumu bulunamayan öğrenci listede yoktur.
 */
export async function fetchOgrenciKurumlari(
  examId: string
): Promise<OgrenciKurumlari> {
  if (!supabase) return new Map();
  const { data, error } = await supabase.rpc('sinav_ogrenci_kurumlari', {
    p_exam_id: examId,
  });
  if (error) throw error;
  const bolumler = (data ?? []) as {
    kurum: SinifKurumu;
    ogrenciler: string[];
  }[];
  return new Map(
    bolumler.flatMap(({ kurum, ogrenciler }) =>
      ogrenciler.map((id): [string, SinifKurumu] => [id, kurum])
    )
  );
}

export type ExamResultsRefresh =
  | { revealed: false; waitSeconds: number | null }
  | {
      revealed: true;
      merge: (dataset: ExamDataset) => ExamDataset;
    };

/**
 * Teslimden sonra cevap anahtarını ve sıralamayı tazeler. Cevaplar henüz
 * açılmadıysa sonuçlar istenmez. Sorular, sınav açılırken öğrenciye
 * verilmediyse (sunucudaki oturumla gelirler) burada bir kez indirilir.
 */
export async function refreshExamResults(
  examId: string,
  opts: { needQuestions?: boolean } = {}
): Promise<ExamResultsRefresh> {
  if (!supabase) {
    throw new Error('Supabase ortam değişkenleri (.env.local) tanımlı değil.');
  }

  const keyRes = await supabase.rpc('get_exam_answer_key', {
    p_exam_id: examId,
  });
  if (keyRes.error) throw keyRes.error;
  const answerKey = parseAnswerKey(keyRes.data);
  if (!answerKey.revealed) {
    return { revealed: false, waitSeconds: answerKey.waitSeconds };
  }

  const [resultsRes, questionsRes] = await Promise.all([
    supabase.rpc('get_exam_results', { p_exam_id: examId }),
    opts.needQuestions
      ? supabase.rpc('get_exam_questions', { p_exam_id: examId })
      : Promise.resolve(null),
  ]);
  if (resultsRes.error) throw resultsRes.error;
  if (questionsRes?.error) throw questionsRes.error;
  const results = parseExamResults(resultsRes.data);
  const fetchedQuestions = questionsRes
    ? parseQuestionPaper(examId, questionsRes.data)
    : null;

  return {
    revealed: true,
    merge: (dataset) => ({
      ...dataset,
      ...results,
      questions: applyAnswerKey(
        fetchedQuestions && fetchedQuestions.length > 0
          ? fetchedQuestions
          : dataset.questions,
        answerKey.key
      ),
      answers_revealed: true,
    }),
  };
}

const SUBMIT_TIMEOUT_MS = 20_000;

/** Yanıt gelmezse isteği keser; ağ kopukken teslim ekranı takılı kalmaz. */
async function withSubmitTimeout<T>(
  run: (signal: AbortSignal) => PromiseLike<T>
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SUBMIT_TIMEOUT_MS);
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Öğrenci sınavı bitirdiğinde öğrenci kaydını, telemetrili cevaplarını
 * ve Resmi/Misafir katılım kaydını kalıcı olarak kaydeder.
 *
 * Aynı student.id ile tekrar çağrılması güvenlidir: önceki deneme sunucuya
 * ulaşıp yanıtı kaybolduysa ikinci kayıt oluşmaz.
 */
export async function submitStudentExam(
  student: Student,
  answers: StudentAnswer[],
  userId?: string | null
): Promise<void> {
  const client = supabase;
  if (!client) {
    throw new Error('Supabase bağlantısı hazır değil.');
  }

  const examId = answers[0]?.exam_id;
  if (!examId) {
    throw new Error('Gönderilecek cevap bulunamadı.');
  }

  const { error: rpcError } = await withSubmitTimeout((signal) =>
    client
      .rpc('submit_exam_attempt', {
        p_exam_id: examId,
        p_student_id: student.id,
        p_full_name: student.full_name,
        p_classroom: student.classroom,
        p_participation_type: student.participation_type ?? 'OFFICIAL',
        p_school_name: student.school_name ?? null,
        p_answers: answers.map((a) => ({
          question_id: a.question_id,
          selected_option: a.selected_option,
          time_spent_seconds: a.time_spent_seconds ?? 0,
          change_count: a.change_count ?? 0,
        })),
      })
      .abortSignal(signal)
  );
  if (!rpcError) return;

  // PGRST202: RPC henüz kurulmamış (supabase/sql/2026-12-14_teslim_rpc.sql).
  // O zamana kadar üç adımlı kayda dönülür; her adım tekrar güvenlidir.
  if (rpcError.code !== 'PGRST202') throw rpcError;

  // 23505: bu satırlar önceki denemede zaten yazılmış
  const ensure = (error: { code?: string } | null) => {
    if (error && error.code !== '23505') throw error;
  };

  const studentRes = await withSubmitTimeout((signal) =>
    client
      .from('students')
      .insert({
        id: student.id,
        full_name: student.full_name,
        classroom: student.classroom,
      })
      .abortSignal(signal)
  );
  ensure(studentRes.error);

  const answersRes = await withSubmitTimeout((signal) =>
    client.from('student_answers').insert(answers).abortSignal(signal)
  );
  ensure(answersRes.error);

  const partRes = await withSubmitTimeout((signal) =>
    client
      .from('exam_participations')
      .insert({
        exam_id: examId,
        student_id: student.id,
        user_id: userId ?? null,
        participation_type: student.participation_type ?? 'OFFICIAL',
        school_name: student.school_name ?? null,
      })
      .abortSignal(signal)
  );
  ensure(partRes.error);
}

/**
 * Giriş yapan öğrencinin daha önce tamamladığı sınavları getirir.
 */
export async function fetchStudentCompletedExams(
  userId: string
): Promise<StudentCompletedAttempt[]> {
  if (!supabase) return [];

  const { data, error } = await supabase
    .from('exam_participations')
    .select('exam_id, student_id, participation_type, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data ?? []) as StudentCompletedAttempt[];
}

/**
 * Öğrencinin lobiden kendi sınıf seviyesini güncellemesini sağlar.
 */
export async function updateStudentGrade(
  userId: string,
  grade: number | null
): Promise<void> {
  if (!supabase) return;

  const { error } = await supabase
    .from('profiles')
    .update({ grade })
    .eq('id', userId);

  if (error) throw error;
}

/**
 * Soru Ajanı JSON çıktısını hem Merkezi Havuza kaydeder hem de
 * otomatik sınav kodu (SNV-XXXX) ve sınıf seviyesiyle yeni sınava bağlar.
 * existingPoolIds[i] doluysa i. soru havuza yeniden eklenmez; mevcut havuz
 * sorusu sınava bağlanır (kopya oluşmasını engeller).
 */
export async function createExamFromAgentJson(params: {
  title: string;
  examDate: string;
  wrongPenaltyRatio: number;
  agentQuestions: AgentQuestionInput[];
  existingPoolIds?: (string | null)[];
}): Promise<string> {
  if (!supabase) {
    throw new Error('Supabase bağlantısı hazır değil.');
  }

  const examId = `exam-${Date.now()}`;
  const gradeOf = (q: AgentQuestionInput) =>
    typeof q.sinif === 'number'
      ? q.sinif
      : inferGradeFromOutcomeCode(q.kazanimKodu);
  const inferredGrade =
    params.agentQuestions.map(gradeOf).find((g) => g !== null) ?? null;

  let inserted = false;
  for (let attempt = 0; attempt < 8; attempt++) {
    const examCode = generateExamCode(attempt >= 5);
    const { error: examError } = await supabase.from('exams').insert({
      id: examId,
      title: params.title.trim(),
      exam_date: params.examDate,
      wrong_penalty_ratio: params.wrongPenaltyRatio,
      exam_scope: 'NATIONAL',
      allow_guests: true,
      status: 'PUBLISHED',
      show_solutions_after_finish: true,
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

  const allRows = params.agentQuestions.map((item, idx) => {
    const rawCorrect = String(item.dogruCevap ?? 'A')
      .trim()
      .toUpperCase() as ValidOption;
    const correctOption: ValidOption = VALID_OPTIONS.includes(rawCorrect)
      ? rawCorrect
      : 'A';

    const hasValidSvg =
      typeof item.svgKodu === 'string' && item.svgKodu.includes('<svg');

    return {
      id: params.existingPoolIds?.[idx] ?? `${examId}-q-${idx + 1}`,
      subject: item.ders?.trim() || 'Genel',
      grade: gradeOf(item),
      unit: item.unite?.trim() || null,
      outcome_code: item.kazanimKodu?.trim() || `KZN-${idx + 1}`,
      outcome_title: item.kazanimAdi?.trim() || 'Kazanım açıklaması girilmedi',
      difficulty: item.zorluk?.trim() || null,
      question_text: item.soruMetni?.trim() || '',
      options: item.secenekler ?? {},
      correct_option: correctOption,
      svg_code: hasValidSvg ? item.svgKodu : null,
      solution: item.cozum?.trim() || null,
      distractor_analysis: item.celdiriciAnalizi ?? null,
    };
  });

  const newRows = allRows.filter((_, idx) => !params.existingPoolIds?.[idx]);

  if (newRows.length > 0) {
    const { error: poolError } = await supabase
      .from('question_pool')
      .insert(newRows);

    if (poolError) {
      await supabase.from('exams').delete().eq('id', examId);
      throw poolError;
    }
  }

  const linkRows = allRows.map((q, idx) => ({
    exam_id: examId,
    question_id: q.id,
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

/** "2. Öğrenme Alanı: Evimiz Dünya" → "Evimiz Dünya" */
const uniteAdi = (unite: string) => unite.replace(/^[^:]*\d[^:]*:\s*/, '');

/**
 * Sınav duyurusu için soru sayısı ve konular: tek dersli sınavda ünite adları,
 * çok dersli denemede ders adları.
 */
export async function sinavDuyuruBilgisi(
  examId: string
): Promise<{ soruSayisi: number; konular: string }> {
  if (!supabase) return { soruSayisi: 0, konular: '' };
  const { data, error } = await supabase
    .from('exam_questions')
    .select('question_number, question:question_pool(subject, unit)')
    .eq('exam_id', examId)
    .order('question_number', { ascending: true });
  if (error) throw error;

  const sorular = (data ?? []).map((r) =>
    Array.isArray(r.question) ? r.question[0] : r.question
  );
  const dersler = [...new Set(sorular.map((q) => q?.subject).filter(Boolean))];
  const uniteler = [
    ...new Set(sorular.map((q) => q?.unit).filter(Boolean) as string[]),
  ].sort((a, b) => a.localeCompare(b, 'tr', { numeric: true }));
  const konular =
    dersler.length > 1
      ? dersler.join(', ')
      : uniteler.length <= 6
        ? uniteler.map(uniteAdi).join(', ')
        : '';
  return { soruSayisi: sorular.length, konular };
}
