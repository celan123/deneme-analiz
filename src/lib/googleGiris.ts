/**
 * Google ile giriş düğmesinin görünürlüğü.
 *
 * Google Cloud'daki uygulama "Testing" durumundayken yalnızca test
 * kullanıcıları girebilir; diğerleri Google'dan "erişim engellendi" alır.
 * Bu yüzden düğme o süre boyunca yalnızca adrese `?google` eklenince görünür.
 * Uygulama yayınlanınca bu değer true yapılır; KVKK metni de aynı anda
 * güncellenir.
 */
export const GOOGLE_GIRIS_HERKESE_ACIK = false;

const TEST_ANAHTARI = 'arma_google_test';

export function googleGirisGorunur(): boolean {
  if (GOOGLE_GIRIS_HERKESE_ACIK) return true;
  try {
    if (new URLSearchParams(window.location.search).has('google')) {
      sessionStorage.setItem(TEST_ANAHTARI, '1');
      return true;
    }
    return sessionStorage.getItem(TEST_ANAHTARI) === '1';
  } catch {
    return false;
  }
}

const DAVET_ANAHTARI = 'arma_google_davet';

/**
 * Öğretmen Google ile kayıt olurken davet kodu Google'a gidip dönene kadar
 * sekmede saklanır; dönüşte "Son bir adım" ekranı kodu hazır getirir.
 */
export function googleDavetKoduSakla(kod: string | null): void {
  try {
    if (kod) sessionStorage.setItem(DAVET_ANAHTARI, kod);
    else sessionStorage.removeItem(DAVET_ANAHTARI);
  } catch {
    // Depolama kapalıysa öğretmen kodu dönüşte yeniden yazar
  }
}

export function googleDavetKodu(): string {
  try {
    return sessionStorage.getItem(DAVET_ANAHTARI) ?? '';
  } catch {
    return '';
  }
}

/** Google'dan hata ile dönülürse adresteki hata kodundan okunur mesaj */
export function googleDonusHatasi(): string | null {
  const sorgu = new URLSearchParams(window.location.search);
  const parca = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const kod = sorgu.get('error') ?? parca.get('error');
  if (!kod) return null;
  if (kod === 'access_denied') return 'Google ile giriş iptal edildi.';
  const aciklama = sorgu.get('error_description') ?? parca.get('error_description');
  return aciklama
    ? `Google ile giriş yapılamadı: ${aciklama}`
    : 'Google ile giriş yapılamadı. Lütfen yeniden dene.';
}

/** Hata okunduktan sonra adres temizlenir; yenilemede mesaj tekrar çıkmasın */
export function googleDonusAdresiniTemizle(): void {
  const { search, hash, pathname } = window.location;
  if (!/error=/.test(search) && !/error=/.test(hash)) return;
  window.history.replaceState(window.history.state, '', pathname);
}
