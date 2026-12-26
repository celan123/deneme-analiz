import React from 'react';
import type { KontrolSonucu, PoolQuestion } from '../types/exam';

const GORUNUM: Record<
  KontrolSonucu,
  { yazi: string; aciklama: string; renk: string }
> = {
  temiz: {
    yazi: '✓ Kontrol: sorun görülmedi',
    aciklama:
      'Bağımsız okuyucu soruyu cevap anahtarını görmeden çözdü ve sorun görmedi. Kusursuz olduğu anlamına gelmez.',
    renk: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  duzeltildi: {
    yazi: '✓ Kontrol: düzeltildi',
    aciklama: 'Kusur bulundu, düzeltildi ve yeni hâli yeniden okundu.',
    renk: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  itiraz: {
    yazi: '! Kontrol: itiraz var',
    aciklama:
      'Okuyucu bir kusur gördü. Henüz düzeltilmedi ya da karara bağlanmadı.',
    renk: 'bg-orange-50 text-orange-800 border-orange-300',
  },
};

/** Soru kartındaki kontrol işareti; kontrol edilmemiş soruda hiçbir şey göstermez. */
export const KontrolRozeti: React.FC<{ question: PoolQuestion }> = ({
  question,
}) => {
  if (!question.kontrol_tarihi || !question.kontrol_sonucu) return null;
  const g = GORUNUM[question.kontrol_sonucu];
  if (!g) return null;
  return (
    <span
      title={g.aciklama}
      className={`px-2.5 py-0.5 rounded-md border text-xs font-bold ${g.renk}`}
    >
      {g.yazi} ({new Date(question.kontrol_tarihi).toLocaleDateString('tr-TR')})
    </span>
  );
};
