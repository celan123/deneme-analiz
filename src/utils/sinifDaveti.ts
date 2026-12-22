/** Öğretmenin sınıf WhatsApp grubunda paylaşacağı, sınıfa katılma daveti */
export function sinifDavetMesaji(sinif: { ad: string; kod: string }): string {
  const ad = /s[ıi]n[ıi]f/i.test(sinif.ad) ? sinif.ad : `${sinif.ad} sınıfı`;
  return [
    `📢 *${ad} ARMA LİG'de!*`,
    '',
    'Çevrimiçi sınavlarımıza girebilmek için sınıfımıza katılın.',
    '',
    '*Nasıl katılınır?*',
    '1. armalig.com adresini açın.',
    '2. Hesabınız varsa giriş yapın, yeni hesap açmayın. Hesabınız yoksa velinizle birlikte "Hesap Oluştur" bölümünden kayıt olun.',
    `3. "Sınıf Kodu" kutusuna *${sinif.kod}* yazıp "Katıl" düğmesine basın.`,
    '',
    'Hepinizi bekliyoruz! 🌟',
  ].join('\n');
}
