import React, { useMemo } from 'react';
import { soruyuBol } from '../utils/soruDuzeni';
import { FormattedQuestionText } from './FormattedQuestionText';
import { SvgPreview } from './SvgPreview';

interface SoruGovdesiProps {
  metin: string;
  svgKodu?: string | null;
  /** Metnin yazı boyu ve rengi; kök kendiliğinden kalın görünür */
  className?: string;
  /** Görselin sarmalayıcısı için ek sınıf (ör. yükseklik sınırı) */
  gorselClassName?: string;
  /** Metin ile görsel arasındaki boşluk */
  aralik?: string;
}

/**
 * Sorunun şıklardan önceki bölümü, LGS/MEBİ kitapçığı düzeninde:
 * hazırlık metni → görsel → ek bilgi → kalın soru kökü.
 */
export const SoruGovdesi: React.FC<SoruGovdesiProps> = ({
  metin,
  svgKodu,
  className = '',
  gorselClassName = '',
  aralik = 'space-y-4',
}) => {
  const gorselVar = Boolean(svgKodu && /<svg/i.test(svgKodu.replace(/&lt;/g, '<')));
  const { giris, devam } = useMemo(
    () => soruyuBol(metin, gorselVar),
    [metin, gorselVar]
  );

  return (
    <div className={aralik}>
      {giris && <FormattedQuestionText text={giris} className={className} />}
      {gorselVar && (
        <div className={`w-full min-w-0 ${gorselClassName}`}>
          <SvgPreview svgCode={svgKodu} />
        </div>
      )}
      {devam && <FormattedQuestionText text={devam} className={className} />}
    </div>
  );
};
