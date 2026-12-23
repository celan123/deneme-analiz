import type { SinifKurumu } from '../types/classroom';
import type { OgrenciKurumlari, Student } from '../types/exam';
import { ayirtEdiciAdlar, siniflariKurumlaraAyir } from './sinifBolumleri';

/** Şube seçicisinin bir bölümü: ortak sınavda bir okul ve şubeleri */
export interface SubeBolumu {
  /** Sınava tek okul girdiyse null: okul adı yazılmaz */
  okul: string | null;
  /** Okulun bütün şubelerini seçen değer; okul bilinmiyorsa null */
  anahtar: string | null;
  ogrenciSayisi: number;
  subeler: { anahtar: string; ad: string }[];
}

/**
 * Sınava birden çok okul girdiyse öğrencilere okullu şubelerini ekler; iki
 * okulun 5-A'sı ayrı şube olur. Tek okulda liste olduğu gibi döner.
 */
export function subeleriOkullaAyir(
  ogrenciler: Student[],
  kurumlar: OgrenciKurumlari
): Student[] {
  const sinavdakiler = new Map<string, SinifKurumu>();
  for (const { id } of ogrenciler) {
    const kurum = kurumlar.get(id);
    if (kurum) sinavdakiler.set(kurum.id, kurum);
  }
  if (sinavdakiler.size < 2) return ogrenciler;

  const okullar = [...sinavdakiler.values()];
  const okulAdlari = ayirtEdiciAdlar(okullar);
  return ogrenciler.map((ogrenci) => {
    // Sınıfından ayrılmış öğrenci: sınav kaydındaki okul adı tek okulu
    // gösteriyorsa o okula yazılır
    const adiyla = okullar.filter((k) => k.ad === ogrenci.school_name);
    const kurum =
      kurumlar.get(ogrenci.id) ?? (adiyla.length === 1 ? adiyla[0] : null);
    return {
      ...ogrenci,
      sube: {
        anahtar: `${kurum?.id ?? ''}/${ogrenci.classroom}`,
        kurum,
        okul: okulAdlari.get(kurum?.id ?? '') ?? 'Okulu belli değil',
      },
    };
  });
}

/** Öğrenci seçilen şubede (ortak sınavda seçilen okulda) mı? */
export const seciliSubede = (ogrenci: Student, secim: string): boolean =>
  ogrenci.sube
    ? secim === ogrenci.sube.anahtar || secim === ogrenci.sube.kurum?.id
    : secim === ogrenci.classroom;

/** Tek satırda şube: "5-A", ortak sınavda "5-A · Okul adı" */
export const subeAdi = ({ classroom, sube }: Student): string =>
  sube ? `${classroom} · ${sube.okul}` : classroom;

/** Seçicinin bölümleri: ortak sınavda okul okul, tek okulda tek bölüm. */
export function subeBolumleri(ogrenciler: Student[]): SubeBolumu[] {
  const okullular = ogrenciler.flatMap(({ classroom, sube }) =>
    sube ? { name: classroom, kurum: sube.kurum, sube } : []
  );
  if (okullular.length === 0) {
    const adlar = [...new Set(ogrenciler.map((o) => o.classroom))].sort();
    return [
      {
        okul: null,
        anahtar: null,
        ogrenciSayisi: ogrenciler.length,
        subeler: adlar.map((ad) => ({ anahtar: ad, ad })),
      },
    ];
  }
  return siniflariKurumlaraAyir(okullular).map(({ kurum, siniflar }) => ({
    okul: siniflar[0].sube.okul,
    anahtar: kurum?.id ?? null,
    ogrenciSayisi: siniflar.length,
    subeler: [
      ...new Map(siniflar.map((s) => [s.sube.anahtar, s.name])),
    ].map(([anahtar, ad]) => ({ anahtar, ad })),
  }));
}
