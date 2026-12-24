/** Türkiye saati yıl boyu UTC+3'tür; cihazın saat dilimi önemsenmez. */
const TR_FARK_MS = 3 * 60 * 60_000;
const GUN_MS = 24 * 60 * 60_000;

/** Bu saatten sonra aynı akşama sınav önerilmez */
const SON_ONERI_SAATI = 16;
const ONERILEN_SAAT = '20:00';

const trTarih = (ms: number) => new Date(ms + TR_FARK_MS);

/** ISO ya da ms → Türkiye saatiyle datetime-local değeri (YYYY-MM-DDTHH:mm) */
export function trYerelDeger(zaman: string | number): string {
  return trTarih(new Date(zaman).getTime()).toISOString().slice(0, 16);
}

/** Türkiye saatiyle yazılmış datetime-local değeri → ISO; geçersizse null */
export function trYerelDegerdenIso(deger: string): string | null {
  const d = new Date(`${deger}:00+03:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Saat 16.00'dan önceyse bu akşam, sonraysa ertesi akşam 20.00 */
export function onerilenBaslangic(simdiMs: number): string {
  const gun = trTarih(simdiMs).getUTCHours() < SON_ONERI_SAATI ? 0 : 1;
  return `${trYerelDeger(simdiMs + gun * GUN_MS).slice(0, 10)}T${ONERILEN_SAAT}`;
}

/** "22 Aralık Salı" */
export function trGunAdi(iso: string): string {
  const d = trTarih(new Date(iso).getTime());
  const gunAy = d.toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
  const gun = d.toLocaleDateString('tr-TR', { weekday: 'long', timeZone: 'UTC' });
  return `${gunAy} ${gun}`;
}

/** "22 Aralık" (sınav adının sonuna eklenir) */
export function trGunAy(iso: string): string {
  return trTarih(new Date(iso).getTime()).toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

export const trSaat = (iso: string) => trYerelDeger(iso).slice(11).replace(':', '.');

/** Bu süreden az kalınca bildirim yerine hatırlatma hazırlanır */
const HATIRLATMA_MS = 60 * 60_000;

export interface SinavMesajBilgisi {
  baslik: string;
  /** null: sınavın saati yok, her zaman açık */
  baslangicIso: string | null;
  bitisIso?: string | null;
  sureDakika?: number | null;
  soruSayisi?: number;
  konular?: string;
  siniflar: { ad: string; kod: string }[];
}

/** Mesajın sonunda, sınıfa katılmamış öğrenciler için kod satırları */
export function sinifKodlari(siniflar: { ad: string; kod: string }[]): string[] {
  if (siniflar.length === 0) return [];
  return [
    '',
    'Sınıfa henüz katılmadıysanız sınıf kodunuz:',
    ...siniflar.map((c) => `• ${c.ad}: *${c.kod}*`),
  ];
}

export type SinavMesajTuru = 'BILDIRIM' | 'HATIRLATMA' | 'BASLADI';

export function sinavMesajTuru(
  baslangicIso: string | null,
  simdiMs: number
): SinavMesajTuru {
  if (!baslangicIso) return 'BILDIRIM';
  const kalan = new Date(baslangicIso).getTime() - simdiMs;
  if (kalan <= 0) return 'BASLADI';
  return kalan < HATIRLATMA_MS ? 'HATIRLATMA' : 'BILDIRIM';
}

/**
 * Öğretmenin sınıf WhatsApp grubunda paylaşacağı hazır mesaj: sınavdan önce
 * bildirim, bir saatten az kalınca hatırlatma, sınav sürerken "sınav başladı".
 */
export function sinavMesaji(
  s: SinavMesajBilgisi,
  simdiMs: number
): { tur: SinavMesajTuru; metin: string } {
  const tur = sinavMesajTuru(s.baslangicIso, simdiMs);
  const saat = s.baslangicIso ? trSaat(s.baslangicIso) : '';
  const olcu = [
    s.soruSayisi ? `${s.soruSayisi} soru` : '',
    s.sureDakika ? `${s.sureDakika} dakika` : '',
  ]
    .filter(Boolean)
    .join(', ');
  const satirlar: string[] = [];

  if (tur === 'HATIRLATMA') {
    satirlar.push('⏰ *Sınava az kaldı!*', '', `📝 ${s.baslik}`, `🕗 Saat *${saat}*`);
    if (olcu) satirlar.push(`⏱️ ${olcu}`);
    satirlar.push(
      '',
      'Şimdi armalig.com adresine girin, sınavı açıp bekleme ekranında kalın. Sorular sınav saatinde açılacak.',
      '🔋 Telefonunuzun şarjını ve internetinizi kontrol edin.'
    );
  } else if (tur === 'BASLADI') {
    satirlar.push('🔔 *Sınav başladı!*', '', `📝 ${s.baslik}`);
    if (s.bitisIso) satirlar.push(`🕗 Bitiş saati: *${trSaat(s.bitisIso)}*`);
    satirlar.push('', 'Henüz girmeyenler armalig.com adresinden hemen girebilir.');
  } else {
    satirlar.push(`📝 *${s.baslik}*`, '');
    satirlar.push(
      s.baslangicIso
        ? `📅 ${trGunAdi(s.baslangicIso)}, saat *${saat}*`
        : '📅 Sınav açık, istediğiniz zaman girebilirsiniz.'
    );
    if (olcu) satirlar.push(`⏱️ ${olcu}`);
    if (s.konular) satirlar.push(`📚 Konular: ${s.konular}`);
    satirlar.push(
      '',
      '*Nasıl girilir?*',
      '1. armalig.com adresinden hesabınıza giriş yapın.'
    );
    if (s.baslangicIso) {
      satirlar.push(
        '2. Sınavı açıp bekleme ekranında kalın; sınav saatinde sorular açılır.',
        '3. Lütfen sınavdan 10 dakika önce hazır olun.'
      );
    } else {
      satirlar.push('2. Listeden sınavı açıp başlayın.');
    }
  }

  satirlar.push(...sinifKodlari(s.siniflar), '', 'Hepinize başarılar! 🌟');
  return { tur, metin: satirlar.join('\n') };
}
