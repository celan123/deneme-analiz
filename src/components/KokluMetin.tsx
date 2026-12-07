import React from 'react';
import { metniBicimle } from '../utils/metniBicimle';

/**
 * Karekök gösterimi (ders kitabı biçimi): kök işareti ile üst çizgi birleşik çizilir ve
 * çizgi kök içindeki ifadenin tamamını kapsar. Yazı tipinden bağımsızdır (SVG kök işareti + CSS üst çizgi).
 */
export const KokIfadesi: React.FC<{ ic: string }> = ({ ic }) => (
  <span
    className="koklu-ifade"
    role="math"
    aria-label={`karekök ${ic}`}
    style={{ position: 'relative', display: 'inline-block', paddingLeft: '0.6em', marginLeft: '0.04em', lineHeight: 1.15 }}
  >
    <svg
      aria-hidden="true"
      viewBox="0 0 12 26"
      preserveAspectRatio="none"
      style={{ position: 'absolute', left: 0, top: 0, width: '0.6em', height: '100%', overflow: 'visible' }}
    >
      <path
        d="M0.6 16 L3 14.6 L6.4 24.6 L12 0.7"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.3}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
    <span style={{ display: 'inline-block', borderTop: '0.065em solid currentColor', padding: '0.08em 0.06em 0 0.04em' }}>
      {ic}
    </span>
  </span>
);

/**
 * Düz metin alanları (çözüm, soru metni önizlemesi) için: `**kalın**` ve `<u>altı çizili</u>`
 * etiketlerini işler, kökleri ders kitabı biçiminde gösterir. Satır içi çalışır (sarmalayıcı eklemez).
 */
export const KokluMetin: React.FC<{ text: unknown }> = ({ text }) => {
  if (text == null) return null;
  return <>{metniBicimle(String(text))}</>;
};
