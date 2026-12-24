import { trGunAdi, trSaat } from './sinavDuyurusu';

/** Davet kodunu kullanacak öğretmene özelden gönderilecek hazır mesaj */
export function ogretmenDavetMesaji(davet: {
  kod: string;
  /** Kodun son geçerlilik zamanı (ISO) */
  sonZaman: string;
  /** Kod bir kurum için üretildiyse kurumun adı */
  kurum: string | null;
}): string {
  const { kod, sonZaman, kurum } = davet;
  return [
    'Merhaba hocam 👋',
    '',
    "Sizi *ARMA LİG*'e davet ediyorum. Sınıfınıza çevrimiçi sınav yapabilir, sonuçları kazanım kazanım görebilirsiniz.",
    '',
    `🔑 Davet kodunuz: *${kod}*`,
    `⏳ Son geçerlilik: *${trGunAdi(sonZaman)}, saat ${trSaat(sonZaman)}*`,
    'Kod size özeldir, bir kez kullanılır.',
    '',
    '*Nasıl kayıt olunur?*',
    '1. armalig.com adresini açın, "Hesap Oluştur" bölümünden "Öğretmen"i seçin.',
    '2. Davet kodunuzu yazın.',
    '3. "Google ile kayıt ol" düğmesine basın ya da altındaki formu doldurun.',
    kurum
      ? `4. ${kurum} için "Evet, burada çalışıyorum" düğmesine basın.`
      : '4. Çalıştığınız okulu ya da kurumu ekleyin.',
    '',
    'Giriş yapınca "İlk adımlar" bölümü size ilk sınavınıza kadar yol gösterir.',
  ].join('\n');
}
