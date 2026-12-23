import type { SinifKurumu } from '../types/classroom';
import { okullarOnce } from './ogrenciSiniflari';

export interface BolunenSinif {
  name: string;
  kurum: SinifKurumu | null;
}

/** Bir kurum ve sınıfları; kurum null ise kurumu seçilmemiş sınıflardır. */
export interface KurumBolumu<T> {
  kurum: SinifKurumu | null;
  siniflar: T[];
}

export interface IlBolumu<T> {
  il: string;
  ilceler: { ilce: string; kurumlar: KurumBolumu<T>[] }[];
}

/**
 * Sınıfları kurumlarına ayırır: resmî okullar önce, kurslar sonra, kurumu
 * seçilmemişler en sonda. `kurumlar` verilirse sınıfı olmayan kurum da gelir.
 */
export function siniflariKurumlaraAyir<T extends BolunenSinif>(
  siniflar: T[],
  kurumlar: SinifKurumu[] = []
): KurumBolumu<T>[] {
  const bolumler = new Map<string | undefined, KurumBolumu<T>>(
    kurumlar.map((kurum) => [kurum.id, { kurum, siniflar: [] }])
  );
  for (const sinif of siniflar) {
    const bolum = bolumler.get(sinif.kurum?.id);
    if (bolum) bolum.siniflar.push(sinif);
    else {
      bolumler.set(sinif.kurum?.id, { kurum: sinif.kurum, siniflar: [sinif] });
    }
  }
  for (const { siniflar: liste } of bolumler.values()) {
    liste.sort((a, b) => a.name.localeCompare(b.name, 'tr', { numeric: true }));
  }
  return [...bolumler.values()].sort(
    (a, b) =>
      okullarOnce(a.kurum, b.kurum) ||
      (a.kurum?.ad ?? '').localeCompare(b.kurum?.ad ?? '', 'tr') ||
      // Aynı adlı okulların sırası her ekranda aynı olsun
      (a.kurum?.ilce ?? '').localeCompare(b.kurum?.ilce ?? '', 'tr') ||
      (a.kurum?.il ?? '').localeCompare(b.kurum?.il ?? '', 'tr')
  );
}

/** Kurumları il ve ilçelerine ayırır (ada göre); kurumu seçilmemişler gelmez. */
export function kurumlariIllereAyir<T>(
  bolumler: KurumBolumu<T>[]
): IlBolumu<T>[] {
  const iller = new Map<string, Map<string, KurumBolumu<T>[]>>();
  for (const bolum of bolumler) {
    if (!bolum.kurum) continue;
    const { il, ilce } = bolum.kurum;
    const ilceler = iller.get(il) ?? new Map<string, KurumBolumu<T>[]>();
    ilceler.set(ilce, [...(ilceler.get(ilce) ?? []), bolum]);
    iller.set(il, ilceler);
  }
  return [...iller]
    .sort(([a], [b]) => a.localeCompare(b, 'tr'))
    .map(([il, ilceler]) => ({
      il,
      ilceler: [...ilceler]
        .sort(([a], [b]) => a.localeCompare(b, 'tr'))
        .map(([ilce, kurumlar]) => ({ ilce, kurumlar })),
    }));
}

/**
 * Kurumların ekrana yazılan adları. Aynı adı taşıyanlar ilçesiyle, ilçe de
 * aynıysa iliyle ayrılır: "Atatürk Ortaokulu, Kurtalan".
 */
export const ayirtEdiciAdlar = (kurumlar: SinifKurumu[]): Map<string, string> =>
  new Map(
    kurumlar.map(({ id, ad, il, ilce }) => {
      const adaslar = kurumlar.filter((k) => k.ad === ad && k.id !== id);
      if (adaslar.length === 0) return [id, ad];
      const yer = adaslar.some((k) => k.ilce === ilce) ? `${ilce}/${il}` : ilce;
      return [id, `${ad}, ${yer}`];
    })
  );

/** Birden çok kurumun sınıfını gören kişiye sınıf adının yanında kurumu da yazılır. */
export const cokKurumlu = (siniflar: BolunenSinif[]): boolean =>
  new Set(siniflar.map((s) => s.kurum?.id)).size > 1;

/** Seçilen sınıfların adları; `kurumuYaz` ise "Okul adı: 5/A, 5/B · Kurs adı: 5/A" */
export function sinifAdlari(
  siniflar: BolunenSinif[],
  kurumuYaz: boolean
): string {
  const adlar = (liste: BolunenSinif[]) => liste.map((s) => s.name).join(', ');
  if (!kurumuYaz) return adlar(siniflar);
  const kurumAdlari = ayirtEdiciAdlar(siniflar.flatMap((s) => s.kurum ?? []));
  return siniflariKurumlaraAyir(siniflar)
    .map((b) => {
      const kurum = kurumAdlari.get(b.kurum?.id ?? '') ?? 'Kurumu seçilmemiş';
      return `${kurum}: ${adlar(b.siniflar)}`;
    })
    .join(' · ');
}
