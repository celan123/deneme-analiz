import React, { useEffect, useState } from 'react';
import {
  claimSchoolAdminInvite,
  createSchoolAdminInvite,
  fetchMyAdminSchoolIds,
  fetchSchoolTeachers,
  listSchoolAdminInvites,
  removeSchoolTeacher,
  searchSchools,
  type KurumOgretmeni,
  type KurumYoneticisiDaveti,
  type School,
} from '../services/schoolService';

const hataMetni = (err: unknown) =>
  err instanceof Error && err.message ? err.message : 'İşlem tamamlanamadı.';

const tarih = (iso: string) =>
  new Date(iso).toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

/* ------------------------------------------------------------------ */
/* Kurum yöneticisinin bölümü: kurumdaki öğretmenler                    */
/* ------------------------------------------------------------------ */

interface KurumYonetimiProps {
  teacherId: string;
  kurumlar: School[];
  /** Bir öğretmen kurumdan çıkarılınca sınıf listesi yenilensin */
  onDegisti: () => void;
}

/** Yöneticisi olunan her kurum için öğretmen listesi. Yönetici değilse boş. */
export const KurumYonetimi: React.FC<KurumYonetimiProps> = ({
  teacherId,
  kurumlar,
  onDegisti,
}) => {
  const [yonetilen, setYonetilen] = useState<string[]>([]);
  useEffect(() => {
    let iptal = false;
    fetchMyAdminSchoolIds(teacherId)
      .then((ids) => {
        if (!iptal) setYonetilen(ids);
      })
      .catch(() => {
        /* okunamazsa bölüm görünmez */
      });
    return () => {
      iptal = true;
    };
  }, [teacherId]);

  const okullar = kurumlar.filter((k) => yonetilen.includes(k.id));
  if (okullar.length === 0) return null;
  return (
    <>
      {okullar.map((k) => (
        <KurumOgretmenleri
          key={k.id}
          kurum={k}
          teacherId={teacherId}
          onDegisti={onDegisti}
        />
      ))}
    </>
  );
};

const KurumOgretmenleri: React.FC<{
  kurum: School;
  teacherId: string;
  onDegisti: () => void;
}> = ({ kurum, teacherId, onDegisti }) => {
  const [liste, setListe] = useState<KurumOgretmeni[] | null>(null);
  const [mesgul, setMesgul] = useState<string | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [surum, setSurum] = useState(0);

  useEffect(() => {
    let iptal = false;
    fetchSchoolTeachers(kurum.id)
      .then((l) => {
        if (!iptal) setListe(l);
      })
      .catch((e) => {
        if (!iptal) setHata(hataMetni(e));
      });
    return () => {
      iptal = true;
    };
  }, [kurum.id, surum]);

  const cikar = async (t: KurumOgretmeni) => {
    if (
      !window.confirm(
        `${t.full_name} adlı öğretmeni ${kurum.ad} kurumundan çıkarmak istiyor musunuz? Bu kurumun sınıflarından da ayrılır; sınıflar ve öğrenciler yerinde kalır.`
      )
    )
      return;
    setMesgul(t.teacher_id);
    setHata(null);
    try {
      await removeSchoolTeacher(kurum.id, t.teacher_id);
      setSurum((s) => s + 1);
      onDegisti();
    } catch (e) {
      setHata(hataMetni(e));
    } finally {
      setMesgul(null);
    }
  };

  return (
    <details className="bg-white p-4 rounded-2xl border border-violet-200 shadow-xs">
      <summary className="text-sm font-extrabold text-slate-900 cursor-pointer select-none">
        Kurum yönetimi: {kurum.ad}
        {liste ? ` (${liste.length} öğretmen)` : ''}
      </summary>
      <p className="mt-1 text-[11px] text-slate-500">
        Kurumun yöneticisisiniz: kurumdaki bütün sınıflar aşağıdaki listede
        görünür; katılma isteklerini onaylayabilir, sınıf kodunu yenileyebilir
        ve kurumun sınıflarına sınav atayabilirsiniz.
      </p>
      {hata && (
        <p role="alert" className="mt-2 text-xs font-semibold text-rose-700">
          {hata}
        </p>
      )}
      {liste === null ? (
        !hata && <p className="mt-3 text-xs text-slate-400">Yükleniyor...</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100">
          {liste.map((t) => (
            <li
              key={t.teacher_id}
              className="py-2 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-800 truncate">
                  {t.full_name}
                  {t.teacher_id === teacherId ? ' (sen)' : ''}
                </p>
                <p className="text-[11px] text-slate-500">
                  {t.is_school_admin ? 'Kurum yöneticisi • ' : ''}
                  {t.class_count} sınıf
                </p>
              </div>
              {t.teacher_id !== teacherId && !t.is_school_admin && (
                <button
                  type="button"
                  disabled={mesgul === t.teacher_id}
                  onClick={() => cikar(t)}
                  className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold cursor-pointer disabled:opacity-40 shrink-0"
                >
                  Kurumdan çıkar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
};

/* ------------------------------------------------------------------ */
/* Öğretmen: elindeki kurum yöneticisi kodunu girer                     */
/* ------------------------------------------------------------------ */

export const KurumYoneticisiKoduGir: React.FC<{ onTamam: () => void }> = ({
  onTamam,
}) => {
  const [kod, setKod] = useState('');
  const [mesgul, setMesgul] = useState(false);
  const [sonuc, setSonuc] = useState<{ tur: 'ok' | 'err'; metin: string } | null>(
    null
  );

  const gonder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kod.trim()) return;
    setMesgul(true);
    setSonuc(null);
    try {
      const ad = await claimSchoolAdminInvite(kod);
      setSonuc({ tur: 'ok', metin: `Artık ${ad} kurumunun yöneticisisiniz.` });
      setKod('');
      onTamam();
    } catch (err) {
      setSonuc({ tur: 'err', metin: hataMetni(err) });
    } finally {
      setMesgul(false);
    }
  };

  return (
    <form onSubmit={gonder} className="space-y-2 pt-3 border-t border-slate-100">
      <label
        htmlFor="kurum-yonetici-kodu"
        className="block text-[11px] font-extrabold text-slate-500 uppercase tracking-wider"
      >
        Kurum yöneticisi kodunuz mu var?
      </label>
      <div className="flex gap-2">
        <input
          id="kurum-yonetici-kodu"
          value={kod}
          onChange={(e) => setKod(e.target.value.toUpperCase())}
          placeholder="KY-XXXXX"
          maxLength={24}
          autoComplete="off"
          className="flex-1 min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono font-bold tracking-wider text-slate-900 focus:border-indigo-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={mesgul || !kod.trim()}
          className="px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-black cursor-pointer"
        >
          {mesgul ? '...' : 'Kodu kullan'}
        </button>
      </div>
      <p className="text-[11px] text-slate-500">
        Bu kodu yalnızca site yöneticisi verir.
      </p>
      {sonuc && (
        <p
          role={sonuc.tur === 'err' ? 'alert' : 'status'}
          className={`text-xs font-semibold ${
            sonuc.tur === 'ok' ? 'text-emerald-700' : 'text-rose-700'
          }`}
        >
          {sonuc.metin}
        </p>
      )}
    </form>
  );
};

/* ------------------------------------------------------------------ */
/* Site yöneticisi: kurum yöneticisi kodu üretir                        */
/* ------------------------------------------------------------------ */

export const KurumYoneticisiDavetleri: React.FC<{
  onKopyala: (anahtar: string, metin: string) => void;
  kopyalanan: string | null;
}> = ({ onKopyala, kopyalanan }) => {
  const [aranan, setAranan] = useState('');
  const [sonuclar, setSonuclar] = useState<{ q: string; okullar: School[] } | null>(
    null
  );
  const [secili, setSecili] = useState<School | null>(null);
  const [saat, setSaat] = useState(72);
  const [davetler, setDavetler] = useState<KurumYoneticisiDaveti[]>([]);
  const [simdi, setSimdi] = useState(0);
  const [mesgul, setMesgul] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [surum, setSurum] = useState(0);

  useEffect(() => {
    let iptal = false;
    listSchoolAdminInvites()
      .then((l) => {
        if (iptal) return;
        setDavetler(l);
        setSimdi(Date.now());
      })
      .catch(() => {
        /* liste okunamazsa boş kalır */
      });
    return () => {
      iptal = true;
    };
  }, [surum]);

  const q = aranan.trim();
  useEffect(() => {
    if (q.length < 2) return;
    let iptal = false;
    const t = window.setTimeout(() => {
      searchSchools(q)
        .then((okullar) => {
          if (!iptal) setSonuclar({ q, okullar });
        })
        .catch(() => {
          /* arama başarısızsa liste boş */
        });
    }, 250);
    return () => {
      iptal = true;
      window.clearTimeout(t);
    };
  }, [q]);
  const bulunan = sonuclar && sonuclar.q === q && q.length >= 2 ? sonuclar.okullar : [];

  const uret = async () => {
    if (!secili) return;
    setMesgul(true);
    setHata(null);
    try {
      await createSchoolAdminInvite(secili.id, saat);
      setSurum((s) => s + 1);
    } catch (e) {
      setHata(hataMetni(e));
    } finally {
      setMesgul(false);
    }
  };

  return (
    <div className="space-y-3 pt-4 border-t-2 border-violet-100">
      <div>
        <h3 className="text-sm font-extrabold text-violet-900">
          Kurum Yöneticisi Kodu
        </h3>
        <p className="text-[11px] text-slate-600 mt-0.5">
          Kodu kullanan kişi seçilen kurumun yöneticisi olur: kurumun bütün
          sınıflarını, öğretmenlerini ve sonuçlarını görür. Bu kodu yalnızca
          site yöneticisi üretebilir.
        </p>
      </div>

      {secili ? (
        <div className="p-2.5 rounded-xl bg-violet-50 border border-violet-200 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-bold text-violet-900 truncate">{secili.ad}</p>
            <p className="text-[11px] text-violet-700">
              {secili.ilce} / {secili.il}
              {secili.kurum_kodu ? ` • ${secili.kurum_kodu}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSecili(null)}
            className="text-[11px] font-bold text-violet-700 underline cursor-pointer shrink-0"
          >
            Değiştir
          </button>
        </div>
      ) : (
        <div>
          <input
            aria-label="Kurum ara"
            value={aranan}
            onChange={(e) => setAranan(e.target.value)}
            placeholder="Kurum adı, ilçe ya da MEB kodu"
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-violet-500 focus:outline-none"
          />
          {bulunan.length > 0 && (
            <ul className="mt-1 max-h-44 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
              {bulunan.map((o) => (
                <li key={o.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSecili(o);
                      setAranan('');
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-violet-50 cursor-pointer"
                  >
                    <span className="block text-xs font-bold text-slate-800">{o.ad}</span>
                    <span className="block text-[10px] text-slate-500">
                      {o.ilce} / {o.il}
                      {o.kurum_kodu ? ` • ${o.kurum_kodu}` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {q.length >= 2 && sonuclar?.q === q && bulunan.length === 0 && (
            <p className="mt-1 text-[11px] text-slate-500">Kurum bulunamadı.</p>
          )}
        </div>
      )}

      <div className="flex items-center gap-2">
        <select
          aria-label="Kodun geçerlilik süresi"
          value={saat}
          onChange={(e) => setSaat(Number(e.target.value))}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800"
        >
          <option value={24}>24 Saat</option>
          <option value={72}>3 Gün</option>
          <option value={168}>7 Gün</option>
        </select>
        <button
          type="button"
          disabled={!secili || mesgul}
          onClick={uret}
          className="flex-1 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-black cursor-pointer"
        >
          {mesgul ? 'Üretiliyor...' : '+ Yönetici Kodu Üret'}
        </button>
      </div>
      {hata && (
        <p role="alert" className="text-xs font-semibold text-rose-700">
          {hata}
        </p>
      )}

      {davetler.length > 0 && (
        <ul className="space-y-2">
          {davetler.map((d) => {
            const kullanildi = Boolean(d.used_at);
            const doldu = !kullanildi && new Date(d.expires_at).getTime() <= simdi;
            const aktif = !kullanildi && !doldu;
            return (
              <li
                key={d.id}
                className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                  aktif ? 'bg-violet-50/60 border-violet-200' : 'bg-slate-50 border-slate-200 opacity-75'
                }`}
              >
                <div className="min-w-0">
                  <p className="font-mono text-sm font-black tracking-wider text-slate-900">
                    {d.code}
                  </p>
                  <p className="text-[11px] font-semibold text-slate-700 truncate">
                    {d.school_name}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    {kullanildi
                      ? `${d.used_by_name ?? 'Bir kullanıcı'} kullandı • ${tarih(d.used_at as string)}`
                      : doldu
                        ? 'Süresi doldu'
                        : `Son geçerlilik: ${tarih(d.expires_at)}`}
                  </p>
                </div>
                {aktif && (
                  <button
                    type="button"
                    onClick={() => onKopyala(`ky-${d.id}`, d.code)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer shrink-0 ${
                      kopyalanan === `ky-${d.id}`
                        ? 'bg-emerald-500 text-white'
                        : 'bg-violet-600 hover:bg-violet-500 text-white'
                    }`}
                  >
                    {kopyalanan === `ky-${d.id}` ? '✓' : 'Kopyala'}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
