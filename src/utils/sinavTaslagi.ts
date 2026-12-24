/** Çözülmekte olan sınavın cevapları bu cihazda bu anahtarla saklanır. */
export function buildDraftKey(
  examId: string,
  userId: string | undefined,
  isPreviewMode: boolean
): string {
  return `arma_exam_draft_v1_${examId}_${userId ?? 'anon'}_${isPreviewMode ? 'preview' : 'live'}`;
}

/**
 * Öğrencinin bu cihazda başlayıp teslim etmediği ödev: verdiği cevap sayısı
 * ve toplam soru sayısı. Başlamadıysa null.
 */
export function yarimKalan(
  examId: string,
  userId: string
): { cevap: number; soru: number | null } | null {
  try {
    const raw = window.localStorage.getItem(buildDraftKey(examId, userId, false));
    if (!raw) return null;
    const taslak = JSON.parse(raw) as {
      phase?: unknown;
      questionCount?: unknown;
      selectedAnswers?: Record<string, unknown>;
    };
    if (taslak.phase !== 'IN_PROGRESS') return null;
    return {
      cevap: Object.values(taslak.selectedAnswers ?? {}).filter(Boolean).length,
      soru:
        typeof taslak.questionCount === 'number' ? taslak.questionCount : null,
    };
  } catch {
    return null;
  }
}
