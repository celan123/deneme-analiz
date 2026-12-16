import { useEffect, useState } from 'react';
import { fetchMySchool, type School } from '../services/schoolService';
import type { UserRole } from '../types/auth';

export type OkulDurumu = 'YOK' | 'KODSUZ';

/**
 * Öğretmenin okul bilgisi eksikse ekranın açılmasını ister.
 * YOK: okul hiç girilmemiş (ekran zorunlu). KODSUZ: okul var ama kurum kodu
 * eksik (ekran "Sonra" ile geçilebilir). Okunamazsa engellemez.
 * Yöneticiye ve öğrenciye sorulmaz.
 */
export function useOkulDurumu(
  userId: string | null,
  rol: UserRole | undefined
): {
  durum: OkulDurumu | null;
  okul: School | null;
  tamamla: () => void;
} {
  const [sonuc, setSonuc] = useState<{
    anahtar: string;
    durum: OkulDurumu | null;
    okul: School | null;
  } | null>(null);
  const anahtar = userId && rol === 'teacher' ? userId : null;

  useEffect(() => {
    if (!anahtar) return;
    let iptal = false;
    fetchMySchool(anahtar)
      .then((okul) => {
        if (iptal) return;
        const durum: OkulDurumu | null = !okul
          ? 'YOK'
          : okul.kurum_kodu
            ? null
            : 'KODSUZ';
        setSonuc({ anahtar, durum, okul });
      })
      .catch(() => {
        /* okul okunamazsa öğretmen engellenmez; sonraki açılışta sorulur */
      });
    return () => {
      iptal = true;
    };
  }, [anahtar]);

  const gecerli = sonuc && sonuc.anahtar === anahtar ? sonuc : null;
  return {
    durum: gecerli?.durum ?? null,
    okul: gecerli?.okul ?? null,
    tamamla: () =>
      setSonuc((o) => (o ? { ...o, durum: null } : o)),
  };
}
