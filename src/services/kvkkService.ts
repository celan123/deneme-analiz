import { KAYIT_BELGELERI } from '../content/kvkkMetinleri';
import { supabase } from '../lib/supabase';

export type KvkkRol = keyof typeof KAYIT_BELGELERI;

/** Rolün onaylaması gereken belgeler, güncel sürümleriyle */
export function gerekliBelgeler(rol: KvkkRol) {
  const { aydinlatma, onaylar } = KAYIT_BELGELERI[rol];
  return [aydinlatma, ...onaylar].map((b) => ({ belge: b.id, surum: b.surum }));
}

const onbellekAnahtari = (userId: string) => `arma_kvkk_${userId}`;
const imza = (rol: KvkkRol) => JSON.stringify(gerekliBelgeler(rol));

/** Onaylandığı bu cihazda biliniyorsa sunucuya sorulmaz */
export function onayliBiliniyor(userId: string, rol: KvkkRol): boolean {
  try {
    return localStorage.getItem(onbellekAnahtari(userId)) === imza(rol);
  } catch {
    return false;
  }
}

function onayliOlarakSakla(userId: string, rol: KvkkRol): void {
  try {
    localStorage.setItem(onbellekAnahtari(userId), imza(rol));
  } catch {
    // Depolama kapalıysa her açılışta sunucuya sorulur
  }
}

/**
 * OGRETMEN_BEKLENIYOR: hesap öğrenci görünüyor ama öğretmen metinleriyle
 * kaydolmuş; davet kodu o sırada doğrulanıyor olabilir.
 */
export async function onayDurumu(
  userId: string,
  rol: KvkkRol
): Promise<'TAM' | 'EKSIK' | 'OGRETMEN_BEKLENIYOR'> {
  if (!supabase) return 'TAM';
  const { data, error } = await supabase
    .from('kvkk_onaylari')
    .select('belge, surum')
    .eq('user_id', userId);
  if (error) throw error;

  const verilen = new Set(data.map((o) => `${o.belge}@${o.surum}`));
  const tam = (r: KvkkRol) =>
    gerekliBelgeler(r).every((b) => verilen.has(`${b.belge}@${b.surum}`));

  if (tam(rol)) {
    onayliOlarakSakla(userId, rol);
    return 'TAM';
  }
  return rol === 'student' && tam('teacher') ? 'OGRETMEN_BEKLENIYOR' : 'EKSIK';
}

export async function onaylariKaydet(
  userId: string,
  rol: KvkkRol,
  veliAd: string
): Promise<void> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { error } = await supabase.rpc('kvkk_onay_ver', {
    p_belgeler: gerekliBelgeler(rol),
    p_veli_ad: rol === 'student' ? veliAd.trim() : null,
  });
  if (error) throw error;
  onayliOlarakSakla(userId, rol);
}
