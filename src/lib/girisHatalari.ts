import { isAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js';

/** Giriş ekranındaki uyarı: ne oldu ve öğrenci şimdi ne yapsın */
export interface GirisUyarisi {
  metin: string;
  oneri?: string;
}

/**
 * Telefon ilk harfi büyütünce Türkçe klavye "i" yerine "İ" yazar;
 * toLowerCase() bunu düz "i" yapmaz ve adres geçersiz sayılır.
 */
export const epostaTemizle = (girdi: string): string =>
  girdi.trim().replace(/İ/g, 'i').toLowerCase();

/**
 * Yalnızca kayıtta kullanılır. Girişte denetlenmez: alan adı noktasız
 * ("gmailcom" gibi) açılmış hesaplar var, onlar da girebilmeli.
 */
export const epostaGecerli = (eposta: string): boolean =>
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(eposta);

export const epostaHatali = (eposta: string): GirisUyarisi => ({
  metin: `E-posta adresi hatalı: “${eposta.trim()}”`,
  oneri:
    'ornek@gmail.com gibi yaz; boşluk ve Türkçe harf (ç, ğ, ı, ö, ş, ü) kullanma.',
});

export const adresKayitli = (err: unknown): boolean =>
  isAuthError(err) && err.code === 'user_already_exists';

/** Supabase'in İngilizce giriş/kayıt hatasını yol gösteren uyarıya çevirir */
export function girisUyarisi(
  err: unknown,
  eposta: string,
  googleVar: boolean
): GirisUyarisi {
  if (!isAuthError(err)) {
    return {
      metin:
        err instanceof Error
          ? err.message
          : 'İşlem sırasında beklenmeyen bir hata oluştu.',
    };
  }
  // status 0: istek sunucuya hiç ulaşmadı. 5xx sunucunun kendi hatasıdır.
  if (isAuthRetryableFetchError(err) && !err.status) {
    return {
      metin: 'Sunucuya ulaşılamadı.',
      oneri: 'İnternet bağlantını kontrol edip yeniden dene.',
    };
  }

  const googleOner = googleVar && /@gmail\.com$/.test(epostaTemizle(eposta));
  switch (err.code) {
    case 'user_already_exists':
      return {
        metin: 'Bu e-posta adresiyle zaten bir hesap var.',
        oneri: googleOner
          ? 'Yeniden kayıt olmana gerek yok. Şifreni kontrol edip “Giriş Yap” düğmesine bas ya da “Google ile giriş yap” düğmesiyle şifresiz gir.'
          : 'Yeniden kayıt olmana gerek yok. Şifreni kontrol edip “Giriş Yap” düğmesine bas. Şifreni unuttuysan öğretmeninden yeni şifre iste.',
      };
    case 'invalid_credentials':
      return {
        metin: 'E-posta, kullanıcı adı ya da şifre yanlış.',
        oneri: googleOner
          ? 'Gmail adresinle kayıtlıysan “Google ile giriş yap” düğmesiyle şifresiz girebilirsin. Şifreni unuttuysan yeni hesap açma, öğretmeninden yeni şifre iste.'
          : 'Şifreni unuttuysan yeni hesap açma, öğretmeninden yeni şifre iste.',
      };
    case 'validation_failed':
    case 'email_address_invalid':
      return epostaHatali(eposta);
    case 'weak_password':
      return {
        metin: 'Bu şifre çok zayıf.',
        oneri: 'En az 6 karakterli, tahmin edilmesi zor bir şifre yaz.',
      };
    case 'over_request_rate_limit':
      // authRetryFetch bu durumda Türkçe mesaj döndürür
      return { metin: err.message };
    default:
      return {
        metin: 'İşlem tamamlanamadı.',
        oneri: `Birkaç saniye sonra yeniden dene. (Hata kodu: ${err.code ?? err.status ?? 'yok'})`,
      };
  }
}
