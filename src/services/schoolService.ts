import { supabase } from '../lib/supabase';

/** OKUL: MEB kurum kodu zorunlu. KURS: kurs, çalışma salonu, etüt merkezi. */
export type KurumTuru = 'OKUL' | 'KURS';

export interface School {
  id: string;
  tur: KurumTuru;
  kurum_kodu: string | null;
  ad: string;
  il: string;
  ilce: string;
}

export interface KurumGirdisi {
  tur: KurumTuru;
  il: string;
  ilce: string;
  ad: string;
  kurumKodu: string;
}

const KURUM_ALANLARI = 'id, tur, kurum_kodu, ad, il, ilce';

/** Öğretmenin bağlı olduğu kurumlar (ada göre). */
export async function fetchMySchools(userId: string): Promise<School[]> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { data, error } = await supabase
    .from('teacher_schools')
    .select(`school:schools(${KURUM_ALANLARI})`)
    .eq('teacher_id', userId);
  if (error) throw error;
  const list: School[] = [];
  for (const row of (data ?? []) as { school: School | School[] | null }[]) {
    const s = Array.isArray(row.school) ? row.school[0] : row.school;
    if (s) list.push(s);
  }
  return list.sort((a, b) => a.ad.localeCompare(b.ad, 'tr'));
}

/** Bir ilçenin kodu kayıtlı okulları (ada göre); listeden seçim için. */
export async function fetchIlceOkullari(il: string, ilce: string): Promise<School[]> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { data, error } = await supabase
    .from('schools')
    .select(KURUM_ALANLARI)
    .eq('tur', 'OKUL')
    .eq('il', il)
    .eq('ilce', ilce)
    .not('kurum_kodu', 'is', null)
    .order('ad');
  if (error) throw error;
  return ((data ?? []) as School[]).sort((a, b) => a.ad.localeCompare(b.ad, 'tr'));
}

/** Öğretmenin kurumlarına ekler; aynı kod (ya da aynı adlı kodsuz kurs) varsa ona bağlar. */
export async function addMySchool(k: KurumGirdisi): Promise<School> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { data, error } = await supabase.rpc('add_my_school', {
    p_tur: k.tur,
    p_il: k.il,
    p_ilce: k.ilce,
    p_ad: k.ad,
    p_kurum_kodu: k.kurumKodu,
  });
  if (error) throw error;
  return data as School;
}

/** Kodsuz açılmış bir kurumun kodunu ve bilgilerini tamamlar. */
export async function completeMySchool(
  schoolId: string,
  k: Omit<KurumGirdisi, 'tur'>
): Promise<School> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { data, error } = await supabase.rpc('complete_my_school', {
    p_school_id: schoolId,
    p_il: k.il,
    p_ilce: k.ilce,
    p_ad: k.ad,
    p_kurum_kodu: k.kurumKodu,
  });
  if (error) throw error;
  return data as School;
}

/** Kurumu öğretmenin listesinden çıkarır (bağlı sınıfı varsa sunucu reddeder). */
export async function removeMySchool(schoolId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { error } = await supabase.rpc('remove_my_school', {
    p_school_id: schoolId,
  });
  if (error) throw error;
}

/** Sunucunun Türkçe doğrulama mesajını göster; diğer hatalarda genel metin. */
export function kurumHataMetni(err: unknown): string {
  const mesaj = (err as { message?: string })?.message ?? '';
  return /kurum|okul|boş bırakılamaz|kodu|sınıfınız/i.test(mesaj)
    ? mesaj
    : 'Kaydedilemedi. Bağlantınızı kontrol edip yeniden deneyin.';
}

export function kurumEtiketi(s: Pick<School, 'ad' | 'ilce' | 'il'>): string {
  return `${s.ad} (${s.ilce} / ${s.il})`;
}
