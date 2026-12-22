import React, { useEffect, useState } from 'react';
import { serverNow } from '../lib/serverClock';
import { sinavDuyuruBilgisi } from '../services/examService';
import type { Exam } from '../types/exam';
import {
  sinavMesaji,
  sinavMesajTuru,
  type SinavMesajTuru,
} from '../utils/sinavDuyurusu';
import { MesajPenceresi } from './MesajPenceresi';

interface SinavMesajiPenceresiProps {
  sinav: Exam;
  siniflar: { ad: string; kod: string }[];
  onKapat: () => void;
}

const BASLIKLAR: Record<SinavMesajTuru, { ad: string; aciklama: string }> = {
  BILDIRIM: {
    ad: 'Sınav bildirimi',
    aciklama:
      'Sınıfınızın WhatsApp grubunda paylaşabilirsiniz. Sınava bir saatten az kalınca burada hatırlatma mesajı çıkar.',
  },
  HATIRLATMA: {
    ad: 'Sınav hatırlatması',
    aciklama: 'Sınava bir saatten az kaldı. Grupta paylaşıp öğrencileri çağırabilirsiniz.',
  },
  BASLADI: {
    ad: 'Sınav başladı mesajı',
    aciklama: 'Sınav sürüyor. Henüz girmeyen öğrenciler için paylaşabilirsiniz.',
  },
};

/** Sınavın durumuna göre (bildirim, hatırlatma, başladı) WhatsApp mesajı */
export const SinavMesajiPenceresi: React.FC<SinavMesajiPenceresiProps> = (
  props
) => {
  const { onKapat } = props;
  // Açıldığı andaki bilgiyle kalır: liste arkada yenilenirse öğretmenin
  // düzenlediği metin silinmesin
  const [{ sinav, siniflar, simdi }] = useState(() => ({
    sinav: props.sinav,
    siniflar: props.siniflar,
    simdi: serverNow(),
  }));
  const tur = sinavMesajTuru(sinav.starts_at ?? null, simdi);
  const [metin, setMetin] = useState<string | null>(null);

  useEffect(() => {
    let iptal = false;
    const hazirla = (bilgi?: { soruSayisi: number; konular: string }) => {
      if (iptal) return;
      setMetin(
        sinavMesaji(
          {
            baslik: sinav.title,
            baslangicIso: sinav.starts_at ?? null,
            bitisIso: sinav.ends_at,
            sureDakika: sinav.duration_minutes,
            soruSayisi: bilgi?.soruSayisi,
            konular: bilgi?.konular,
            siniflar,
          },
          simdi
        ).metin
      );
    };
    // Soru bilgisi okunamazsa mesaj onsuz hazırlanır
    sinavDuyuruBilgisi(sinav.id).then(hazirla, () => hazirla());
    return () => {
      iptal = true;
    };
  }, [sinav, siniflar, simdi]);

  return (
    <MesajPenceresi
      baslik={BASLIKLAR[tur].ad}
      aciklama={BASLIKLAR[tur].aciklama}
      metin={metin}
      onKapat={onKapat}
    />
  );
};
