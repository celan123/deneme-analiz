import { useEffect, useState } from 'react';
import { fetchOgrenciKurumlari } from '../services/examService';
import type { OgrenciKurumlari } from '../types/exam';

const BOS: OgrenciKurumlari = new Map();

/**
 * Sınavın sonuçlarındaki öğrencilerin kurumlarını okur. Gelene kadar boştur;
 * okunamazsa `yuklenemedi` true olur ve şubeler yalnızca adıyla ayrılır.
 */
export function useOgrenciKurumlari(examId: string): {
  kurumlar: OgrenciKurumlari;
  yuklenemedi: boolean;
} {
  const [sonuc, setSonuc] = useState<{
    examId: string;
    kurumlar: OgrenciKurumlari | null;
  } | null>(null);

  useEffect(() => {
    let iptal = false;
    fetchOgrenciKurumlari(examId)
      .catch(() => null)
      .then((kurumlar) => {
        if (!iptal) setSonuc({ examId, kurumlar });
      });
    return () => {
      iptal = true;
    };
  }, [examId]);

  const guncel = sonuc?.examId === examId ? sonuc : null;
  return {
    kurumlar: guncel?.kurumlar ?? BOS,
    yuklenemedi: guncel !== null && guncel.kurumlar === null,
  };
}
