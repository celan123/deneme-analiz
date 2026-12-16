import { useEffect, useState } from 'react';
import { fetchMySchools, type School } from '../services/schoolService';
import type { UserRole } from '../types/auth';

export type KurumDurumu = 'YOK' | 'KODSUZ';

/**
 * Öğretmenin kurum bilgisi eksikse kurum ekranının açılmasını ister.
 * YOK: hiç kurumu yok (ekran zorunlu). KODSUZ: kurum kodu eksik bir okulu var
 * ("Sonra" ile geçilebilir). Okunamazsa engellemez. Yöneticiye ve öğrenciye
 * sorulmaz.
 */
export function useKurumDurumu(
  userId: string | null,
  rol: UserRole | undefined
): {
  durum: KurumDurumu | null;
  kurumlar: School[];
  tamamla: () => void;
} {
  const [sonuc, setSonuc] = useState<{
    anahtar: string;
    durum: KurumDurumu | null;
    kurumlar: School[];
  } | null>(null);
  const anahtar = userId && rol === 'teacher' ? userId : null;

  useEffect(() => {
    if (!anahtar) return;
    let iptal = false;
    fetchMySchools(anahtar)
      .then((kurumlar) => {
        if (iptal) return;
        const durum: KurumDurumu | null =
          kurumlar.length === 0
            ? 'YOK'
            : kurumlar.some((k) => k.tur === 'OKUL' && !k.kurum_kodu)
              ? 'KODSUZ'
              : null;
        setSonuc({ anahtar, durum, kurumlar });
      })
      .catch(() => {
        /* okunamazsa öğretmen engellenmez; sonraki açılışta sorulur */
      });
    return () => {
      iptal = true;
    };
  }, [anahtar]);

  const gecerli = sonuc && sonuc.anahtar === anahtar ? sonuc : null;
  return {
    durum: gecerli?.durum ?? null,
    kurumlar: gecerli?.kurumlar ?? [],
    tamamla: () => setSonuc((o) => (o ? { ...o, durum: null } : o)),
  };
}
