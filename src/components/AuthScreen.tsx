import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import {
  adresKayitli,
  epostaGecerli,
  epostaHatali,
  epostaTemizle,
  girisUyarisi,
} from '../lib/girisHatalari';
import type { GirisUyarisi } from '../lib/girisHatalari';
import {
  googleDavetKoduSakla,
  googleDonusAdresiniTemizle,
  googleDonusHatasi,
  googleGirisGorunur,
} from '../lib/googleGiris';
import type { SmartboardPayload } from '../services/smartboardService';
import { KAYIT_BELGELERI } from '../content/kvkkMetinleri';
import type { KvkkBelgeId } from '../content/kvkkMetinleri';
import { KvkkOnaylari } from './KvkkOnaylari';
import { Logo } from './Logo';
import { SmartboardCodeLoginCard } from './SmartboardCodeLoginCard';

interface AuthScreenProps {
  onSmartboardEnter?: (payload: SmartboardPayload) => void;
}

type AuthMode = 'LOGIN' | 'SIGNUP';
type SignupRole = 'student' | 'teacher';

interface ClaimInviteResponse {
  ok: boolean;
  error?: string;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onSmartboardEnter,
}) => {
  const { signIn, signInWithGoogle, refreshProfile } = useAuth();
  const [googleGorunur] = useState<boolean>(googleGirisGorunur);
  const [googleYonlendiriliyor, setGoogleYonlendiriliyor] =
    useState<boolean>(false);

  const [mode, setMode] = useState<AuthMode>('LOGIN');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [fullName, setFullName] = useState<string>('');
  const [role, setRole] = useState<SignupRole>('student');
  const [inviteCode, setInviteCode] = useState<string>('');
  const [grade, setGrade] = useState<string>('5');

  const [onaylar, setOnaylar] = useState<ReadonlySet<KvkkBelgeId>>(new Set());
  const [veliAd, setVeliAd] = useState<string>('');

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<GirisUyarisi | null>(googleDonusHatasi);
  const [info, setInfo] = useState<string | null>(null);
  const mesajRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    googleDonusAdresiniTemizle();
  }, []);

  // Kayıt formu telefonda iki ekran boyu, düğme en altta: mesaj öne gelmezse
  // öğrenci düğmenin çalışmadığını sanıp basmayı sürdürüyor. Odak, telefon
  // klavyesini de kapatır.
  useEffect(() => {
    if (error || info) mesajRef.current?.focus();
  }, [error, info]);

  const handleGoogle = async () => {
    setError(null);
    setInfo(null);
    const ogretmenKaydi = mode === 'SIGNUP' && role === 'teacher';
    const kod = inviteCode.trim().toUpperCase();
    if (ogretmenKaydi && !kod) {
      setError({
        metin: 'Google ile öğretmen kaydı için önce davet kodunu yazınız.',
      });
      return;
    }
    googleDavetKoduSakla(ogretmenKaydi ? kod : null);
    setGoogleYonlendiriliyor(true);
    try {
      await signInWithGoogle();
      // Başarılıysa sayfa Google'a gider; düğme kilitli kalır
    } catch {
      setError({
        metin: 'Google ile giriş başlatılamadı.',
        oneri: 'İnternet bağlantını kontrol edip yeniden dene.',
      });
      setGoogleYonlendiriliyor(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) {
      setError({ metin: 'Supabase bağlantısı yapılandırılmamış.' });
      return;
    }

    setLoading(true);
    setError(null);
    setInfo(null);

    try {
      if (mode === 'LOGIN') {
        await signIn(email, password);
      } else {
        if (!fullName.trim()) {
          throw new Error('Lütfen ad soyad bilginizi giriniz.');
        }

        const normalizedCode = inviteCode.trim().toUpperCase();
        if (role === 'teacher' && !normalizedCode) {
          throw new Error(
            'Öğretmen kaydı için tek kullanımlık davet kodu zorunludur.'
          );
        }

        const { aydinlatma, onaylar: gerekliOnaylar } = KAYIT_BELGELERI[role];
        const belgeler = [aydinlatma, ...gerekliOnaylar];
        if (belgeler.some((b) => !onaylar.has(b.id))) {
          throw new Error('Kayıt için bütün onay kutularını işaretleyiniz.');
        }
        if (role === 'student' && !veliAd.trim()) {
          throw new Error('Lütfen veli ad soyad bilgisini giriniz.');
        }
        const eposta = epostaTemizle(email);
        if (!epostaGecerli(eposta)) {
          setError(epostaHatali(email));
          return;
        }

        const { data, error: signUpError } = await supabase.auth.signUp({
          email: eposta,
          password,
          options: {
            data: {
              full_name: fullName.trim(),
              role: 'student',
              grade: role === 'student' && grade ? Number(grade) : null,
              school_name: null,
              invite_code: role === 'teacher' ? normalizedCode : null,
              // handle_new_user tetikleyicisi kvkk_onaylari tablosuna yazar
              kvkk: {
                veli_ad: role === 'student' ? veliAd.trim() : null,
                belgeler: belgeler.map((b) => ({
                  belge: b.id,
                  surum: b.surum,
                })),
              },
            },
          },
        });

        if (signUpError) throw signUpError;

        if (!data.session) {
          setInfo(
            role === 'teacher'
              ? 'Kayıt oluşturuldu. E-posta doğrulama linkini onayladıktan sonra giriş yapın; davet kodunuz doğrulanarak öğretmen yetkiniz tanımlanacaktır.'
              : 'Kayıt oluşturuldu. E-posta doğrulama linkini onayladıktan sonra giriş yapabilirsiniz.'
          );
          setMode('LOGIN');
          return;
        }

        if (role === 'teacher' && normalizedCode) {
          const { data: claimData, error: claimError } = await supabase.rpc(
            'claim_teacher_invite',
            {
              p_code: normalizedCode,
            }
          );

          if (claimError) {
            setInfo(
              'Hesabınız öğrenci olarak açıldı; ancak davet kodu doğrulanırken bir hata oluştu.'
            );
          } else {
            const result = claimData as ClaimInviteResponse | null;
            if (!result?.ok) {
              setInfo(
                `Hesabınız öğrenci olarak açıldı. Sebep: ${
                  result?.error ?? 'Davet kodu geçersiz veya süresi dolmuş.'
                }`
              );
            } else {
              // Profil kayıt anında 'student' olarak yüklenmişti
              await refreshProfile();
            }
          }
        }
      }
    } catch (err) {
      // Aynı adresle ikinci hesap açılamaz; asıl hesabına gireceği bölüme geçir
      if (adresKayitli(err)) setMode('LOGIN');
      setError(girisUyarisi(err, email, googleGorunur));
    } finally {
      setLoading(false);
    }
  };

  // Giriş, öğrenci kaydı ve (davet kodunun altında) öğretmen kaydında kullanılır
  const googleBolumu = (ogretmen: boolean) => (
    <div className="space-y-3">
                <button
                  type="button"
                  onClick={handleGoogle}
                  disabled={googleYonlendiriliyor || loading}
                  className="w-full flex items-center justify-center gap-2.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-sm font-extrabold text-slate-800 cursor-pointer transition-colors"
                >
                  <GoogleLogo />
                  {googleYonlendiriliyor
                    ? 'Google’a yönlendiriliyor...'
                    : mode === 'LOGIN'
                      ? 'Google ile giriş yap'
                      : 'Google ile kayıt ol'}
                </button>
                <p className="text-[11px] text-slate-500 text-center leading-relaxed">
                  {mode === 'LOGIN'
                    ? 'Gmail adresinle kayıtlıysan aynı hesabına girersin. Kullanıcı adıyla açılan hesaplar şifreyle girer.'
                    : ogretmen
                      ? 'Davet kodunu yazdıktan sonra Google hesabınızla şifresiz kayıt olabilirsiniz.'
                      : 'Google hesabınla şifresiz kayıt olursun; ardından velinle birlikte onay ekranını doldurursun.'}
                </p>
                <div className="flex items-center gap-3 text-[11px] font-bold text-slate-400 uppercase">
                  <span className="h-px flex-1 bg-slate-200" />
                  veya
                  <span className="h-px flex-1 bg-slate-200" />
                </div>
              </div>
  );

  return (
    <div className="min-h-screen bg-slate-100/80 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md space-y-4">
        {/* ÜST KART: STANDART E-POSTA / KULLANICI ADI & ŞİFRE GİRİŞ / KAYIT */}
        <div className="w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden">
          <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white px-6 py-6 space-y-3">
            <div className="flex flex-col items-center gap-2 text-center">
              <Logo className="w-32 h-32" />
              <div>
                <h1 className="text-2xl font-black tracking-tight leading-tight">
                  ARMA LİG
                </h1>
                <p className="text-xs text-indigo-200 font-medium">
                  Çevrimiçi Sınav ve Kazanım Analiz Platformu
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 bg-slate-800/80 p-1 rounded-xl border border-slate-700">
              <button
                type="button"
                onClick={() => {
                  setMode('LOGIN');
                  setError(null);
                  setInfo(null);
                }}
                className={`py-2 rounded-lg text-xs font-extrabold cursor-pointer transition-all ${
                  mode === 'LOGIN'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Giriş Yap
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('SIGNUP');
                  setError(null);
                  setInfo(null);
                }}
                className={`py-2 rounded-lg text-xs font-extrabold cursor-pointer transition-all ${
                  mode === 'SIGNUP'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Hesap Oluştur
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {(error || info) && (
              <div
                ref={mesajRef}
                role="alert"
                tabIndex={-1}
                className={`p-3.5 rounded-xl border space-y-1 break-words focus:outline-none ${
                  error
                    ? 'bg-rose-50 border-rose-200 text-rose-700'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                }`}
              >
                <p className="text-sm font-extrabold">{error?.metin ?? info}</p>
                {error?.oneri && (
                  <p className="text-xs font-semibold leading-relaxed">
                    {error.oneri}
                  </p>
                )}
              </div>
            )}

            {googleGorunur &&
              !(mode === 'SIGNUP' && role === 'teacher') &&
              googleBolumu(false)}

            {mode === 'SIGNUP' && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRole('student');
                      setOnaylar(new Set());
                      setInviteCode('');
                      setError(null);
                    }}
                    className={`py-2.5 rounded-xl border-2 text-xs font-extrabold cursor-pointer transition-all ${
                      role === 'student'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    Öğrenci
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRole('teacher');
                      setOnaylar(new Set());
                      setError(null);
                    }}
                    className={`py-2.5 rounded-xl border-2 text-xs font-extrabold cursor-pointer transition-all ${
                      role === 'teacher'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    Öğretmen
                  </button>
                </div>

                {role === 'teacher' && (
                  <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200 space-y-1.5">
                    <label className="block text-[11px] font-extrabold text-amber-900 uppercase">
                      Öğretmen Davet Kodu (Tek Kullanımlık)
                    </label>
                    <input
                      type="text"
                      required
                      value={inviteCode}
                      onChange={(e) =>
                        setInviteCode(e.target.value.toUpperCase())
                      }
                      placeholder="Örn: ARMA-7X4K"
                      maxLength={24}
                      className="w-full rounded-xl border border-amber-300 bg-white px-3.5 py-2 text-sm font-extrabold tracking-wider uppercase text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                    <p className="text-[11px] text-amber-800 font-medium">
                      Onaylı bir öğretmenden veya yöneticiden alacağınız tek
                      kullanımlık ve süreli kodu giriniz.
                    </p>
                  </div>
                )}

                {role === 'teacher' && googleGorunur && googleBolumu(true)}

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Ad Soyad
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Örn: Ahmet Yılmaz"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {role === 'student' && (
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        Sınıf Seviyesi
                      </label>
                      <select
                        value={grade}
                        onChange={(e) => setGrade(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-bold text-slate-800 focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="5">5. Sınıf</option>
                        <option value="6">6. Sınıf</option>
                        <option value="7">7. Sınıf</option>
                        <option value="8">8. Sınıf (LGS)</option>
                        <option value="9">9. Sınıf</option>
                        <option value="10">10. Sınıf</option>
                        <option value="11">11. Sınıf</option>
                        <option value="12">12. Sınıf / YKS</option>
                      </select>
                    </div>
                  )}

                  {/* Okul burada sorulmaz: öğretmen kurumlarını ilk girişte
                      "Kurumlarınız" ekranında ekler, öğrencinin kurumu sınıftan gelir */}
                </div>
              </>
            )}

            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                {mode === 'LOGIN' ? 'E-posta veya Kullanıcı Adı' : 'E-posta'}
              </label>
              <input
                type="text"
                required
                inputMode="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={
                  mode === 'LOGIN'
                    ? 'E-posta veya Kullanıcı Adı'
                    : 'ornek@okul.edu.tr'
                }
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                Şifre
              </label>
              <input
                type="password"
                required
                minLength={6}
                autoComplete={
                  mode === 'LOGIN' ? 'current-password' : 'new-password'
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {mode === 'SIGNUP' && (
              <KvkkOnaylari
                role={role}
                isaretli={onaylar}
                onDegistir={(id, isaretli) =>
                  setOnaylar((onceki) => {
                    const yeni = new Set(onceki);
                    if (isaretli) yeni.add(id);
                    else yeni.delete(id);
                    return yeni;
                  })
                }
                veliAd={veliAd}
                onVeliAd={setVeliAd}
              />
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-sm font-extrabold shadow-md shadow-indigo-600/20 cursor-pointer transition-colors"
            >
              {loading
                ? 'Lütfen bekleyin...'
                : mode === 'LOGIN'
                  ? 'Giriş Yap'
                  : 'Kayıt Ol ve Başla'}
            </button>
          </form>
        </div>

        {/* BAĞIMSIZ ALT KART: AKILLI TAHTA 5 HANELİ HIZLI GİRİŞ */}
        {onSmartboardEnter && (
          <SmartboardCodeLoginCard onSuccess={onSmartboardEnter} />
        )}

        <p className="text-center">
          <a
            href="/gizlilik"
            className="text-xs font-bold text-slate-500 underline hover:text-slate-700"
          >
            Gizlilik ve KVKK metinleri
          </a>
        </p>
      </div>
    </div>
  );
};
/** Google'ın çok renkli "G" işareti */
const GoogleLogo: React.FC = () => (
  <svg viewBox="0 0 48 48" className="w-5 h-5 shrink-0" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
  </svg>
);
