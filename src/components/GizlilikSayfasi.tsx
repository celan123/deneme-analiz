import React from 'react';
import { KAYIT_BELGELERI, VERI_SORUMLUSU } from '../content/kvkkMetinleri';
import type { KvkkBelge } from '../content/kvkkMetinleri';
import { Logo } from './Logo';

/**
 * Herkese açık gizlilik sayfası (/gizlilik). Kayıt ekranında onaylanan
 * metinlerin aynısını gösterir; Google giriş ayarındaki gizlilik bağlantısı
 * buraya verilir. Giriş gerektirmez.
 */
export const GizlilikSayfasi: React.FC = () => {
  const ogrenci = KAYIT_BELGELERI.student;
  const ogretmen = KAYIT_BELGELERI.teacher;

  const belge = (b: KvkkBelge) => (
    <section key={b.id} className="space-y-3">
      <div>
        <h3 className="text-base font-extrabold text-slate-900">{b.baslik}</h3>
        <p className="text-[11px] font-bold text-slate-400">Sürüm {b.surum}</p>
      </div>
      {b.bolumler.map((bolum) => (
        <div key={bolum.baslik} className="space-y-1.5">
          <h4 className="text-sm font-bold text-slate-800">{bolum.baslik}</h4>
          <ul className="list-disc pl-5 space-y-1">
            {bolum.satirlar.map((satir) => (
              <li key={satir} className="text-sm text-slate-700 leading-relaxed">
                {satir}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );

  return (
    <div className="min-h-screen bg-slate-100/80 p-4 sm:p-8">
      <main className="max-w-2xl mx-auto bg-white rounded-2xl shadow-xl border border-slate-200 p-6 sm:p-8 space-y-8">
        <header className="flex items-center gap-4">
          <Logo className="w-16 h-16 shrink-0" />
          <div>
            <h1 className="text-xl font-black text-slate-900">
              ARMA LİG Gizlilik ve KVKK Metinleri
            </h1>
            <p className="text-sm text-slate-600">
              Kayıt sırasında okunan ve onaylanan metinlerin güncel hâli.
              İletişim: {VERI_SORUMLUSU.eposta}
            </p>
          </div>
        </header>

        <div className="space-y-6">
          <h2 className="text-xs font-extrabold text-indigo-700 uppercase tracking-wide">
            Öğrenciler ve veliler
          </h2>
          {[ogrenci.aydinlatma, ...ogrenci.onaylar].map(belge)}
        </div>

        <div className="space-y-6 pt-6 border-t border-slate-200">
          <h2 className="text-xs font-extrabold text-indigo-700 uppercase tracking-wide">
            Öğretmenler
          </h2>
          {[ogretmen.aydinlatma, ...ogretmen.onaylar].map(belge)}
        </div>

        <p className="pt-6 border-t border-slate-200 text-center">
          <a
            href="/"
            className="text-sm font-bold text-indigo-700 underline"
          >
            ARMA LİG’e dön
          </a>
        </p>
      </main>
    </div>
  );
};
