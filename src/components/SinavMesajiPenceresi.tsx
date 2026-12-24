import React, { useEffect, useState } from 'react';
import { serverNow } from '../lib/serverClock';
import { sinavDuyuruBilgisi } from '../services/examService';
import type { Exam } from '../types/exam';
import { odevMi } from '../utils/odev';
import {
  odevMesaji,
  odevMesajTuru,
  type OdevMesajTuru,
} from '../utils/odevDuyurusu';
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

const ODEV_BASLIKLARI: Record<OdevMesajTuru, { ad: string; aciklama: string }> = {
  BILDIRIM: {
    ad: 'Ödev mesajı',
    aciklama:
      'Sınıfınızın WhatsApp grubunda paylaşabilirsiniz. Son teslim yaklaşınca burada hatırlatma mesajı çıkar.',
  },
  HATIRLATMA: {
    ad: 'Ödev hatırlatması',
    aciklama:
      'Son teslim yaklaştı. Grupta paylaşıp henüz yapmayanları çağırabilirsiniz.',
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
  const acilisIso = sinav.starts_at ?? null;
  const teslimIso = odevMi(sinav) ? (sinav.ends_at ?? null) : null;
  const { ad, aciklama } = teslimIso
    ? ODEV_BASLIKLARI[odevMesajTuru(acilisIso, teslimIso, simdi)]
    : BASLIKLAR[sinavMesajTuru(acilisIso, simdi)];
  const [metin, setMetin] = useState<string | null>(null);

  useEffect(() => {
    let iptal = false;
    const hazirla = (bilgi?: { soruSayisi: number; konular: string }) => {
      if (iptal) return;
      const ortak = {
        baslik: sinav.title,
        soruSayisi: bilgi?.soruSayisi,
        konular: bilgi?.konular,
        siniflar,
      };
      const { metin: hazir } = teslimIso
        ? odevMesaji({ ...ortak, acilisIso, teslimIso }, simdi)
        : sinavMesaji(
            {
              ...ortak,
              baslangicIso: acilisIso,
              bitisIso: sinav.ends_at,
              sureDakika: sinav.duration_minutes,
            },
            simdi
          );
      setMetin(hazir);
    };
    // Soru bilgisi okunamazsa mesaj onsuz hazırlanır
    sinavDuyuruBilgisi(sinav.id).then(hazirla, () => hazirla());
    return () => {
      iptal = true;
    };
  }, [sinav, siniflar, simdi, acilisIso, teslimIso]);

  return (
    <MesajPenceresi
      baslik={ad}
      aciklama={aciklama}
      metin={metin}
      onKapat={onKapat}
    />
  );
};
