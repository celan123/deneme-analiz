import { supabase } from '../lib/supabase';
import { generateExamCode } from '../utils/codeGenerator';

/** Karşılama mesajı; metinler öneriyle birlikte veritabanında durur */
export interface OneriMesaji {
  /** "Ömer Faruk Hocam" */
  hitap?: string;
  tesekkur?: string;
  sayilar?: { deger: string; etiket: string }[];
  gorduklerimiz?: string[];
  yaptiklarimiz?: string[];
  yeniSinav?: string;
}

export interface SinavOnerisi {
  id: string;
  baslik: string;
  ders: string;
  sinif: number;
  sure_dakika: number;
  konular: string;
  mesaj: OneriMesaji;
  soru_idleri: string[];
  yedek_idleri: string[];
  sinif_idleri: string[];
  /** true: yalnızca ekranı görmek için; onaylansa da sınav açılmaz */
  onizleme: boolean;
  /** Doluysa öneri ödevdir; değer, önerilen son teslimdir */
  son_teslim: string | null;
}

/** Öğretmenin onay bekleyen sınav önerileri */
export async function bekleyenOneriler(
  ogretmenId: string
): Promise<SinavOnerisi[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('sinav_onerileri')
    .select(
      'id, baslik, ders, sinif, sure_dakika, konular, mesaj, soru_idleri, yedek_idleri, sinif_idleri, onizleme, son_teslim'
    )
    // Yönetici hepsini okuyabilir; ekranda yalnızca kendine tanımlananlar
    .eq('ogretmen_id', ogretmenId)
    .eq('durum', 'BEKLIYOR')
    .order('created_at', { ascending: true })
    .limit(20);
  if (error) throw error;
  return (data ?? []) as SinavOnerisi[];
}

export interface OneriYayini {
  oneriId: string;
  soruIdleri: string[];
  sinifIdleri: string[];
  baslik: string;
  /** Saatli sınav ya da son teslime kadar açık ödev */
  zaman:
    | { baslangicIso: string; sureDakika: number }
    | { sonTeslimIso: string };
}

/** Öneriyi öğretmenin adına yayınlar; sınavın id'sini döndürür. */
export async function oneriyiYayinla(y: OneriYayini): Promise<string> {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  for (let deneme = 0; ; deneme++) {
    const ortak = {
      p_id: y.oneriId,
      p_sorular: y.soruIdleri,
      p_siniflar: y.sinifIdleri,
      p_baslik: y.baslik,
      p_kod: generateExamCode(deneme >= 5),
    };
    const { data, error } =
      'sonTeslimIso' in y.zaman
        ? await supabase.rpc('odev_onerisi_yayinla', {
            ...ortak,
            p_son_teslim: y.zaman.sonTeslimIso,
          })
        : await supabase.rpc('sinav_onerisi_yayinla', {
            ...ortak,
            p_baslangic: y.zaman.baslangicIso,
            p_sure: y.zaman.sureDakika,
          });
    if (!error) return (data as { exam_id: string }).exam_id;
    // 23505: sınav kodu başka sınavda var, yeni kodla yeniden dene
    if (error.code !== '23505' || deneme >= 7) throw error;
  }
}
