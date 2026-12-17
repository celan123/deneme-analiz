import type { PostgrestError } from '@supabase/supabase-js';

/**
 * Supabase API'si tek istekte en çok 1000 satır döndürür; fazlası hata
 * vermeden kesilir. Büyüyebilen her liste bu yardımcıyla sayfa sayfa okunur.
 */
export const SAYFA_BOYUTU = 1000;

type SayfaYaniti<T> = PromiseLike<{
  data: T[] | null;
  error: PostgrestError | null;
}>;

/**
 * `sayfa(from, to)` sorguyu `.range(from, to)` ile kurup döndürmelidir.
 * Sayfalar arasında satır kaymaması için sorgu benzersiz bir sütunla
 * (ör. `id`) sıralanmış olmalıdır.
 */
export async function tumSayfalar<T>(
  sayfa: (from: number, to: number) => SayfaYaniti<T>
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += SAYFA_BOYUTU) {
    const { data, error } = await sayfa(from, from + SAYFA_BOYUTU - 1);
    if (error) throw error;
    const parca = data ?? [];
    for (const row of parca) rows.push(row);
    if (parca.length < SAYFA_BOYUTU) break;
  }
  return rows;
}

/** `.in()` filtresi uzun kimlik listelerinde URL sınırına takılmasın diye parçalar. */
export function parcala<T>(liste: T[], boyut = 100): T[][] {
  const parcalar: T[][] = [];
  for (let i = 0; i < liste.length; i += boyut) {
    parcalar.push(liste.slice(i, i + boyut));
  }
  return parcalar;
}
