import React from 'react';
import { KokIfadesi } from '../components/KokluMetin';

/**
 * Soru verisinde kök içi, her karakterin ardına eklenen birleşik üst çizgi (U+0305) ile işaretlenir:
 * "√1̅8̅" → kök içi "18". Veri düz metin olarak da okunur; ekranda KokIfadesi ile ders kitabı
 * biçiminde (kök işareti ve üst çizgi birleşik) gösterilir.
 *
 * Üst çizgi işareti konmadan yazılmış kökler de tanınır: "√289", "√2,25", "a√b", "√(6² + 8²)".
 */
const KOK_ICI = String.raw`(?:[^\s√]\u0305)+|\([^()√]+\)|\d+(?:,\d+)?|[a-zA-Z](?![a-zA-ZçğıöşüÇĞİÖŞÜ]|\u0305)`;
const KOK_DESENI = new RegExp(`√(${KOK_ICI})`, 'g');
// Kök içeren sözcük (katsayı ve ekleriyle: "26√3̅", "3√3̅’lük"): satır sonunda bölünmemesi için tek parça tutulur.
const KOKLU_SOZCUK = new RegExp(String.raw`\S*√(?:${KOK_ICI})\S*`, 'g');
const KOK_VAR = new RegExp(`√(?:${KOK_ICI})`);

export const kokVarMi = (metin: string): boolean => KOK_VAR.test(metin);

/** Kök içini düz metne çevirir: üst çizgi işaretleri ve dıştaki ayraç kalkar. */
const kokIciMetni = (ham: string): string =>
  ham.replace(/\u0305/g, '').replace(/^\(([^()]*)\)$/, '$1');

function sozcuguCiz(sozcuk: string, key: string): React.ReactNode {
  const parcalar: React.ReactNode[] = [];
  let son = 0;
  let i = 0;
  for (const m of sozcuk.matchAll(KOK_DESENI)) {
    const bas = m.index ?? 0;
    if (bas > son) parcalar.push(sozcuk.slice(son, bas));
    parcalar.push(<KokIfadesi key={`${key}-${i++}`} ic={kokIciMetni(m[1])} />);
    son = bas + m[0].length;
  }
  if (son < sozcuk.length) parcalar.push(sozcuk.slice(son));
  return <span key={key} style={{ whiteSpace: 'nowrap' }}>{parcalar}</span>;
}

/** Metindeki U+0305 işaretli kökleri KokIfadesi'ne çevirir; diğer metne dokunmaz. */
export function kokleriGoster(metin: string, keyPrefix = 'k'): React.ReactNode[] {
  if (!kokVarMi(metin)) return [metin];
  const parcalar: React.ReactNode[] = [];
  let son = 0;
  let i = 0;
  for (const m of metin.matchAll(KOKLU_SOZCUK)) {
    const bas = m.index ?? 0;
    if (bas > son) parcalar.push(metin.slice(son, bas));
    parcalar.push(sozcuguCiz(m[0], `${keyPrefix}-${i++}`));
    son = bas + m[0].length;
  }
  if (son < metin.length) parcalar.push(metin.slice(son));
  return parcalar;
}
