import React from 'react';

const STIL = `
@keyframes buket-gel { 0% { transform: translateY(14px) scale(.94); opacity: 0 } 100% { transform: none; opacity: 1 } }
@keyframes cicek-ac { 0% { transform: scale(0) } 70% { transform: scale(1.08) } 100% { transform: scale(1) } }
.buket { animation: buket-gel .7s ease-out both; }
.buket-cicek { transform-box: fill-box; transform-origin: center; animation: cicek-ac .7s cubic-bezier(.2,.8,.2,1) both; }
@media (prefers-reduced-motion: reduce) { .buket, .buket-cicek { animation: none; } }
`;

interface CicekProps {
  x: number;
  y: number;
  r: number;
  sira: number;
}

const gecikme = (sira: number) => ({ animationDelay: `${0.25 + sira * 0.09}s` });

const Gul: React.FC<CicekProps & { koyu: string; orta: string; acik: string }> = ({
  x,
  y,
  r,
  sira,
  koyu,
  orta,
  acik,
}) => (
  <g transform={`translate(${x} ${y}) scale(${r / 30})`}>
    <g className="buket-cicek" style={gecikme(sira)}>
      <circle r="30" fill={koyu} />
      <path d="M-29 -6 C-20 -30 8 -34 20 -22 C6 -20 -12 -12 -29 -6 Z" fill={orta} />
      <path d="M29 -4 C30 18 12 32 -6 29 C8 22 22 12 29 -4 Z" fill={orta} />
      <path d="M-28 6 C-24 24 -10 30 2 28 C-8 20 -18 12 -28 6 Z" fill={acik} />
      <circle r="17" fill={orta} />
      <path
        d="M-10 -2 C-8 -13 10 -13 11 -1 C11 9 -5 10 -5 1 C-5 -5 4 -5 4 0"
        fill="none"
        stroke={koyu}
        strokeWidth="3.2"
        strokeLinecap="round"
      />
    </g>
  </g>
);

const Papatya: React.FC<CicekProps> = ({ x, y, r, sira }) => (
  <g transform={`translate(${x} ${y}) scale(${r / 20})`}>
    <g className="buket-cicek" style={gecikme(sira)}>
      {Array.from({ length: 10 }, (_, i) => (
        <ellipse
          key={i}
          cx="0"
          cy="-13"
          rx="4.6"
          ry="8.5"
          fill="#ffffff"
          stroke="#e2e8f0"
          strokeWidth="0.8"
          transform={`rotate(${i * 36})`}
        />
      ))}
      <circle r="6.5" fill="#fbbf24" />
      <circle r="3" fill="#f59e0b" />
    </g>
  </g>
);

const Lale: React.FC<CicekProps & { koyu: string; acik: string; egim: number }> = ({
  x,
  y,
  r,
  sira,
  koyu,
  acik,
  egim,
}) => (
  <g transform={`translate(${x} ${y}) rotate(${egim}) scale(${r / 24})`}>
    <g className="buket-cicek" style={gecikme(sira)}>
      <path d="M-17 -16 C-20 12 -10 24 0 24 C10 24 20 12 17 -16 C11 -12 7 -8 0 -20 C-7 -8 -11 -12 -17 -16 Z" fill={koyu} />
      <path d="M0 -20 C-9 -8 -9 14 0 24 C9 14 9 -8 0 -20 Z" fill={acik} />
    </g>
  </g>
);

/** Elle çizilmiş çiçek buketi (gül, papatya, lale). */
export const CicekBuketi: React.FC<{ className?: string }> = ({
  className = 'w-44 h-52',
}) => (
  <svg viewBox="0 0 240 285" className={className} role="img" aria-label="Çiçek buketi">
    <style>{STIL}</style>
    <g className="buket">
      {/* arka kâğıt */}
      <path d="M22 108 L62 78 L178 78 L218 108 L132 262 L108 262 Z" fill="#fde9d3" />
      {/* yapraklar */}
      <g fill="#3f8f55">
        <path d="M40 104 C14 92 10 62 20 46 C40 56 52 80 40 104 Z" />
        <path d="M200 104 C226 92 230 62 220 46 C200 56 188 80 200 104 Z" />
        <path d="M86 48 C74 26 82 8 94 2 C104 16 102 36 86 48 Z" />
        <path d="M156 48 C168 26 160 8 148 2 C138 16 140 36 156 48 Z" />
      </g>
      <g fill="none" stroke="#2f6f41" strokeWidth="1.6" strokeLinecap="round">
        <path d="M38 98 C30 82 24 66 21 52" />
        <path d="M202 98 C210 82 216 66 219 52" />
        <path d="M87 44 C90 30 93 18 94 8" />
        <path d="M155 44 C152 30 149 18 148 8" />
      </g>
      {/* çiçekler */}
      <Lale x={64} y={52} r={24} sira={0} koyu="#7c3aed" acik="#a78bfa" egim={-20} />
      <Lale x={176} y={52} r={24} sira={1} koyu="#f97316" acik="#fdba74" egim={20} />
      <Gul x={120} y={42} r={29} sira={2} koyu="#be123c" orta="#e11d48" acik="#fb7185" />
      <Papatya x={90} y={76} r={20} sira={3} />
      <Papatya x={152} y={78} r={20} sira={4} />
      <Gul x={52} y={98} r={27} sira={5} koyu="#db2777" orta="#f472b6" acik="#fbcfe8" />
      <Gul x={188} y={98} r={27} sira={6} koyu="#db2777" orta="#f472b6" acik="#fbcfe8" />
      <Gul x={120} y={104} r={31} sira={7} koyu="#d97706" orta="#fbbf24" acik="#fde68a" />
      <Papatya x={84} y={122} r={18} sira={8} />
      <Papatya x={157} y={124} r={18} sira={9} />
      {/* ön kâğıt */}
      <path d="M22 108 C58 142 92 146 120 136 L132 262 L108 262 Z" fill="#fbd5b0" />
      <path d="M218 108 C182 142 148 146 120 136 L108 262 L132 262 Z" fill="#fcdfc2" />
      <path d="M120 136 L116 262" stroke="#f0b98a" strokeWidth="1.6" fill="none" />
      {/* kurdele */}
      <path d="M92 214 L148 214 L143 230 L97 230 Z" fill="#4f46e5" />
      <path d="M120 222 C104 202 78 206 82 220 C84 234 106 232 120 222 Z" fill="#6366f1" />
      <path d="M120 222 C136 202 162 206 158 220 C156 234 134 232 120 222 Z" fill="#6366f1" />
      <path d="M117 226 L102 262 L112 257 L117 266 L122 228 Z" fill="#4338ca" />
      <path d="M123 226 L138 262 L128 257 L123 266 L118 228 Z" fill="#4f46e5" />
      <circle cx="120" cy="222" r="7" fill="#4338ca" />
    </g>
  </svg>
);
