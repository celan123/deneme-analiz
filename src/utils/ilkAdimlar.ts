import type { ClassroomWithDetails, SchoolClassroom } from '../types/classroom';
import type { Exam } from '../types/exam';
import { getExamScheduleState, sinavBittiMi } from './examSchedule';
import { gunVeSaat, odevMi } from './odev';
import { trGunAdi, trSaat } from './sinavDuyurusu';

export type IlkAdimId = 'SINIF' | 'OGRENCI' | 'SINAV' | 'YOKLAMA' | 'SONUC';

export interface IlkAdim {
  id: IlkAdimId;
  baslik: string;
  aciklama: string;
  tamam: boolean;
  /** Adımın ekranını açan düğme; henüz yapılamıyorsa null */
  dugme: string | null;
  /** Davet mesajı açılacak sınıf; birden çok sınıf varsa seçim öğretmenindir */
  sinif?: ClassroomWithDetails;
  /** Yoklama ve sonuç düğmelerinin açacağı sınav */
  sinav?: Exam;
}

/** Sunucudaki veriden anlaşılmayanlar; öğretmenin cihazında saklanır */
export interface IlkAdimKaydi {
  /** Sınav başladıktan sonra bir yoklama açıldı */
  yoklama?: boolean;
  /** Bitmiş bir sınavın analizi açıldı */
  sonuc?: boolean;
  /** Kart tek satıra küçültüldü */
  kucuk?: boolean;
  /** Bütün adımlar bitti ve kart kapatıldı */
  kapandi?: boolean;
}

/** Bu kadar sınavının sonucunu almış öğretmene kart gösterilmez */
const DENEYIMLI_SINAV = 2;

const katilan = (ex: Exam) => (ex.official_count ?? 0) + (ex.guest_count ?? 0);

export const sonucuHazir = (ex: Exam, simdiMs?: number) =>
  katilan(ex) > 0 && sinavBittiMi(ex, simdiMs);

const evre = (ex: Exam, simdiMs: number) =>
  ex.status === 'CLOSED' ? 'ENDED' : getExamScheduleState(ex, simdiMs).phase;

/** Süren sınav, yoksa saati en yakın olan, yoksa katılanı olan biten sınav */
function yoklamaSinavi(sinavlar: Exam[], simdiMs: number): Exam | undefined {
  const adaylar = sinavlar.filter(
    (ex) => ex.assigned_classroom_ids?.length || ex.classroom_id
  );
  const evredeki = (aranan: string) =>
    adaylar.filter((ex) => evre(ex, simdiMs) === aranan);
  const yaklasanlar = evredeki('UPCOMING').sort(
    (a, b) =>
      new Date(a.starts_at ?? 0).getTime() - new Date(b.starts_at ?? 0).getTime()
  );
  return (
    evredeki('LIVE')[0] ??
    yaklasanlar[0] ??
    evredeki('ALWAYS_OPEN')[0] ??
    evredeki('ENDED').find((ex) => katilan(ex) > 0)
  );
}

/**
 * Yeni öğretmenin ilk sınavına kadar izleyeceği beş adım. İlk üçü sınıf,
 * öğrenci ve sınav verisinden, son ikisi açılan ekranlardan işaretlenir.
 * null: öğretmen sistemi biliyor, kart gösterilmez.
 */
export function ilkAdimlar({
  teacherId,
  siniflar,
  kurumdakiSiniflar,
  sinavlar,
  kayit,
  simdiMs,
}: {
  teacherId: string;
  siniflar: ClassroomWithDetails[];
  /** Öğretmenin kurumunda açılmış, henüz katılmadığı sınıflar */
  kurumdakiSiniflar: SchoolClassroom[];
  sinavlar: Exam[];
  kayit: IlkAdimKaydi;
  simdiMs: number;
}): IlkAdim[] | null {
  const siniflarim = siniflar.filter((c) =>
    c.teachers.some((t) => t.teacher_id === teacherId && t.durum === 'ONAYLI')
  );
  const sinavlarim = sinavlar.filter(
    (ex) => ex.owner_id === teacherId && ex.status !== 'DRAFT'
  );
  const sonuclular = sinavlarim.filter((ex) => sonucuHazir(ex, simdiMs));
  if (kayit.kapandi || sonuclular.length >= DENEYIMLI_SINAV) return null;

  const sinifVar = siniflarim.length > 0;
  const ogrenciVar = siniflarim.some((c) => c.members.length > 0);
  // Kimsenin girmediği, süresi geçmiş sınav sayılmaz: yenisi hazırlanmalı
  const sinavVar = sinavlarim.some(
    (ex) => katilan(ex) > 0 || evre(ex, simdiMs) !== 'ENDED'
  );
  const yoklanan = yoklamaSinavi(sinavlarim, simdiMs);
  const yoklananEvre = yoklanan && evre(yoklanan, simdiMs);
  const sonuclu = sonuclular[0];
  const sonucuBeklenen = sonuclu ?? yoklanan;

  return [
    {
      id: 'SINIF',
      baslik: 'Sınıfını aç',
      tamam: sinifVar,
      ...(kurumdakiSiniflar.some((r) => r.my_status === 'BEKLIYOR')
        ? {
            aciklama:
              'Katılma isteğin onay bekliyor. Sınıfın öğretmeni onaylayınca sınıf senin de olur.',
            dugme: 'Sınıflara bak',
          }
        : kurumdakiSiniflar.length > 0
          ? {
              aciklama:
                'Kurumunda açılmış sınıflar var. Seninki de listedeyse katılma isteği gönder, değilse yenisini aç.',
              dugme: 'Sınıflara bak',
            }
          : {
              aciklama:
                'Sınıfının adını yaz, örneğin 5‑A. Öğrencilerin katılacağı kod hemen hazır olur.',
              dugme: 'Sınıf aç',
            }),
    },
    {
      id: 'OGRENCI',
      baslik: 'Öğrencilerini çağır',
      tamam: ogrenciVar,
      ...(siniflarim.length > 1
        ? {
            aciklama:
              'Her sınıfın kartındaki yeşil düğme hazır davet mesajını açar. Sınıfın WhatsApp grubuna gönder.',
            dugme: 'Sınıflarıma git',
          }
        : {
            aciklama:
              'Hazır davet mesajını sınıfın WhatsApp grubuna gönder. Öğrenciler mesajdaki kodla katılır.',
            dugme: sinifVar ? 'Davet mesajını aç' : null,
            sinif: siniflarim[0],
          }),
    },
    {
      id: 'SINAV',
      baslik: 'Sınavını hazırla',
      tamam: sinavVar,
      aciklama:
        'Dersi, konuyu ve soru sayısını seç. Sorular havuzdan gelir, hepsini sen onaylarsın.',
      dugme: sinifVar ? 'Sınav hazırla' : null,
    },
    {
      id: 'YOKLAMA',
      tamam: Boolean(kayit.yoklama),
      ...(yoklanan && odevMi(yoklanan)
        ? {
            baslik: 'Ödevi kimlerin yaptığına bak',
            aciklama:
              yoklanan.starts_at && yoklananEvre === 'UPCOMING'
                ? `Ödevin açılışı: ${gunVeSaat(yoklanan.starts_at)}. Öğrenciler yaptıkça buradan izle.`
                : 'Kim teslim etti, kim yarım bıraktı, kim hiç başlamadı; hepsini görürsün.',
            dugme: 'Yapanları gör',
          }
        : {
            baslik: 'Sınav sırasında yoklamaya bak',
            aciklama:
              yoklanan?.starts_at && yoklananEvre === 'UPCOMING'
                ? `Sınavın ${trGunAdi(yoklanan.starts_at)}, saat ${trSaat(yoklanan.starts_at)}. O sırada kimin girdiğini buradan izle.`
                : yoklananEvre === 'ENDED'
                  ? 'Sınava kimin girmediğini, kimin teslim etmediğini gör.'
                  : 'Kim bekleme odasında, kim çözüyor, kim teslim etti; hepsini canlı görürsün.',
            dugme: !yoklanan
              ? null
              : yoklananEvre === 'UPCOMING'
                ? 'Bekleme odasını aç'
                : 'Yoklamayı aç',
          }),
      sinav: yoklanan,
    },
    {
      id: 'SONUC',
      baslik: 'Sonuçları incele',
      tamam: Boolean(kayit.sonuc),
      aciklama: `${
        sonucuBeklenen && odevMi(sonucuBeklenen)
          ? 'Son teslimden sonra'
          : 'Sınav bitince'
      } sınıfın hangi kazanımda zorlandığını ve her öğrencinin karnesini görürsün.`,
      dugme: sonuclu ? 'Analizi aç' : null,
      sinav: sonuclu,
    },
  ];
}

const KAYIT_ANAHTARI = 'arma_ilk_adimlar_';

export function ilkAdimKaydiniOku(teacherId: string): IlkAdimKaydi {
  try {
    const ham = localStorage.getItem(KAYIT_ANAHTARI + teacherId);
    return ham ? ((JSON.parse(ham) ?? {}) as IlkAdimKaydi) : {};
  } catch {
    return {};
  }
}

export function ilkAdimKaydiniYaz(teacherId: string, kayit: IlkAdimKaydi): void {
  try {
    localStorage.setItem(KAYIT_ANAHTARI + teacherId, JSON.stringify(kayit));
  } catch {
    // Depolama kapalıysa son iki adım sonraki girişte yeniden görünür
  }
}
