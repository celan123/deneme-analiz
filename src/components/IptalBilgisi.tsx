import React from 'react';
import type { Question } from '../types/exam';
import { gecerliSorular, iptalEdildi } from '../utils/iptalSoru';

interface IptalBilgisiProps {
  sorular: Question[];
  kime: 'OGRETMEN' | 'OGRENCI';
}

/** İptal edilen soruları, nedenlerini ve sonuca etkisini yazar; iptal yoksa boştur. */
export const IptalBilgisi: React.FC<IptalBilgisiProps> = ({
  sorular,
  kime,
}) => {
  const iptaller = sorular
    .filter(iptalEdildi)
    .sort((a, b) => a.question_number - b.question_number);
  if (iptaller.length === 0) return null;

  const kalan = gecerliSorular(sorular).length;
  const tekSoru = iptaller.length === 1;
  const nolar = iptaller.map((q) => `${q.question_number}.`);
  const baslik = tekSoru
    ? `${nolar[0]} soru iptal edildi`
    : `${nolar.slice(0, -1).join(', ')} ve ${nolar[nolar.length - 1]} sorular iptal edildi`;

  return (
    <section
      aria-label="İptal edilen sorular"
      className="p-5 rounded-2xl bg-amber-50 border border-amber-300 text-sm text-amber-950 leading-relaxed space-y-2"
    >
      <h2 className="font-extrabold">{baslik}</h2>
      <ul className="space-y-1">
        {iptaller.map((q) => (
          <li key={q.id}>
            <strong>
              {tekSoru ? 'Neden:' : `${q.question_number}. soru:`}
            </strong>{' '}
            {q.iptal_nedeni}
          </li>
        ))}
      </ul>
      <p>
        {tekSoru ? 'Bu soru' : 'Bu sorular'} kimsede doğru, yanlış ya da boş
        sayılmadı.{' '}
        {kime === 'OGRENCI'
          ? `Netin ve sıran kalan ${kalan} soruya göre hesaplandı.`
          : `Bütün sonuçlar kalan ${kalan} soruya göre hesaplandı.`}
      </p>
    </section>
  );
};
