import React from 'react';

/** Bekleme ekranında gül gösterilecek kullanıcılar (giriş e-postası). */
export const GUL_KULLANICILARI = ['gulamin@armalig.com'];

export function gulGosterilsinMi(email?: string | null): boolean {
  return Boolean(email && GUL_KULLANICILARI.includes(email.toLowerCase()));
}

const STIL = `
@keyframes gul-acil { 0% { transform: scale(.55); opacity: 0 } 60% { opacity: 1 } 100% { transform: scale(1); opacity: 1 } }
@keyframes gul-salin { 0%, 100% { transform: rotate(-2.5deg) } 50% { transform: rotate(2.5deg) } }
@keyframes gul-yaprak { 0%, 100% { transform: rotate(0deg) } 50% { transform: rotate(-4deg) } }
.gul-govde { transform-origin: 100px 250px; animation: gul-salin 4.5s ease-in-out infinite; }
.gul-tac { transform-origin: 100px 110px; animation: gul-acil 1.6s cubic-bezier(.2,.8,.2,1) both; }
.gul-yaprak { transform-origin: 98px 178px; animation: gul-yaprak 4.5s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { .gul-govde, .gul-tac, .gul-yaprak { animation: none; } }
`;

/** Elle çizilmiş, açılan ve hafifçe salınan kırmızı gül. */
export const Gul: React.FC<{ className?: string }> = ({ className = 'w-28 h-36' }) => (
  <svg viewBox="0 0 200 260" className={className} role="img" aria-label="Gül">
    <style>{STIL}</style>
    <g className="gul-govde">
      {/* sap ve dikenler */}
      <path d="M100 124 C96 160 106 200 98 252" fill="none" stroke="#3f7d3a" strokeWidth="6" strokeLinecap="round" />
      <path d="M99 150 l-9 -4 l8 9 Z M102 214 l9 -5 l-7 10 Z" fill="#3f7d3a" />
      {/* yapraklar */}
      <g className="gul-yaprak">
        <path d="M98 178 C80 160 52 162 40 176 C56 192 84 192 98 178 Z" fill="#4d9a45" />
        <path d="M98 178 C78 174 60 174 44 177" fill="none" stroke="#2f6a2b" strokeWidth="1.8" />
      </g>
      <path d="M101 200 C118 186 146 188 158 200 C142 214 114 214 101 200 Z" fill="#4d9a45" />
      <path d="M101 200 C120 197 138 197 154 200" fill="none" stroke="#2f6a2b" strokeWidth="1.8" />
      {/* çanak yaprakları */}
      <path d="M100 132 C88 130 76 122 72 112 C86 118 94 120 100 124 C106 120 114 118 128 112 C124 122 112 130 100 132 Z" fill="#3f7d3a" />

      {/* taç */}
      <g className="gul-tac">
        {/* arka taç yaprakları (dalgalı üst kenar) */}
        <path d="M52 80 C46 50 68 30 86 38 C92 26 108 26 114 38 C132 30 154 50 148 80 C142 110 58 110 52 80 Z" fill="#9f1239" />
        {/* tomurcuk ve sarmal */}
        <path d="M72 60 C72 40 128 40 128 60 C128 76 72 76 72 60 Z" fill="#e11d48" />
        <path d="M82 58 C84 46 116 44 119 57" fill="none" stroke="#881337" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M100 50 C91 50 89 61 99 62 C107 63 109 54 103 52" fill="none" stroke="#881337" strokeWidth="2.6" strokeLinecap="round" />
        {/* yanlardan saran yapraklar */}
        <path d="M52 80 C58 62 80 60 98 72 C96 98 84 112 70 108 C56 102 50 92 52 80 Z" fill="#f43f5e" stroke="#9f1239" strokeWidth="1.5" />
        <path d="M148 80 C142 62 120 60 102 72 C104 98 116 112 130 108 C144 102 150 92 148 80 Z" fill="#e11d48" stroke="#9f1239" strokeWidth="1.5" />
        {/* öndeki kâse yaprağı */}
        <path d="M64 96 C78 82 122 82 136 96 C130 118 114 126 100 126 C86 126 70 118 64 96 Z" fill="#f43f5e" stroke="#9f1239" strokeWidth="1.5" />
        <path d="M76 100 C86 92 114 92 124 100" fill="none" stroke="#fecdd3" strokeWidth="2.5" strokeLinecap="round" opacity=".85" />
        <path d="M60 78 C64 70 72 66 80 66" fill="none" stroke="#fecdd3" strokeWidth="2" strokeLinecap="round" opacity=".7" />
      </g>
    </g>
  </svg>
);

/** Gülistan'ın bekleme ekranı: gül + kısa karşılama. */
export const GulKarsilama: React.FC<{ ad?: string | null; altMetin?: string }> = ({
  ad,
  altMetin = 'Sorular hazırlanıyor...',
}) => (
  <div className="bg-white rounded-3xl border border-rose-100 p-8 text-center space-y-3 shadow-xs">
    <Gul className="w-32 h-40 mx-auto" />
    <h2 className="text-lg font-extrabold text-rose-700">
      Hoş geldin{ad ? `, ${ad}` : ''}
    </h2>
    <p className="text-xs font-bold text-slate-500">{altMetin}</p>
  </div>
);
