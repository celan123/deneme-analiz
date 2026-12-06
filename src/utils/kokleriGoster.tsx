import React from 'react';
import { KokIfadesi } from '../components/KokluMetin';

/**
 * Soru verisinde kök içi, her karakterin ardına eklenen birleşik üst çizgi (U+0305) ile işaretlenir:
 * "√1̅8̅" → kök içi "18". Veri düz metin olarak da okunur; ekranda KokIfadesi ile ders kitabı
 * biçiminde (kök işareti ve üst çizgi birleşik) gösterilir.
 */
const KOK_DESENI = /√((?:[^\s√]̅)+)/g;
// Kök içeren sözcük (katsayı ve ekleriyle: "26√3̅", "3√3̅’lük"): satır sonunda bölünmemesi için tek parça tutulur.
const KOKLU_SOZCUK = /\S*√(?:[^\s√]̅)+\S*/g;

export const kokVarMi = (metin: string): boolean => /√[^\s√]̅/.test(metin);

function sozcuguCiz(sozcuk: string, key: string): React.ReactNode {
  const parcalar: React.ReactNode[] = [];
  let son = 0;
  let i = 0;
  for (const m of sozcuk.matchAll(KOK_DESENI)) {
    const bas = m.index ?? 0;
    if (bas > son) parcalar.push(sozcuk.slice(son, bas));
    parcalar.push(<KokIfadesi key={`${key}-${i++}`} ic={m[1].replace(/̅/g, '')} />);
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
