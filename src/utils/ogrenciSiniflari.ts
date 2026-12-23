import type { KurumTuru } from '../services/schoolService';

export interface KurumOzeti {
  id: string;
  ad: string;
  tur: KurumTuru;
  ilce: string;
}

export const turAdi = (kurum: Pick<KurumOzeti, 'tur'>): string =>
  kurum.tur === 'OKUL' ? 'Okul' : 'Kurs / Çalışma Salonu';

/** Öğrencinin katıldığı sınıf: adı şubesi, kurumu okulu sayılır. */
export interface OgrenciSinifi {
  classroom_id: string;
  ad: string;
  kurum: KurumOzeti | null;
  joined_at: string;
}

/** Resmî okul önce, kurs ve çalışma salonu sonra, kurumu olmayan en sonda. */
const kurumSirasi = (kurum: KurumOzeti | null): number =>
  kurum === null ? 2 : kurum.tur === 'OKUL' ? 0 : 1;

export const okullarOnce = (
  a: KurumOzeti | null,
  b: KurumOzeti | null
): number => kurumSirasi(a) - kurumSirasi(b);

/**
 * Öğrencinin sınıfları; ilki varsayılan okulu ve şubesidir. Resmî okulun
 * sınıfı kursunkinden önce gelir, eşitlikte en son katıldığı sınıf öne geçer.
 * Aynı kural get_my_classrooms fonksiyonunda da vardır
 * (supabase/sql/2026-12-23_ogrenci_varsayilan_kurum.sql).
 */
export const varsayilanSinifOnce = (
  siniflar: OgrenciSinifi[]
): OgrenciSinifi[] =>
  [...siniflar].sort(
    (a, b) =>
      okullarOnce(a.kurum, b.kurum) ||
      Date.parse(b.joined_at) - Date.parse(a.joined_at)
  );
