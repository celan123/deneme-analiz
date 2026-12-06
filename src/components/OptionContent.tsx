import React, { useMemo } from 'react';
import { normalizeAndSanitizeSvg } from './SvgPreview';
import { kokleriGoster } from '../utils/kokleriGoster';

/** Şık değeri bir SVG çizimi mi? (ör. Ay evresi çizimi olan görsel şıklar) */
export function isSvgOption(value: unknown): value is string {
  return typeof value === 'string' && /<svg[\s>]/i.test(value);
}

interface OptionContentProps {
  value: unknown;
  /** Şık boşsa gösterilecek metin */
  fallback: string;
}

/**
 * Şık içeriğini gösterir: düz metin ya da görsel şık (SVG).
 * SVG, soru görseliyle aynı temizleyiciden (script / olay kodu ayıklama) geçer.
 */
export const OptionContent: React.FC<OptionContentProps> = ({ value, fallback }) => {
  const safeSvg = useMemo(
    () => (isSvgOption(value) ? normalizeAndSanitizeSvg(value) : null),
    [value]
  );

  if (safeSvg) {
    return (
      <span
        className="block w-24 sm:w-28 [&>svg]:block [&>svg]:w-full [&>svg]:h-auto"
        dangerouslySetInnerHTML={{ __html: safeSvg }}
      />
    );
  }

  const text = value == null || value === '' ? fallback : String(value);
  return <>{kokleriGoster(text)}</>;
};
