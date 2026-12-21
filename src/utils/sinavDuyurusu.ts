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

export interface SinavDuyurusu {
  baslik: string;
  baslangicIso: string;
  sureDakika: number;
  soruSayisi?: number;
  konular?: string;
  siniflar: { ad: string; kod: string }[];
}

/** Öğretmenin sınıf WhatsApp grubunda paylaşacağı hazır mesaj */
export function whatsappDuyurusu(s: SinavDuyurusu): string {
  const satirlar = [
    `📝 *${s.baslik}*`,
    '',
    `📅 ${trGunAdi(s.baslangicIso)}, saat *${trSaat(s.baslangicIso)}*`,
    `⏱️ ${s.soruSayisi ? `${s.soruSayisi} soru, ` : ''}${s.sureDakika} dakika`,
  ];
  if (s.konular) satirlar.push(`📚 Konular: ${s.konular}`);
  satirlar.push(
    '',
    '*Nasıl girilir?*',
    '1. armalig.com adresinden hesabınıza giriş yapın.',
    '2. Sınavı açıp bekleme ekranında kalın; sınav saatinde sorular açılır.',
    '3. Lütfen sınavdan 10 dakika önce hazır olun.'
  );
  if (s.siniflar.length > 0) {
    satirlar.push('', 'Sınıfa henüz katılmadıysanız sınıf kodunuz:');
    for (const c of s.siniflar) satirlar.push(`• ${c.ad}: *${c.kod}*`);
  }
  satirlar.push('', 'Hepinize başarılar! 🌟');
  return satirlar.join('\n');
}
