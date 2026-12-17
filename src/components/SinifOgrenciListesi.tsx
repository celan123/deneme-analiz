import React, { useEffect, useState } from 'react';
import {
  fetchClassroomStudents,
  updateStudentByTeacher,
  type SinifOgrencisi,
} from '../services/classroomService';

interface SinifOgrenciListesiProps {
  classroomId: string;
  classroomName: string;
  onClose: () => void;
  /** Ad değişince lobi kartındaki listeyi de güncellemek için */
  onStudentRenamed: (studentId: string, fullName: string) => void;
}

const SIFRE_HARFLERI = 'abcdefghjkmnpqrstuvwxyz23456789';

/** Tahtada okunması kolay, karışan harfleri (l, i, o, 0, 1) içermeyen şifre */
function sifreUret(uzunluk = 8): string {
  const sayilar = new Uint32Array(uzunluk);
  crypto.getRandomValues(sayilar);
  return Array.from(sayilar, (n) => SIFRE_HARFLERI[n % SIFRE_HARFLERI.length]).join('');
}

function hataMesaji(err: unknown, varsayilan: string): string {
  const e = err as { code?: string; message?: string } | null;
  if (e?.code === 'PGRST202') {
    return 'Bu özellik için veritabanı güncellemesi henüz yapılmadı.';
  }
  return e?.message || varsayilan;
}

const KalemSimgesi: React.FC = () => (
  <svg
    viewBox="0 0 20 20"
    fill="currentColor"
    aria-hidden="true"
    className="w-4 h-4"
  >
    <path d="M13.586 3.586a2 2 0 1 1 2.828 2.828l-.793.793-2.828-2.828.793-.793ZM11.379 5.793 3 14.172V17h2.828l8.38-8.379-2.83-2.828Z" />
  </svg>
);

export const SinifOgrenciListesi: React.FC<SinifOgrenciListesiProps> = ({
  classroomId,
  classroomName,
  onClose,
  onStudentRenamed,
}) => {
  const [ogrenciler, setOgrenciler] = useState<SinifOgrencisi[] | null>(null);
  const [yuklemeHatasi, setYuklemeHatasi] = useState<string | null>(null);

  const [duzenlenen, setDuzenlenen] = useState<SinifOgrencisi | null>(null);
  const [ad, setAd] = useState('');
  const [eposta, setEposta] = useState('');
  const [sifre, setSifre] = useState('');
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const [formHatasi, setFormHatasi] = useState<string | null>(null);
  const [bilgi, setBilgi] = useState<string | null>(null);

  useEffect(() => {
    let iptal = false;
    fetchClassroomStudents(classroomId)
      .then((liste) => {
        if (!iptal) setOgrenciler(liste);
      })
      .catch((err) => {
        if (!iptal) {
          setYuklemeHatasi(hataMesaji(err, 'Öğrenci listesi alınamadı.'));
        }
      });
    return () => {
      iptal = true;
    };
  }, [classroomId]);

  useEffect(() => {
    const kapat = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || kaydediliyor) return;
      if (duzenlenen) setDuzenlenen(null);
      else onClose();
    };
    window.addEventListener('keydown', kapat);
    return () => window.removeEventListener('keydown', kapat);
  }, [duzenlenen, kaydediliyor, onClose]);

  const duzenle = (o: SinifOgrencisi) => {
    setDuzenlenen(o);
    setAd(o.full_name);
    setEposta(o.email);
    setSifre('');
    setFormHatasi(null);
    setBilgi(null);
  };

  const kaydet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!duzenlenen || kaydediliyor) return;
    setKaydediliyor(true);
    setFormHatasi(null);
    try {
      const sonuc = await updateStudentByTeacher({
        studentId: duzenlenen.student_id,
        fullName: ad,
        email: eposta,
        password: sifre.trim() || undefined,
      });
      setOgrenciler((liste) =>
        (liste ?? []).map((o) =>
          o.student_id === duzenlenen.student_id
            ? { ...o, full_name: sonuc.full_name, email: sonuc.email }
            : o
        )
      );
      onStudentRenamed(duzenlenen.student_id, sonuc.full_name);
      setBilgi(
        sonuc.sifre_degisti
          ? `${sonuc.full_name} güncellendi. Yeni şifre: ${sifre.trim()} — öğrenciye ilet.`
          : `${sonuc.full_name} güncellendi.`
      );
      setDuzenlenen(null);
    } catch (err) {
      setFormHatasi(hataMesaji(err, 'Öğrenci bilgileri kaydedilemedi.'));
    } finally {
      setKaydediliyor(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sinif-ogrenci-baslik"
      onClick={(e) => {
        if (e.target === e.currentTarget && !kaydediliyor) onClose();
      }}
    >
      <div className="w-full max-w-lg max-h-[85vh] flex flex-col rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200">
          <h2
            id="sinif-ogrenci-baslik"
            className="text-base font-extrabold text-slate-900"
          >
            {classroomName} öğrencileri
            {ogrenciler && (
              <span className="ml-2 text-xs font-bold text-slate-500">
                ({ogrenciler.length})
              </span>
            )}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={kaydediliyor}
            aria-label="Kapat"
            className="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-500 text-lg font-bold cursor-pointer"
          >
            ×
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-3">
          {bilgi && (
            <p className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800 select-all">
              {bilgi}
            </p>
          )}

          {duzenlenen ? (
            <form onSubmit={kaydet} className="space-y-3">
              <p className="text-xs text-slate-500">
                <strong className="text-slate-800">{duzenlenen.full_name}</strong>{' '}
                bilgilerini düzelt
              </p>
              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-slate-600">
                  Ad Soyad
                </span>
                <input
                  type="text"
                  value={ad}
                  onChange={(e) => setAd(e.target.value)}
                  required
                  minLength={3}
                  maxLength={80}
                  autoFocus
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-slate-600">
                  E-posta (giriş adı)
                </span>
                <input
                  type="email"
                  value={eposta}
                  onChange={(e) => setEposta(e.target.value)}
                  required
                  maxLength={254}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </label>
              <div className="space-y-1">
                <span className="block text-[11px] font-bold text-slate-600">
                  Yeni şifre
                </span>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={sifre}
                    onChange={(e) => setSifre(e.target.value)}
                    minLength={6}
                    maxLength={72}
                    autoComplete="off"
                    placeholder="Değiştirmek istemiyorsan boş bırak"
                    className="flex-1 min-w-0 rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => setSifre(sifreUret())}
                    className="px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer shrink-0"
                  >
                    Şifre oluştur
                  </button>
                </div>
              </div>

              {formHatasi && (
                <p className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
                  {formHatasi}
                </p>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDuzenlenen(null)}
                  disabled={kaydediliyor}
                  className="flex-1 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  disabled={kaydediliyor}
                  className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
                >
                  {kaydediliyor ? 'Kaydediliyor…' : 'Kaydet'}
                </button>
              </div>
            </form>
          ) : yuklemeHatasi ? (
            <p className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
              {yuklemeHatasi}
            </p>
          ) : ogrenciler === null ? (
            <p className="text-xs text-slate-500">Öğrenciler yükleniyor…</p>
          ) : ogrenciler.length === 0 ? (
            <p className="text-xs text-slate-500">
              Bu sınıfa henüz öğrenci katılmadı.
            </p>
          ) : (
            <ol className="space-y-1.5">
              {ogrenciler.map((o, i) => (
                <li
                  key={o.student_id}
                  className="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2"
                >
                  <span className="w-6 text-right text-[11px] font-bold text-slate-400 shrink-0">
                    {i + 1}.
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-slate-900 truncate">
                      {o.full_name}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {o.email}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => duzenle(o)}
                    aria-label={`${o.full_name} bilgilerini düzelt`}
                    title="Bilgileri düzelt"
                    className="w-8 h-8 shrink-0 flex items-center justify-center rounded-lg text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                  >
                    <KalemSimgesi />
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
};
