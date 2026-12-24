import { sinifKodlari, trGunAdi, trSaat, trYerelDeger } from './sinavDuyurusu';

const SAAT_MS = 60 * 60_000;

export interface OdevMesajBilgisi {
  baslik: string;
  acilisIso: string | null;
  teslimIso: string;
  soruSayisi?: number;
  konular?: string;
  siniflar: { ad: string; kod: string }[];
}

export type OdevMesajTuru = 'BILDIRIM' | 'HATIRLATMA';

/** Son teslime bir günden (kısa ödevde açık kaldığı sürenin yarısından) az kalınca */
export function odevMesajTuru(
  acilisIso: string | null,
  teslimIso: string,
  simdiMs: number
): OdevMesajTuru {
  const teslim = new Date(teslimIso).getTime();
  const acik = acilisIso ? teslim - new Date(acilisIso).getTime() : Infinity;
  return teslim - simdiMs <= Math.min(24 * SAAT_MS, acik / 2)
    ? 'HATIRLATMA'
    : 'BILDIRIM';
}

const gun = (zaman: string | number) => trYerelDeger(zaman).slice(0, 10);

/** Öğretmenin sınıf WhatsApp grubunda paylaşacağı hazır ödev mesajı */
export function odevMesaji(
  o: OdevMesajBilgisi,
  simdiMs: number
): { tur: OdevMesajTuru; metin: string } {
  const tur = odevMesajTuru(o.acilisIso, o.teslimIso, simdiMs);
  const teslimSaati = `saat *${trSaat(o.teslimIso)}*`;
  const satirlar: string[] = [];

  if (tur === 'HATIRLATMA') {
    satirlar.push(
      '⏰ *Ödevin son teslimi yaklaşıyor!*',
      '',
      `📝 ${o.baslik}`,
      `📅 Son teslim: ${gun(o.teslimIso) === gun(simdiMs) ? '*bugün*' : trGunAdi(o.teslimIso)}, ${teslimSaati}`,
      '',
      'Henüz yapmayanlar armalig.com adresinden girsin.',
      'Yarım bırakanlar kaldığı yerden devam edip *Ödevi Teslim Et* düğmesine bassın.'
    );
  } else {
    satirlar.push(`📝 *${o.baslik}*`, '');
    if (o.acilisIso && new Date(o.acilisIso).getTime() > simdiMs) {
      satirlar.push(
        `🔓 Açılış: ${trGunAdi(o.acilisIso)}, saat *${trSaat(o.acilisIso)}*`
      );
    }
    satirlar.push(`📅 Son teslim: ${trGunAdi(o.teslimIso)}, ${teslimSaati}`);
    if (o.soruSayisi) satirlar.push(`✏️ ${o.soruSayisi} soru`);
    if (o.konular) satirlar.push(`📚 Konular: ${o.konular}`);
    satirlar.push(
      '',
      '*Nasıl yapılır?*',
      '1. armalig.com adresinden hesabınıza giriş yapın.',
      '2. Ödevi istediğiniz saatte açın. Ara verirseniz aynı telefondan ya da bilgisayardan devam edin.',
      '3. Bitince *Ödevi Teslim Et* düğmesine basın.',
      '',
      'Cevaplar son teslimden sonra açılacak.'
    );
  }

  satirlar.push(...sinifKodlari(o.siniflar), '', 'Hepinize başarılar! 🌟');
  return { tur, metin: satirlar.join('\n') };
}

/** Yoklama ekranından kopyalanan, ödevi tamamlamayanların listesi */
export function odevEksikMesaji(o: {
  baslik: string;
  sinif: string;
  teslimIso: string;
  adlar: string[];
}): string {
  return [
    'Merhaba değerli velilerimiz,',
    `"${o.baslik}" (${o.sinif})`,
    `Son teslim: ${trGunAdi(o.teslimIso)}, saat ${trSaat(o.teslimIso)}`,
    '',
    'Henüz tamamlamayan öğrencilerimiz:',
    ...o.adlar.map((ad, i) => `${i + 1}. ${ad}`),
    '',
    'armalig.com adresinden girip ödevlerini tamamlamalarını ve “Ödevi Teslim Et” düğmesine basmalarını rica ederim.',
  ].join('\n');
}
