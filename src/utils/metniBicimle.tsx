import React from 'react';
import { kokleriGoster } from './kokleriGoster';

/**
 * Soru / çözüm metnindeki satır içi biçim etiketlerini işler:
 * `**kalın**` ve `<u>altı çizili</u>` (iç içe olabilir); kalan düz metindeki
 * karekökler ders kitabı biçiminde gösterilir.
 */
export function metniBicimle(
  input: string,
  keyPrefix = 't',
  kalinSinifi = 'font-extrabold'
): React.ReactNode[] {
  const tokenRegex = /(\*\*[\s\S]+?\*\*|<u>[\s\S]+?<\/u>)/g;
  const parts = input.split(tokenRegex);

  return parts.map((part, idx) => {
    const key = `${keyPrefix}-${idx}`;

    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={key} className={kalinSinifi}>
          {metniBicimle(part.slice(2, -2), `${key}-b`, kalinSinifi)}
        </strong>
      );
    }

    if (part.startsWith('<u>') && part.endsWith('</u>') && part.length > 7) {
      return (
        <u key={key} className="underline decoration-2 underline-offset-4">
          {metniBicimle(part.slice(3, -4), `${key}-u`, kalinSinifi)}
        </u>
      );
    }

    return <React.Fragment key={key}>{kokleriGoster(part, key)}</React.Fragment>;
  });
}
