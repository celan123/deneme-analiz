import { supabase } from '../lib/supabase';

export interface School {
  id: string;
  kurum_kodu: string | null;
  ad: string;
  il: string;
  ilce: string;
}

/** Giriş yapan kişinin bağlı olduğu okul (yoksa null). */
export async function fetchMySchool(userId: string): Promise<School | null> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { data, error } = await supabase
    .from('profiles')
    .select('school_id, schools(id, kurum_kodu, ad, il, ilce)')
    .eq('id', userId)
    .single();
  if (error) throw error;
  const okul = (data as { schools: School | School[] | null } | null)?.schools;
  if (Array.isArray(okul)) return okul[0] ?? null;
  return okul ?? null;
}

/** Öğretmen okulunu kaydeder; aynı kurum kodlu okul varsa ona bağlanır. */
export async function saveMySchool(params: {
  il: string;
  ilce: string;
  ad: string;
  kurumKodu: string;
}): Promise<School> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { data, error } = await supabase.rpc('set_my_school', {
    p_il: params.il,
    p_ilce: params.ilce,
    p_ad: params.ad,
    p_kurum_kodu: params.kurumKodu,
  });
  if (error) throw error;
  return data as School;
}
