import { useEffect, useState } from 'react';
import { onayDurumu, onayliBiliniyor } from '../services/kvkkService';
import type { KvkkRol } from '../services/kvkkService';
import type { UserRole } from '../types/auth';

/**
 * Oturumdaki hesabın KVKK onayı eksikse istenecek rolü döndürür.
 * Sunucuya ulaşılamazsa engellemez (sınava girişi kilitlemesin); sonraki
 * açılışta yeniden sorulur. Yöneticiye sorulmaz.
 */
export function useKvkkDurumu(
  userId: string | null,
  rol: UserRole | undefined
): { eksikRol: KvkkRol | null; tamamla: () => void } {
  const [eksik, setEksik] = useState<string | null>(null);
  const sorulacakRol = rol === 'student' || rol === 'teacher' ? rol : null;

  useEffect(() => {
    if (!userId || !sorulacakRol) return;
    if (onayliBiliniyor(userId, sorulacakRol)) return;

    let iptal = false;
    const denetle = async () => {
      for (let deneme = 0; deneme < 4 && !iptal; deneme++) {
        try {
          const durum = await onayDurumu(userId, sorulacakRol);
          if (durum === 'OGRETMEN_BEKLENIYOR') {
            // Rol bu sürede öğretmene dönerse bu denetim iptal olur
            await new Promise((r) => setTimeout(r, 5000));
          }
          if (!iptal) {
            setEksik(durum === 'TAM' ? null : `${userId}:${sorulacakRol}`);
          }
          return;
        } catch {
          await new Promise((r) => setTimeout(r, 1500 * 2 ** deneme));
        }
      }
    };
    void denetle();
    return () => {
      iptal = true;
    };
  }, [userId, sorulacakRol]);

  return {
    eksikRol:
      sorulacakRol && eksik === `${userId}:${sorulacakRol}`
        ? sorulacakRol
        : null,
    tamamla: () => setEksik(null),
  };
}
