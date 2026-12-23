import type { School } from '../services/schoolService';

/** Sınıfın bağlı olduğu kurum (okul, kurs, çalışma salonu) */
export type SinifKurumu = Pick<School, 'id' | 'tur' | 'ad' | 'il' | 'ilce'>;

export interface ClassroomMember {
  classroom_id: string;
  student_id: string;
  joined_at: string;
  full_name: string;
  school_name: string | null;
  classroom: string | null;
}

/** Sınıfın öğretmeni: ONAYLI (sahip) ya da katılma isteği BEKLIYOR */
export interface ClassroomTeacher {
  teacher_id: string;
  full_name: string;
  durum: 'ONAYLI' | 'BEKLIYOR';
}

/** Öğretmenin kurumundaki, henüz öğretmeni olmadığı sınıf */
export interface SchoolClassroom {
  id: string;
  name: string;
  grade: number | null;
  school_name: string;
  /** Onaylı öğretmenlerin adları, virgülle */
  teachers: string | null;
  member_count: number;
  /** BEKLIYOR: isteği gönderilmiş; null: istek yok */
  my_status: 'BEKLIYOR' | null;
}

export interface ClassroomWithDetails {
  id: string;
  teacher_id: string;
  /** Onaylı öğretmenlerin adları, virgülle */
  teacher_name: string;
  teachers: ClassroomTeacher[];
  name: string;
  grade: number | null;
  invite_code: string;
  created_at: string;
  /** Seçilmemişse null */
  kurum: SinifKurumu | null;
  members: ClassroomMember[];
}

export interface StudentEnrolledClassroom {
  classroom_id: string;
  name: string;
  grade: number | null;
  teacher_name: string;
  joined_at: string;
  /** Sınıfın kurumunun adı (yoksa null) */
  school_name?: string | null;
  /** Öğrencinin varsayılan okulu ve şubesi bu sınıf mı? (resmî okul önce) */
  varsayilan?: boolean;
}