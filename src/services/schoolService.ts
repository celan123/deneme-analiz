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

/** Kullanılan davet kodunun kurumu; davet eden öğretmenin adıyla */
export interface DavetKurumu extends School {
  davet_eden: string | null;
}

/** Davet koduna bağlı, henüz onaylanmamış kurum; yoksa null. */
export async function fetchDavetKurumu(): Promise<DavetKurumu | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('davet_kurumum');
  if (error) throw error;
  return (data as DavetKurumu | null) ?? null;
}

/** Davet kodundaki kurumu öğretmenin kurumlarına ekler. */
export async function davetKurumunuOnayla(): Promise<School> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { data, error } = await supabase.rpc('davet_kurumumu_onayla');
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

// ------------------------------------------------------------ kurum yöneticisi

export interface KurumOgretmeni {
  teacher_id: string;
  full_name: string;
  is_school_admin: boolean;
  class_count: number;
}

export interface KurumYoneticisiDaveti {
  id: string;
  code: string;
  expires_at: string;
  used_at: string | null;
  created_at: string;
  school_name: string;
  school_place: string;
  used_by_name: string | null;
}

type RpcSonucu = { ok: boolean; error?: string; code?: string; school_name?: string };

function baglanti() {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  return supabase;
}

/** Kullanıcının yöneticisi olduğu kurumların kimlikleri. */
export async function fetchMyAdminSchoolIds(userId: string): Promise<string[]> {
  const { data, error } = await baglanti()
    .from('school_admins')
    .select('school_id')
    .eq('user_id', userId);
  if (error) throw error;
  return (data ?? []).map((r: { school_id: string }) => r.school_id);
}

export async function fetchSchoolTeachers(schoolId: string): Promise<KurumOgretmeni[]> {
  const { data, error } = await baglanti().rpc('get_school_teachers', {
    p_school_id: schoolId,
  });
  if (error) throw error;
  return (data ?? []) as KurumOgretmeni[];
}

export async function removeSchoolTeacher(schoolId: string, teacherId: string): Promise<void> {
  const { error } = await baglanti().rpc('remove_school_teacher', {
    p_school_id: schoolId,
    p_teacher_id: teacherId,
  });
  if (error) throw error;
}

/** Site yöneticisi: bir kurumun yöneticisi için tek kullanımlık kod. */
export async function createSchoolAdminInvite(schoolId: string, hours: number): Promise<string> {
  const { data, error } = await baglanti().rpc('create_school_admin_invite', {
    p_school_id: schoolId,
    p_hours: hours,
  });
  if (error) throw error;
  const r = data as RpcSonucu | null;
  if (!r?.ok || !r.code) throw new Error(r?.error ?? 'Kod üretilemedi.');
  return r.code;
}

export async function listSchoolAdminInvites(): Promise<KurumYoneticisiDaveti[]> {
  const { data, error } = await baglanti().rpc('list_school_admin_invites');
  if (error) throw error;
  return (data ?? []) as KurumYoneticisiDaveti[];
}

/** Kodu kullanan öğretmen kurumun yöneticisi olur; kurum adını döner. */
export async function claimSchoolAdminInvite(code: string): Promise<string> {
  const { data, error } = await baglanti().rpc('claim_school_admin_invite', {
    p_code: code.trim().toUpperCase(),
  });
  if (error) throw error;
  const r = data as RpcSonucu | null;
  if (!r?.ok) throw new Error(r?.error ?? 'Kod doğrulanamadı.');
  return r.school_name ?? '';
}

/** Site yöneticisi kod üretirken kurum arar (ad, kod ya da ilçe). */
export async function searchSchools(aranan: string): Promise<School[]> {
  const q = aranan.trim().replace(/[%,()]/g, ' ');
  if (q.length < 2) return [];
  const { data, error } = await baglanti()
    .from('schools')
    .select(KURUM_ALANLARI)
    .or(`ad.ilike.%${q}%,kurum_kodu.ilike.${q}%,ilce.ilike.%${q}%`)
    .order('ad')
    .limit(20);
  if (error) throw error;
  return (data ?? []) as School[];
}
