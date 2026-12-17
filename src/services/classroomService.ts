import { supabase } from '../lib/supabase';
import { parcala, tumSayfalar } from '../lib/tumSayfalar';
import type {
  ClassroomTeacher,
  ClassroomMember,
  SchoolClassroom,
  ClassroomWithDetails,
  StudentEnrolledClassroom,
} from '../types/classroom';

// Tahtada okunması ve yazılması kolay, Türkçe özel karakter çakışması yaratmayan 4 harfli kelimeler
const FOUR_LETTER_WORDS = [
  'ALAN', 'ALEV', 'ARPA', 'ARZU', 'AYNA', 'AYVA', 'BALE', 'BORA', 'BOYA',
  'DAMA', 'DEPO', 'DERS', 'DEVA', 'DOST', 'EBRU', 'EFOR', 'EKOL', 'ELMA',
  'EMEL', 'ESER', 'ETAP', 'FARK', 'FUAR', 'GALA', 'GOLF', 'GRUP', 'HALE',
  'HANE', 'HAVA', 'HECE', 'JALE', 'JEST', 'JUDO', 'KALE', 'KAMP', 'KANO',
  'KARA', 'KARE', 'KART', 'KASA', 'KASE', 'KAYA', 'KENT', 'KONU', 'KORO',
  'KOTA', 'KOZA', 'KRAL', 'KUPA', 'KURS', 'KUTU', 'KUZU', 'LALE', 'LENS',
  'LOGO', 'MARS', 'MART', 'MASA', 'MAYA', 'MERA', 'MERT', 'MODA', 'MOLA',
  'NANE', 'NEON', 'NOTA', 'OBJE', 'OCAK', 'ODAK', 'OKUL', 'OLAY', 'OLGU',
  'OLTA', 'OMUZ', 'ONAY', 'ONUR', 'OPAL', 'ORAN', 'ORDU', 'ORTA', 'OTEL',
  'OVAL', 'OYUN', 'OZAN', 'OZON', 'PANO', 'PARK', 'PLAK', 'PLAN', 'POLO',
  'POTA', 'PUAN', 'PUMA', 'ROKA', 'ROTA', 'RULO', 'SADE', 'SAHA', 'SEDA',
  'SEMA', 'SERA', 'SOBA', 'SODA', 'SOLO', 'SORU', 'SPOR', 'STAR', 'TANE',
  'TAZE', 'TEMA', 'TEPE', 'TERE', 'TEST', 'TOST', 'TREN', 'TUNA', 'UFUK',
  'ULAK', 'ULUS', 'UMUT', 'USUL', 'UYAK', 'UYKU', 'UYUM', 'UZAY', 'UZUN',
  'VAHA', 'VAZO', 'VEFA', 'VOLT', 'YAKA', 'YASA', 'YAYA', 'YELE', 'YOGA',
  'YURT', 'YUVA', 'ZARF', 'ZEKA',
] as const;

function toAsciiUpper(text: string): string {
  return text
    .replace(/ç/gi, 'C')
    .replace(/ğ/gi, 'G')
    .replace(/ı/g, 'I')
    .replace(/i/g, 'I')
    .replace(/İ/g, 'I')
    .replace(/ö/gi, 'O')
    .replace(/ş/gi, 'S')
    .replace(/ü/gi, 'U')
    .toUpperCase();
}

function normalizePrefix(name: string): string {
  const ascii = toAsciiUpper(name).replace(/[^A-Z0-9]/g, '');
  return ascii.slice(0, 2) || 'SN';
}

export function generateInviteCode(
  className: string,
  withNumericSuffix = false
): string {
  const prefix = normalizePrefix(className);
  const word =
    FOUR_LETTER_WORDS[Math.floor(Math.random() * FOUR_LETTER_WORDS.length)];

  if (!withNumericSuffix) {
    return `${prefix}-${word}`;
  }

  const num = Math.floor(10 + Math.random() * 90);
  return `${prefix}-${word}${num}`;
}

/**
 * Öğretmenin sınıflarını (açtığı ve ortak öğretmeni olduğu; admin ise hepsi),
 * öğretmenlerini ve kayıtlı öğrencilerini getirir. Hangi sınıfların döneceğini
 * veritabanı kuralı belirler.
 */
export async function fetchTeacherClassrooms(): Promise<ClassroomWithDetails[]> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  const client = supabase;
  // Yönetici bütün sınıfları görür; sınıf ve üye listeleri 1000 satırı aşabilir.
  const classRows = await tumSayfalar((from, to) =>
    client
      .from('classrooms')
      .select(
        'id, teacher_id, name, grade, invite_code, created_at, school_id, school:schools(ad), teacher:profiles!classrooms_teacher_id_fkey(full_name)'
      )
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to)
  );
  if (classRows.length === 0) return [];

  const classIds = classRows.map((c) => c.id);
  const memberRows = (
    await Promise.all(
      parcala(classIds).map((ids) =>
        tumSayfalar((from, to) =>
          client
            .from('classroom_members')
            .select(
              'classroom_id, student_id, joined_at, profile:profiles!classroom_members_student_id_fkey(full_name, school_name, classroom)'
            )
            .in('classroom_id', ids)
            .order('joined_at', { ascending: false })
            .order('classroom_id', { ascending: true })
            .order('student_id', { ascending: true })
            .range(from, to)
        )
      )
    )
  ).flat();

  const membersByClass = new Map<string, ClassroomMember[]>();
  for (const row of memberRows) {
    const rawProfile = Array.isArray(row.profile)
      ? row.profile[0]
      : row.profile;
    const member: ClassroomMember = {
      classroom_id: row.classroom_id,
      student_id: row.student_id,
      joined_at: row.joined_at,
      full_name: rawProfile?.full_name ?? 'İsimsiz Öğrenci',
      school_name: rawProfile?.school_name ?? null,
      classroom: rawProfile?.classroom ?? null,
    };
    const list = membersByClass.get(row.classroom_id) ?? [];
    list.push(member);
    membersByClass.set(row.classroom_id, list);
  }

  // Sınıfların öğretmenleri ve bekleyen katılma istekleri
  const teachersByClass = new Map<string, ClassroomTeacher[]>();
  const { data: teacherRows } = await supabase.rpc('get_classroom_teachers');
  for (const t of (teacherRows ?? []) as (ClassroomTeacher & {
    classroom_id: string;
  })[]) {
    const list = teachersByClass.get(t.classroom_id) ?? [];
    list.push({ teacher_id: t.teacher_id, full_name: t.full_name, durum: t.durum });
    teachersByClass.set(t.classroom_id, list);
  }

  return classRows.map((c) => {
    const rawTeacher = Array.isArray(c.teacher) ? c.teacher[0] : c.teacher;
    const rawSchool = Array.isArray(c.school) ? c.school[0] : c.school;
    const teachers = teachersByClass.get(c.id) ?? [
      {
        teacher_id: c.teacher_id,
        full_name: rawTeacher?.full_name ?? 'Öğretmen',
        durum: 'ONAYLI' as const,
      },
    ];
    return {
      id: c.id,
      teacher_id: c.teacher_id,
      teacher_name: teachers
        .filter((t) => t.durum === 'ONAYLI')
        .map((t) => t.full_name)
        .join(', '),
      teachers,
      name: c.name,
      grade: c.grade,
      invite_code: c.invite_code,
      created_at: c.created_at,
      school_id: c.school_id ?? null,
      school_name: rawSchool?.ad ?? null,
      members: membersByClass.get(c.id) ?? [],
    };
  });
}

export async function createClassroom(params: {
  teacherId: string;
  name: string;
  grade: number | null;
  /** Sınıfın kurumu; öğretmenin kendi kurumlarından biri olmalı */
  schoolId: string | null;
}): Promise<void> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  // Aynı kod başka bir sınıfta kullanılmışsa otomatik yeni kelime dene
  for (let attempt = 0; attempt < 8; attempt++) {
    const inviteCode = generateInviteCode(params.name, attempt >= 5);
    const { error } = await supabase.from('classrooms').insert({
      teacher_id: params.teacherId,
      name: params.name.trim(),
      grade: params.grade,
      invite_code: inviteCode,
      school_id: params.schoolId,
    });

    if (!error) return;
    if (error.code !== '23505') throw error;
  }

  throw new Error('Benzersiz davet kodu üretilemedi, lütfen tekrar dene.');
}

export async function regenerateClassroomCode(
  classroomId: string,
  className: string
): Promise<string> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  for (let attempt = 0; attempt < 8; attempt++) {
    const nextCode = generateInviteCode(className, attempt >= 5);
    const { error } = await supabase
      .from('classrooms')
      .update({ invite_code: nextCode })
      .eq('id', classroomId);

    if (!error) return nextCode;
    if (error.code !== '23505') throw error;
  }

  throw new Error('Benzersiz davet kodu üretilemedi, lütfen tekrar dene.');
}

export async function deleteClassroom(classroomId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  const { error } = await supabase
    .from('classrooms')
    .delete()
    .eq('id', classroomId);

  if (error) throw error;
}

export async function removeStudentFromClassroom(
  classroomId: string,
  studentId: string
): Promise<void> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  const { error } = await supabase
    .from('classroom_members')
    .delete()
    .eq('classroom_id', classroomId)
    .eq('student_id', studentId);

  if (error) throw error;
}

/** Sınıf öğrenci listesindeki satır (e-posta yalnızca sınıfın öğretmenine) */
export interface SinifOgrencisi {
  student_id: string;
  full_name: string;
  email: string;
  joined_at: string;
}

/** Sınıfın onaylı öğretmeni ya da yönetici, öğrencilerin adını ve e-postasını görür. */
export async function fetchClassroomStudents(
  classroomId: string
): Promise<SinifOgrencisi[]> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { data, error } = await supabase.rpc('sinif_ogrenci_bilgileri', {
    p_classroom_id: classroomId,
  });
  if (error) throw error;
  return (data ?? []) as SinifOgrencisi[];
}

/**
 * Öğretmen sınıfındaki öğrencinin adını, e-postasını düzeltir; şifre
 * verilirse öğrencinin şifresi o olur. Boş şifre şifreyi değiştirmez.
 */
export async function updateStudentByTeacher(params: {
  studentId: string;
  fullName: string;
  email: string;
  password?: string;
}): Promise<{ full_name: string; email: string; sifre_degisti: boolean }> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { data, error } = await supabase.rpc('ogretmen_ogrenci_guncelle', {
    p_student_id: params.studentId,
    p_full_name: params.fullName,
    p_email: params.email,
    p_password: params.password ?? null,
  });
  if (error) throw error;
  return data as { full_name: string; email: string; sifre_degisti: boolean };
}

/**
 * Bir sınavı belirtilen sınıfa atar (classroomId = null verilirse Türkiye Geneli'ne çevirir).
 */
export async function assignExamToClassroom(
  examId: string,
  classroomId: string | null
): Promise<void> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  const { error } = await supabase
    .from('exams')
    .update({
      classroom_id: classroomId,
      exam_scope: classroomId ? 'CLASSROOM' : 'NATIONAL',
    })
    .eq('id', examId);

  if (error) throw error;
}

/** Öğretmenin kurumlarındaki, henüz öğretmeni olmadığı sınıflar. */
export async function fetchSchoolClassrooms(): Promise<SchoolClassroom[]> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { data, error } = await supabase.rpc('list_school_classrooms');
  if (error) throw error;
  return (data ?? []) as SchoolClassroom[];
}

/** Kurumdaki bir sınıfa öğretmen olarak katılma isteği gönderir. */
export async function requestClassroomJoin(classroomId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { error } = await supabase.rpc('request_classroom_join', {
    p_classroom_id: classroomId,
  });
  if (error) throw error;
}

/** Sınıfın onaylı öğretmeni bekleyen isteği onaylar ya da reddeder. */
export async function decideClassroomRequest(
  classroomId: string,
  teacherId: string,
  onay: boolean
): Promise<void> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { error } = await supabase.rpc('decide_classroom_request', {
    p_classroom_id: classroomId,
    p_teacher_id: teacherId,
    p_onay: onay,
  });
  if (error) throw error;
}

/** Öğretmen sınıftan ayrılır ya da katılma isteğini geri alır. */
export async function leaveClassroom(classroomId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { error } = await supabase.rpc('leave_classroom', {
    p_classroom_id: classroomId,
  });
  if (error) throw error;
}

/** Onaylı öğretmen başka bir öğretmeni sınıftan çıkarır. */
export async function removeClassroomTeacher(
  classroomId: string,
  teacherId: string
): Promise<void> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { error } = await supabase.rpc('remove_classroom_teacher', {
    p_classroom_id: classroomId,
    p_teacher_id: teacherId,
  });
  if (error) throw error;
}

/**
 * Öğrenci davet koduyla öğretmenin sınıfına katılır.
 */
export async function joinClassroomByCode(
  rawCode: string
): Promise<{ classroomName: string }> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  const code = toAsciiUpper(rawCode.trim()).replace(/\s+/g, '-');
  if (!code) throw new Error('Lütfen geçerli bir davet kodu gir.');

  // Sınıf listesi öğrenciye kapalı; kodu sunucu denetler ve kaydı o ekler
  const { data, error } = await supabase.rpc('join_classroom_by_code', {
    p_code: code,
  });
  if (error) throw error;

  const result = data as {
    status: 'joined' | 'already_member' | 'not_found';
    name?: string;
  };
  if (result.status === 'not_found') {
    throw new Error(
      `"${code}" koduna ait bir sınıf bulunamadı. Kodu kontrol et.`
    );
  }
  if (result.status === 'already_member') {
    throw new Error(`"${result.name}" sınıfına zaten kayıtlısın.`);
  }

  return { classroomName: result.name ?? code };
}

/**
 * Giriş yapan öğrencinin sınıflarını öğretmen adıyla listeler.
 */
export async function fetchStudentClassrooms(): Promise<
  StudentEnrolledClassroom[]
> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  const { data, error } = await supabase.rpc('get_my_classrooms');
  if (error) throw error;
  return (data ?? []) as StudentEnrolledClassroom[];
}

/**
 * Bir sınavın atandığı sınıfları toplu günceller (boş dizi verilirse Türkiye Geneli olur).
 */
export async function setExamClassrooms(
  examId: string,
  classroomIds: string[]
): Promise<void> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  const uniqueIds = Array.from(new Set(classroomIds));

  const { error: delErr } = await supabase
    .from('exam_classrooms')
    .delete()
    .eq('exam_id', examId);

  if (delErr) throw delErr;

  if (uniqueIds.length > 0) {
    const { error: insErr } = await supabase.from('exam_classrooms').insert(
      uniqueIds.map((classroom_id) => ({
        exam_id: examId,
        classroom_id,
      }))
    );
    if (insErr) throw insErr;
  }

  const { error: examErr } = await supabase
    .from('exams')
    .update({
      classroom_id: uniqueIds[0] ?? null,
      exam_scope: uniqueIds.length > 0 ? 'CLASSROOM' : 'NATIONAL',
    })
    .eq('id', examId);

  if (examErr) throw examErr;
}
export interface ExamAttendanceEntry {
  user_id: string;
  participation_type: 'OFFICIAL' | 'GUEST';
  created_at: string;
}

/**
 * Bir sınava kullanıcı hesabıyla katılan öğrencileri yoklama eşleştirmesi için döndürür.
 */
export async function fetchExamAttendanceMap(
  examId: string
): Promise<Record<string, ExamAttendanceEntry>> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');

  const client = supabase;
  // Türkiye geneli bir sınava 1000'den fazla öğrenci katılabilir
  const data = await tumSayfalar((from, to) =>
    client
      .from('exam_participations')
      .select('user_id, participation_type, created_at')
      .eq('exam_id', examId)
      .not('user_id', 'is', null)
      .order('created_at', { ascending: true })
      .order('student_id', { ascending: true })
      .range(from, to)
  );

  const map: Record<string, ExamAttendanceEntry> = {};
  for (const row of data) {
    if (!row.user_id) continue;
    map[row.user_id] = {
      user_id: row.user_id,
      participation_type:
        row.participation_type === 'GUEST' ? 'GUEST' : 'OFFICIAL',
      created_at: row.created_at,
    };
  }
  return map;
}