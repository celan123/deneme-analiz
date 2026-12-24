import type { Exam } from '../types/exam';
import { fromDatetimeLocalValue, toDatetimeLocalValue } from './examSchedule';
import { trGunAdi, trSaat } from './sinavDuyurusu';

const DK_MS = 60_000;

/**
 * Ödevde çözme süresi yoktur, tek sınır son teslimdir. Veritabanında ayrı bir
 * tür tutulmaz: ödev, süresi bir yıl yazılan sınavdır. Sunucu öğrencinin
 * bitişini "başladığı an + süre" ile sınavın bitişinden hangisi erkense ona
 * koyar; süre bu kadar uzun olunca herkesin bitişi son teslim olur.
 */
export const ODEV_SURESI_DK = 365 * 24 * 60;

/** Sınavın süresi en çok 240 dakikadır; bir günden uzun süre ödevi gösterir. */
export function odevMi(exam: Pick<Exam, 'duration_minutes'>): boolean {
  return (exam.duration_minutes ?? 0) >= 24 * 60;
}

/** Ekrandaki "sınav" sözcüğünün, ödevde "ödev"e dönen hâlleri */
export function sinavSozleri(odev: boolean) {
  return odev
    ? { Ad: 'Ödev', ad: 'ödev', Adi: 'Ödevi', adi: 'ödevi', Ada: 'Ödeve', ada: 'ödeve', Adin: 'Ödevin' }
    : { Ad: 'Sınav', ad: 'sınav', Adi: 'Sınavı', adi: 'sınavı', Ada: 'Sınava', ada: 'sınava', Adin: 'Sınavın' };
}

/** "27 Aralık Pazar, 21.00" */
export const gunVeSaat = (iso: string) => `${trGunAdi(iso)}, ${trSaat(iso)}`;

/** "2 gün 4 saat", "5 saat", "35 dakika" */
export function kalanSure(ms: number): string {
  const dk = Math.floor(ms / DK_MS);
  if (dk < 1) return '1 dakikadan az';
  if (dk < 60) return `${dk} dakika`;
  const saat = Math.floor(dk / 60);
  if (saat < 24) {
    return saat < 3 && dk % 60 > 0 ? `${saat} saat ${dk % 60} dakika` : `${saat} saat`;
  }
  const gun = Math.floor(saat / 24);
  return saat % 24 > 0 ? `${gun} gün ${saat % 24} saat` : `${gun} gün`;
}

// ---------------------------------------------------------------------------
// Sihirbazda son teslim seçimi (değerler datetime-local, cihaz saatiyle)
// ---------------------------------------------------------------------------

/** Bugünden `gun` gün sonraki akşam 21.00 */
function aksam(simdiMs: number, gun: number): string {
  const d = new Date(simdiMs);
  d.setDate(d.getDate() + gun);
  d.setHours(21, 0, 0, 0);
  return toDatetimeLocalValue(d.toISOString());
}

/** Pazara kalan gün; bugün pazarsa 7 */
const pazaraKalan = (simdiMs: number) => 7 - new Date(simdiMs).getDay();

/** Perşembeden sonra verilen ödev hafta sonuna, diğerleri ertesi akşama */
export function onerilenTeslim(simdiMs: number): string {
  const pazar = pazaraKalan(simdiMs);
  return aksam(simdiMs, pazar <= 3 ? pazar : 1);
}

/** "Başka bir zaman" seçilince gelen açılış: yarın 09.00 */
export function onerilenAcilis(simdiMs: number): string {
  return `${aksam(simdiMs, 1).slice(0, 10)}T09:00`;
}

/** Yanlış girilen saate karşı: ödev en az bir saat açık kalır */
const EN_KISA_ODEV_MS = 60 * DK_MS;

/** Tek dokunuşla seçilen son teslim günleri */
export function teslimSecenekleri(
  simdiMs: number
): { etiket: string; deger: string }[] {
  const pazar = pazaraKalan(simdiMs);
  const buAksam = aksam(simdiMs, 0);
  const yetisir = new Date(buAksam).getTime() - simdiMs >= EN_KISA_ODEV_MS;
  return [
    ...(yetisir ? [{ etiket: 'Bu akşam 21.00', deger: buAksam }] : []),
    { etiket: 'Yarın 21.00', deger: aksam(simdiMs, 1) },
    // Cumartesi günü yarın zaten pazardır, pazar günü ise bir hafta sonra
    ...(pazar > 1 && pazar < 7
      ? [{ etiket: 'Pazar 21.00', deger: aksam(simdiMs, pazar) }]
      : []),
    { etiket: 'Bir hafta sonra', deger: aksam(simdiMs, 7) },
  ];
}

export interface OdevZamani {
  startsAt: string | null;
  endsAt: string | null;
  /** Öğretmene gösterilecek eksik; null ise saatler uygundur */
  sorun: string | null;
}

/** Sihirbazda girilen açılış ve son teslimden sınavın saatleri */
export function odevZamani(
  secim: {
    odevHemen: boolean;
    odevAcilis: string;
    odevTeslim: string;
  },
  simdiMs: number
): OdevZamani {
  const endsAt = fromDatetimeLocalValue(secim.odevTeslim);
  const acilis = secim.odevHemen
    ? null
    : fromDatetimeLocalValue(secim.odevAcilis);
  // Hemen açılan ödev, içinde bulunulan dakikanın başından açık sayılır
  const simdi = new Date(simdiMs - (simdiMs % DK_MS)).toISOString();
  const startsAt =
    acilis && new Date(acilis).getTime() > simdiMs ? acilis : simdi;

  const sonuc = (sorun: string | null): OdevZamani => ({ startsAt, endsAt, sorun });
  if (!endsAt) return sonuc('Son teslim gününü ve saatini gir.');
  if (!secim.odevHemen && !acilis) {
    return sonuc('Ödevin açılacağı günü ve saati gir.');
  }
  const teslimMs = new Date(endsAt).getTime();
  if (teslimMs <= simdiMs) return sonuc('Son teslim geçmişte kalıyor.');
  const acikMs = teslimMs - new Date(startsAt).getTime();
  if (acikMs <= 0) return sonuc('Son teslim, açılıştan sonra olmalı.');
  if (acikMs < EN_KISA_ODEV_MS) {
    return sonuc('Ödev en az 1 saat açık kalmalı.');
  }
  return sonuc(null);
}
