import React, { useEffect, useState } from 'react';
import { anketSonuclari, type AnketSonucu } from '../services/anketService';

function tarihSaat(iso: string): string {
  return new Date(iso).toLocaleString('tr-TR', {
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function durumMetni(a: AnketSonucu): string {
  if (a.yanitlandi_at) return `Yanıtladı: ${tarihSaat(a.yanitlandi_at)}`;
  if (a.goruldu_at) return `Gördü, henüz doldurmadı: ${tarihSaat(a.goruldu_at)}`;
  return 'Henüz görmedi';
}

/** Yönetici: öğretmenlere gönderilen anketler ve gelen yanıtlar */
export const AnketSonuclari: React.FC<{
  getir?: () => Promise<AnketSonucu[]>;
}> = ({ getir = anketSonuclari }) => {
  const [anketler, setAnketler] = useState<AnketSonucu[] | null>(null);
  const [hata, setHata] = useState<boolean>(false);

  useEffect(() => {
    let iptal = false;
    getir()
      .then((liste) => {
        if (!iptal) setAnketler(liste);
      })
      .catch(() => {
        if (!iptal) setHata(true);
      });
    return () => {
      iptal = true;
    };
  }, [getir]);

  if (hata || !anketler || anketler.length === 0) {
    return (
      <p className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-sm font-semibold text-slate-600">
        {hata
          ? 'Anketler yüklenemedi. Sayfayı yenileyip tekrar deneyin.'
          : anketler
            ? 'Henüz bir öğretmene anket gönderilmedi.'
            : 'Anketler yükleniyor...'}
      </p>
    );
  }

  return (
    <div className="grid lg:grid-cols-2 gap-4 items-start">
      {anketler.map((a) => (
        <article
          key={a.id}
          className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4"
        >
          <header>
            <h3 className="text-base font-extrabold text-slate-900">{a.ogretmen}</h3>
            <p className="text-xs font-semibold text-slate-600 mt-0.5">{a.baslik}</p>
            <p
              className={`text-xs font-bold mt-1 ${
                a.yanitlandi_at ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {durumMetni(a)}
            </p>
          </header>
          {a.yanitlar && (
            <ol className="space-y-4">
              {a.sorular.map((s, i) => {
                const yanit = a.yanitlar?.[s.id];
                return (
                  <li key={s.id} className="space-y-1">
                    <p className="text-xs font-semibold text-slate-600 leading-snug">
                      {i + 1}. {s.soru}
                    </p>
                    {!yanit || yanit.length === 0 ? (
                      <p className="text-sm text-slate-500">Boş bıraktı</p>
                    ) : typeof yanit === 'string' ? (
                      <p className="text-sm font-semibold text-slate-900 leading-relaxed whitespace-pre-wrap break-words">
                        {yanit}
                      </p>
                    ) : (
                      <ul className="list-disc pl-5 text-sm font-semibold text-slate-900 leading-relaxed marker:text-indigo-400">
                        {yanit.map((y) => (
                          <li key={y}>{y}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </article>
      ))}
    </div>
  );
};
