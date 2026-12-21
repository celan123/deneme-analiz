/**
 * Soru düzeni: LGS ve MEBİ kitapçıklarında görsel sorunun başında durmaz.
 * Önce öğrenciyi görsele hazırlayan metin gelir, ardından görsel, varsa ek
 * bilgi ya da öncüller, en sonda kalın soru kökü.
 *
 * Havuzdaki sorular görsel en üstteyken yazıldı ("yukarıdaki tabloda").
 * Metin burada görselden önce ve sonra gösterilecek iki parçaya ayrılır;
 * görselden önceki parçada "yukarıda" → "aşağıda" (İngilizcede above → below)
 * olarak gösterilir. Veritabanındaki metin değişmez. Doğrudan "aşağıdaki"
 * diye yazılmış sorular da aynı kuralla doğru yerleşir.
 */
export interface SoruParcalari {
  /** Görselden önceki hazırlık metni; boşsa görsel en üstte kalır */
  giris: string;
  /** Görselden sonraki ek bilgi ve soru kökü */
  devam: string;
}

const GORSELE_GONDERME = /yukarıda|\babove\b/i;

function asagiyaCevir(metin: string): string {
  return metin
    .replace(/YUKARIDA/g, 'AŞAĞIDA')
    .replace(/Yukarıda/g, 'Aşağıda')
    .replace(/yukarıda/g, 'aşağıda')
    .replace(/\bAbove\b/g, 'Below')
    .replace(/\babove\b/g, 'below');
}

export function soruyuBol(metin: string, gorselVar: boolean): SoruParcalari {
  const paragraflar = metin
    .trim()
    .split(/\n[^\S\n]*\n\s*/)
    .filter((p) => p.trim() !== '');
  const son = paragraflar.length - 1;

  // Kök kalın yazılmamışsa (eski sorular) son paragraf kök sayılır
  if (son >= 1 && !metin.includes('**')) {
    paragraflar[son] = `**${paragraflar[son]}**`;
  }

  if (!gorselVar || son < 1) {
    return { giris: '', devam: paragraflar.join('\n\n') };
  }

  // Görsel, ondan ilk söz eden paragrafın altına gelir; söz eden yoksa ilkinin
  const ilkGonderme = paragraflar
    .slice(0, son)
    .findIndex((p) => GORSELE_GONDERME.test(p));
  let yer = Math.max(0, ilkGonderme);
  // "…şunları yazmıştır:" ile biten paragraf devamındaki listeden ayrılmaz
  if (/:\s*$/.test(paragraflar[yer]) && yer + 1 < son) yer += 1;

  return {
    giris: asagiyaCevir(paragraflar.slice(0, yer + 1).join('\n\n')),
    devam: paragraflar.slice(yer + 1).join('\n\n'),
  };
}
