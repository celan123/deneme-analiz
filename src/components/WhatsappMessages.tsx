import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { tumSayfalar } from '../lib/tumSayfalar';

interface MesajRow {
  id: number;
  sohbet: string | null;
  gonderen: string | null;
  yon: 'gelen' | 'giden' | string;
  mesaj: string | null;
  saat: string | null;
  tarih: string | null;
  mesaj_zamani: string | null;
  kaynak: string | null;
  yakalanma_zamani: string | null;
}

interface Sohbet {
  ad: string;
  mesajlar: MesajRow[];
  sonTs: number;
  onizleme: string;
  adet: number;
}

const AYLAR = [
  'Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz',
  'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara',
];

function ts(m: MesajRow): number {
  if (m.mesaj_zamani) {
    const t = Date.parse(m.mesaj_zamani);
    if (!isNaN(t)) return t;
  }
  if (m.tarih) {
    const saat = m.saat && /^\d{1,2}:\d{2}/.test(m.saat) ? m.saat.slice(0, 5) : '00:00';
    const t = Date.parse(`${m.tarih}T${saat}:00`);
    if (!isNaN(t)) return t;
  }
  if (m.yakalanma_zamani) {
    const t = Date.parse(m.yakalanma_zamani);
    if (!isNaN(t)) return t;
  }
  return 0;
}

function gunKey(m: MesajRow): string {
  if (m.tarih) return m.tarih;
  const d = new Date(ts(m));
  return isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

function gunYazi(key: string): string {
  if (!key) return '';
  const p = key.split('-');
  if (p.length !== 3) return key;
  return `${parseInt(p[2], 10)} ${AYLAR[parseInt(p[1], 10) - 1] || ''} ${p[0]}`;
}

function saatYazi(m: MesajRow): string {
  if (m.saat && /^\d{1,2}:\d{2}/.test(m.saat)) return m.saat.slice(0, 5);
  const t = ts(m);
  if (!t) return '';
  const d = new Date(t);
  return `${`0${d.getHours()}`.slice(-2)}:${`0${d.getMinutes()}`.slice(-2)}`;
}

function lower(s: string): string {
  return s.toLocaleLowerCase('tr');
}

export const WhatsappMessages: React.FC = () => {
  // --- Ara doğrulama: toplamın iki katının bir fazlası ---
  const [gecildi, setGecildi] = useState<boolean>(false);
  const [a, setA] = useState<number>(() => 1 + Math.floor(Math.random() * 9));
  const [b, setB] = useState<number>(() => 1 + Math.floor(Math.random() * 9));
  const [cevap, setCevap] = useState<string>('');
  const [gateHata, setGateHata] = useState<string>('');

  const yeniSoru = useCallback(() => {
    setA(1 + Math.floor(Math.random() * 9));
    setB(1 + Math.floor(Math.random() * 9));
    setCevap('');
  }, []);

  const dogrula = (e: React.FormEvent) => {
    e.preventDefault();
    const beklenen = 2 * (a + b) + 1;
    if (parseInt(cevap, 10) === beklenen) {
      setGateHata('');
      setGecildi(true);
    } else {
      yeniSoru();
      setGateHata('Yanlış cevap. Tekrar deneyin.');
    }
  };

  // --- Veri ---
  const [rows, setRows] = useState<MesajRow[]>([]);
  const [yukleniyor, setYukleniyor] = useState<boolean>(false);
  const [hata, setHata] = useState<string>('');
  const [secili, setSecili] = useState<string | null>(null);
  const [filtre, setFiltre] = useState<string>('');

  const yukle = useCallback(() => {
    if (!supabase) {
      setHata('Supabase yapılandırılmamış.');
      return;
    }
    setYukleniyor(true);
    setHata('');
    const client = supabase;
    // .limit(10000) sunucuda 1000'e kesiliyordu; mesajlar sayfa sayfa okunur.
    tumSayfalar((from, to) =>
      client
        .from('whatsapp_mesajlar')
        .select('*')
        .order('id', { ascending: true })
        .range(from, to)
    ).then(
      (data) => {
        setYukleniyor(false);
        setRows(data as MesajRow[]);
      },
      (error: { message?: string }) => {
        setYukleniyor(false);
        setHata(`Veri alınamadı: ${error?.message ?? String(error)}`);
      }
    );
  }, []);

  useEffect(() => {
    if (gecildi) yukle();
  }, [gecildi, yukle]);

  const sohbetler = useMemo<Sohbet[]>(() => {
    const map = new Map<string, MesajRow[]>();
    rows.forEach((m) => {
      const k = m.sohbet || '(adsız)';
      const arr = map.get(k);
      if (arr) arr.push(m);
      else map.set(k, [m]);
    });
    const liste: Sohbet[] = [];
    map.forEach((arr, ad) => {
      const sirali = arr.slice().sort((x, y) => ts(x) - ts(y));
      const son = sirali[sirali.length - 1];
      liste.push({
        ad,
        mesajlar: sirali,
        sonTs: ts(son),
        onizleme: `${son.yon === 'giden' ? 'Siz: ' : ''}${son.mesaj || ''}`,
        adet: sirali.length,
      });
    });
    return liste.sort((x, y) => y.sonTs - x.sonTs);
  }, [rows]);

  const f = filtre.trim();
  const fl = lower(f);
  const gorunenSohbetler = useMemo(() => {
    if (!f) return sohbetler;
    return sohbetler.filter(
      (c) =>
        lower(c.ad).includes(fl) ||
        c.mesajlar.some((m) => lower(m.mesaj || '').includes(fl)),
    );
  }, [sohbetler, f, fl]);

  const aktif = sohbetler.find((c) => c.ad === secili) || null;

  const csvIndir = () => {
    const kaynak = aktif ? [aktif] : sohbetler;
    const satirlar: string[][] = [['sohbet', 'tarih', 'saat', 'yon', 'gonderen', 'mesaj']];
    kaynak.forEach((c) => {
      c.mesajlar.forEach((m) => {
        if (f && !lower(m.mesaj || '').includes(fl) && !lower(c.ad).includes(fl)) return;
        satirlar.push([c.ad, m.tarih || '', saatYazi(m), m.yon || '', m.gonderen || '', m.mesaj || '']);
      });
    });
    const csv = satirlar
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `whatsapp_${aktif ? aktif.ad.replace(/[^\p{L}\p{N}]+/gu, '_') : 'tumu'}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (!gecildi) {
    return (
      <div className="max-w-md mx-auto mt-16 px-4">
        <form
          onSubmit={dogrula}
          className="bg-white rounded-2xl shadow-sm border border-slate-200 p-7 flex flex-col gap-4"
        >
          <h2 className="text-xl font-bold text-slate-900">Doğrulama</h2>
          <p className="text-sm text-slate-500">Devam etmek için işlemi yanıtla.</p>
          <div className="text-center text-3xl font-bold text-slate-800 tracking-wide">
            {a} + {b} = ?
          </div>
          <label className="text-sm text-slate-600 flex flex-col gap-1">
            Cevap
            <input
              autoFocus
              inputMode="numeric"
              value={cevap}
              onChange={(e) => setCevap(e.target.value)}
              className="px-3 py-2.5 rounded-lg border border-slate-300 focus:border-indigo-500 focus:outline-none"
            />
          </label>
          {gateHata && <div className="text-sm text-red-600">{gateHata}</div>}
          <button
            type="submit"
            className="px-4 py-2.5 rounded-lg bg-indigo-600 text-white font-semibold hover:bg-indigo-700 transition-colors"
          >
            Doğrula
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-4 py-4">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <h2 className="text-lg font-bold text-slate-900 mr-auto flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
          İnceleme Takibi
        </h2>
        <input
          type="search"
          value={filtre}
          onChange={(e) => setFiltre(e.target.value)}
          placeholder="Sohbet veya mesaj ara…"
          className="px-3 py-2 rounded-lg border border-slate-300 focus:border-indigo-500 focus:outline-none text-sm flex-1 min-w-[160px] max-w-xs"
        />
        <span className="text-xs text-slate-500">
          {rows.length ? `${rows.length} mesaj · ${sohbetler.length} sohbet` : ''}
        </span>
        <button onClick={yukle} className="px-3 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:border-indigo-500 hover:text-indigo-600">
          Yenile
        </button>
        <button onClick={csvIndir} className="px-3 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:border-indigo-500 hover:text-indigo-600">
          CSV indir
        </button>
      </div>

      {hata && <div className="text-sm text-red-600 mb-3">{hata}</div>}

      <div className="grid grid-cols-1 md:grid-cols-[320px_1fr] gap-3">
        {/* Sohbet listesi */}
        <div className={`${secili ? 'hidden md:block' : ''} border border-slate-200 rounded-xl bg-slate-50 overflow-hidden max-h-[70vh] overflow-y-auto`}>
          {yukleniyor ? (
            <div className="p-6 text-center text-slate-400 text-sm">Yükleniyor…</div>
          ) : gorunenSohbetler.length === 0 ? (
            <div className="p-6 text-center text-slate-400 text-sm">
              {rows.length ? 'Aramaya uyan sohbet yok.' : 'Henüz mesaj yok.'}
            </div>
          ) : (
            gorunenSohbetler.map((c) => {
              const d = new Date(c.sonTs);
              const zaman = c.sonTs ? `${d.getDate()} ${AYLAR[d.getMonth()]}` : '';
              return (
                <button
                  key={c.ad}
                  onClick={() => setSecili(c.ad)}
                  className={`w-full text-left px-3.5 py-3 border-b border-slate-200 grid gap-1 ${
                    c.ad === secili ? 'bg-indigo-50' : 'hover:bg-white'
                  }`}
                >
                  <div className="flex justify-between items-baseline gap-2">
                    <span className="font-semibold text-sm text-slate-800 truncate">{c.ad}</span>
                    <span className="text-[11px] text-slate-400 shrink-0">{zaman}</span>
                  </div>
                  <span className="text-xs text-slate-500 truncate">{c.onizleme}</span>
                  <span className="justify-self-start text-[11px] text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full">
                    {c.adet} mesaj
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Mesajlar */}
        <div className={`${secili ? '' : 'hidden md:block'} border border-slate-200 rounded-xl bg-white max-h-[70vh] overflow-y-auto p-3 sm:p-4`}>
          {!aktif ? (
            <div className="p-10 text-center text-slate-400 text-sm">Soldan bir sohbet seç.</div>
          ) : (
            <>
              <div className="flex items-center gap-2 mb-3 sticky top-0 bg-white pb-2">
                <button
                  onClick={() => setSecili(null)}
                  className="md:hidden px-2.5 py-1 rounded-lg border border-slate-300 text-sm"
                >
                  ‹ Geri
                </button>
                <span className="font-semibold text-slate-800">{aktif.ad}</span>
              </div>
              {(() => {
                let sonGun = '';
                const parts: React.ReactNode[] = [];
                aktif.mesajlar.forEach((m) => {
                  if (f && !lower(m.mesaj || '').includes(fl) && !lower(aktif.ad).includes(fl)) return;
                  const gk = gunKey(m);
                  if (gk !== sonGun) {
                    sonGun = gk;
                    parts.push(
                      <div key={`sep-${m.id}`} className="text-center my-3">
                        <span className="text-[11px] text-slate-500 bg-slate-100 border border-slate-200 px-2.5 py-0.5 rounded-full">
                          {gunYazi(gk)}
                        </span>
                      </div>,
                    );
                  }
                  const giden = m.yon === 'giden';
                  const gosterGonderen = !giden && m.gonderen && m.gonderen !== aktif.ad;
                  parts.push(
                    <div
                      key={m.id}
                      className={`max-w-[85%] md:max-w-[78%] my-1.5 px-3 py-2 rounded-xl text-sm leading-relaxed shadow-sm break-words ${
                        giden
                          ? 'ml-auto bg-emerald-50 border border-emerald-100 rounded-tr-sm'
                          : 'mr-auto bg-slate-50 border border-slate-200 rounded-tl-sm'
                      }`}
                    >
                      {gosterGonderen && (
                        <div className="text-[11px] font-semibold text-indigo-600 mb-0.5">{m.gonderen}</div>
                      )}
                      <div className="whitespace-pre-wrap">{m.mesaj}</div>
                      <div className="flex gap-1.5 justify-end items-center mt-1 text-[10px] text-slate-400">
                        {m.kaynak && <span className="uppercase tracking-wide opacity-70">{m.kaynak}</span>}
                        <span>{saatYazi(m)}</span>
                      </div>
                    </div>,
                  );
                });
                return parts;
              })()}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
