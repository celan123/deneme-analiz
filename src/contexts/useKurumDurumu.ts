import { useEffect, useState } from 'react';
import {
  fetchDavetKurumu,
  fetchMySchools,
  type DavetKurumu,
  type School,
} from '../services/schoolService';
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
  /** Hiç kurumu yoksa: davet kodunun kurumu (yalnızca onay istenir) */
  davet: DavetKurumu | null;
  tamamla: () => void;
} {
  const [sonuc, setSonuc] = useState<{
    anahtar: string;
    durum: KurumDurumu | null;
    kurumlar: School[];
    davet: DavetKurumu | null;
  } | null>(null);
  const anahtar = userId && rol === 'teacher' ? userId : null;

  useEffect(() => {
    if (!anahtar) return;
    let iptal = false;
    fetchMySchools(anahtar)
      .then(async (kurumlar) => {
        // Davet kurumu okunamazsa öğretmen kurumunu kendisi ekler
        const davet =
          kurumlar.length === 0 ? await fetchDavetKurumu().catch(() => null) : null;
        if (iptal) return;
        const durum: KurumDurumu | null =
          kurumlar.length === 0
            ? 'YOK'
            : kurumlar.some((k) => k.tur === 'OKUL' && !k.kurum_kodu)
              ? 'KODSUZ'
              : null;
        setSonuc({ anahtar, durum, kurumlar, davet });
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
    davet: gecerli?.davet ?? null,
    tamamla: () => setSonuc((o) => (o ? { ...o, durum: null } : o)),
  };
}
