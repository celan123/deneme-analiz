import { supabase } from '../lib/supabase';

export interface AnketSorusu {
  id: string;
  /** TEK: bir seçenek, COK: birden çok seçenek, METIN: isteğe bağlı yazı */
  tur: 'TEK' | 'COK' | 'METIN';
  soru: string;
  aciklama?: string;
  secenekler?: string[];
  /** "Hiçbiri" gibi, başka seçenekle birlikte seçilemeyenler */
  tek_basina?: string[];
}

/** Soru id'si → seçilen seçenekler ya da yazılan metin */
export type AnketYanitlari = Record<string, string[] | string>;

export interface OgretmenAnketi {
  id: string;
  baslik: string;
  /** Metinler anketle birlikte veritabanında durur */
  mesaj: { hitap?: string; tesekkur?: string; rica?: string };
  sorular: AnketSorusu[];
  /** true: yalnızca ekranı görmek için; gönderilen yanıt kaydedilmez */
  onizleme: boolean;
  goruldu_at: string | null;
}

export interface AnketSonucu extends OgretmenAnketi {
  yanitlar: AnketYanitlari | null;
  yanitlandi_at: string | null;
  ogretmen: string;
}

const SUTUNLAR = 'id, baslik, mesaj, sorular, onizleme, goruldu_at';

/** Öğretmenin henüz doldurmadığı anketler */
export async function bekleyenAnketler(
  ogretmenId: string
): Promise<OgretmenAnketi[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('ogretmen_anketleri')
    .select(SUTUNLAR)
    // Yönetici hepsini okuyabilir; ekranda yalnızca kendine tanımlananlar
    .eq('ogretmen_id', ogretmenId)
    .is('yanitlandi_at', null)
    .order('created_at', { ascending: true })
    .limit(10);
  if (error) throw error;
  return (data ?? []) as OgretmenAnketi[];
}

/** Anket ekrana geldi: bir daha kendiliğinden açılmaz */
export async function anketGoruldu(id: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.rpc('anket_goruldu', { p_id: id });
  if (error) throw error;
}

export async function anketiYanitla(
  id: string,
  yanitlar: AnketYanitlari
): Promise<void> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  const { error } = await supabase.rpc('anket_yanitla', {
    p_id: id,
    p_yanitlar: yanitlar,
  });
  if (error) throw error;
}

/** Yönetici için: öğretmenlere gönderilen bütün anketler (önizlemeler hariç) */
export async function anketSonuclari(): Promise<AnketSonucu[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('ogretmen_anketleri')
    .select(`${SUTUNLAR}, yanitlar, yanitlandi_at, profil:profiles(full_name)`)
    .eq('onizleme', false)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []).map(({ profil, ...satir }) => ({
    ...satir,
    ogretmen:
      (Array.isArray(profil) ? profil[0] : profil)?.full_name ?? 'Öğretmen',
  })) as AnketSonucu[];
}
