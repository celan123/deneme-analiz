import type { Student, StudentAnswer } from '../types/exam';
import { submitStudentExam } from './examService';

/**
 * Teslim edilen ama sunucuya ulaştığı henüz doğrulanmayan sınavlar. Sunucu
 * onaylayana kadar tarayıcıda durur; sayfa kapansa da lobi veya sınav ekranı
 * aynı öğrenci kimliğiyle yeniden gönderir, bu yüzden çift kayıt oluşmaz.
 */
export interface PendingSubmission {
  examId: string;
  examTitle: string;
  userId: string | null;
  student: Student;
  answers: StudentAnswer[];
  savedAt: number;
}

const KEY_PREFIX = 'arma_pending_submit_v1_';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const userPrefix = (userId: string | null | undefined) =>
  `${KEY_PREFIX}${userId ?? 'anon'}_`;

const buildKey = (userId: string | null | undefined, examId: string) =>
  `${userPrefix(userId)}${examId}`;

function readKey(key: string): PendingSubmission | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingSubmission>;
    if (
      !parsed.examId ||
      !parsed.student?.id ||
      !Array.isArray(parsed.answers) ||
      typeof parsed.savedAt !== 'number' ||
      Date.now() - parsed.savedAt > MAX_AGE_MS
    ) {
      window.localStorage.removeItem(key);
      return null;
    }
    return parsed as PendingSubmission;
  } catch {
    return null;
  }
}

/** Kayıt tarayıcıya yazılabildiyse true döner. */
export function savePendingSubmission(item: PendingSubmission): boolean {
  try {
    window.localStorage.setItem(
      buildKey(item.userId, item.examId),
      JSON.stringify(item)
    );
    return true;
  } catch {
    return false;
  }
}

export function loadPendingSubmission(
  userId: string | null | undefined,
  examId: string
): PendingSubmission | null {
  return readKey(buildKey(userId, examId));
}

export function clearPendingSubmission(
  userId: string | null | undefined,
  examId: string
): void {
  try {
    window.localStorage.removeItem(buildKey(userId, examId));
  } catch {
    // Sessiz geç
  }
}

export function listPendingSubmissions(userId: string): PendingSubmission[] {
  try {
    const prefix = userPrefix(userId);
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key?.startsWith(prefix)) keys.push(key);
    }
    return keys
      .map(readKey)
      .filter((item): item is PendingSubmission => item !== null);
  } catch {
    return [];
  }
}

/** Bekleyen teslimleri gönderir; gönderilemeyenleri geri döndürür. */
export async function flushPendingSubmissions(
  userId: string
): Promise<{ sent: number; remaining: PendingSubmission[] }> {
  let sent = 0;
  for (const item of listPendingSubmissions(userId)) {
    try {
      await submitStudentExam(item.student, item.answers, userId);
      clearPendingSubmission(userId, item.examId);
      sent++;
    } catch {
      // Kayıt tarayıcıda kalır; sonraki denemede gönderilir
    }
  }
  return { sent, remaining: listPendingSubmissions(userId) };
}
