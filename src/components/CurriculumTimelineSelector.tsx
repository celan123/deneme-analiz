import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { WizardOutcomeRow } from '../services/adminService';
import {
  ACADEMIC_MONTHS,
  TOTAL_WEEKS,
  getMonthForWeek,
  type MonthSegment,
} from '../utils/examWizard';

interface CurriculumTimelineSelectorProps {
  /** Havuzun kazanım özeti (veritabanında sayılır; havuz indirilmez) */
  outcomes: WizardOutcomeRow[];
  startWeek: number;
  endWeek: number;
  onRangeChange: (startWeek: number, endWeek: number) => void;
  /** Ders adı → kapsamdan çıkarılan kazanım kodları */
  excludedOutcomes: Record<string, string[]>;
  onExcludedChange: (subject: string, codes: string[]) => void;
  subjects: string[];
}

interface OutcomeSummary {
  outcome_code: string;
  outcome_title: string;
  subject: string;
  minWeek: number;
  questionCount: number;
}

export const CurriculumTimelineSelector: React.FC<
  CurriculumTimelineSelectorProps
> = ({
  outcomes,
  startWeek,
  endWeek,
  onRangeChange,
  excludedOutcomes,
  onExcludedChange,
  subjects,
}) => {
  const [draggingHandle, setDraggingHandle] = useState<'start' | 'end' | null>(
    null
  );
  const barRef = useRef<HTMLDivElement | null>(null);

  // Sürükleme sırasında en güncel start/end değerlerine erişmek için ref
  const rangeRef = useRef({ startWeek, endWeek, onRangeChange });
  rangeRef.current = { startWeek, endWeek, onRangeChange };

  useEffect(() => {
    if (!draggingHandle) return;

    const handlePointerMove = (e: PointerEvent) => {
      const bar = barRef.current;
      if (!bar) return;
      const rect = bar.getBoundingClientRect();
      if (rect.width <= 0) return;

      const ratio = Math.min(
        1,
        Math.max(0, (e.clientX - rect.left) / rect.width)
      );
      const week = Math.min(
        TOTAL_WEEKS,
        Math.max(1, Math.round(ratio * (TOTAL_WEEKS - 1)) + 1)
      );

      const {
        startWeek: curStart,
        endWeek: curEnd,
        onRangeChange: notify,
      } = rangeRef.current;

      if (draggingHandle === 'start') {
        const clampedStart = Math.min(week, curEnd);
        if (clampedStart !== curStart) {
          notify(clampedStart, curEnd);
        }
      } else {
        const clampedEnd = Math.max(week, curStart);
        if (clampedEnd !== curEnd) {
          notify(curStart, clampedEnd);
        }
      }
    };

    const handlePointerUp = () => {
      setDraggingHandle(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [draggingHandle]);

  // Kazanım özetini ders -> kazanım bazında grupla
  const outcomesBySubject = useMemo(() => {
    const subjectMap = new Map<string, Map<string, OutcomeSummary>>();

    for (const o of outcomes) {
      const subject = o.subject || 'Genel';
      if (!subjects.includes(subject)) continue;

      let outcomeMap = subjectMap.get(subject);
      if (!outcomeMap) {
        outcomeMap = new Map<string, OutcomeSummary>();
        subjectMap.set(subject, outcomeMap);
      }

      const week = o.min_week >= 1 ? o.min_week : 1;
      const count = Number(o.soru_sayisi) || 0;

      const existing = outcomeMap.get(o.outcome_code);
      if (!existing) {
        outcomeMap.set(o.outcome_code, {
          outcome_code: o.outcome_code,
          outcome_title: o.outcome_title,
          subject,
          minWeek: week,
          questionCount: count,
        });
      } else {
        existing.questionCount += count;
        if (week < existing.minWeek) {
          existing.minWeek = week;
        }
      }
    }

    const result = new Map<string, OutcomeSummary[]>();
    for (const [subject, outcomeMap] of subjectMap.entries()) {
      result.set(
        subject,
        Array.from(outcomeMap.values()).sort((a, b) =>
          a.outcome_code.localeCompare(b.outcome_code, 'tr')
        )
      );
    }
    return result;
  }, [outcomes, subjects]);

  const leftPercent = ((startWeek - 1) / TOTAL_WEEKS) * 100;
  const widthPercent = ((endWeek - startWeek + 1) / TOTAL_WEEKS) * 100;

  const startMonth = getMonthForWeek(startWeek);
  const endMonth = getMonthForWeek(endWeek);

  const handleWeekClick = (week: number) => {
    if (draggingHandle) return;
    if (week < startWeek) {
      onRangeChange(week, endWeek);
    } else if (week > endWeek) {
      onRangeChange(startWeek, week);
    } else {
      const distToStart = Math.abs(week - startWeek);
      const distToEnd = Math.abs(endWeek - week);
      if (distToStart <= distToEnd) {
        onRangeChange(week, endWeek);
      } else {
        onRangeChange(startWeek, week);
      }
    }
  };

  const handleMonthClick = (m: MonthSegment) => {
    if (startWeek === m.startWeek && endWeek === m.endWeek) {
      onRangeChange(1, m.endWeek);
      return;
    }
    onRangeChange(m.startWeek, m.endWeek);
  };

  const toggleOutcome = (subject: string, code: string) => {
    const current = excludedOutcomes[subject] ?? [];
    onExcludedChange(
      subject,
      current.includes(code)
        ? current.filter((c) => c !== code)
        : [...current, code]
    );
  };

  return (
    <div className="space-y-5">
      {/* 1. MÜFREDAT ZAMAN ÇİZELGESİ BARI */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">
              Müfredat Sınırı Zaman Çizelgesi
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Seçili aralık:{' '}
              <strong className="text-indigo-700">
                {startMonth.label} ({startWeek}. Hafta) – {endMonth.label} (
                {endWeek}. Hafta)
              </strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={startWeek}
              onChange={(e) => {
                const nextStart = Number(e.target.value);
                onRangeChange(nextStart, Math.max(nextStart, endWeek));
              }}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-800"
              title="Başlangıç haftası"
            >
              {Array.from({ length: TOTAL_WEEKS }, (_, i) => i + 1).map((w) => (
                <option key={w} value={w}>
                  Başlangıç: {w}. Hafta
                </option>
              ))}
            </select>

            <span className="text-xs font-bold text-slate-400">–</span>

            <select
              value={endWeek}
              onChange={(e) => {
                const nextEnd = Number(e.target.value);
                onRangeChange(Math.min(startWeek, nextEnd), nextEnd);
              }}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-800"
              title="Bitiş haftası"
            >
              {Array.from({ length: TOTAL_WEEKS }, (_, i) => i + 1).map((w) => (
                <option key={w} value={w}>
                  Bitiş: {w}. Hafta
                </option>
              ))}
            </select>

            {startWeek > 1 && (
              <button
                type="button"
                onClick={() => onRangeChange(1, endWeek)}
                className="px-2 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 text-[10px] font-bold cursor-pointer"
              >
                1. Haftadan Başla
              </button>
            )}
          </div>
        </div>

        {/* ÜSTTE AY ADLARI + ORTADA SÜRÜKLENEBİLİR BAR + ALTTA HAFTA NUMARALARI */}
        <div className="space-y-1.5 select-none">
          <div className="flex w-full text-[10px] sm:text-[11px] font-bold text-slate-600">
            {ACADEMIC_MONTHS.map((m) => {
              const isInRange =
                m.endWeek >= startWeek && m.startWeek <= endWeek;
              return (
                <button
                  key={m.label}
                  type="button"
                  style={{ flexGrow: m.weight, flexBasis: 0 }}
                  onClick={() => handleMonthClick(m)}
                  className={`text-center py-0.5 truncate cursor-pointer transition-colors ${
                    isInRange
                      ? 'text-indigo-700 font-extrabold'
                      : 'text-slate-400 hover:text-slate-600'
                  }`}
                  title={`Sadece ${m.label} (${m.startWeek}-${m.endWeek}. hafta) seçmek için tıkla`}
                >
                  <span className="hidden sm:inline">{m.label}</span>
                  <span className="sm:hidden">{m.shortLabel}</span>
                </button>
              );
            })}
          </div>

          {/* İnteraktif Sürüklenebilir Aralık Barı */}
          <div
            ref={barRef}
            className="relative h-9 rounded-xl bg-slate-200/90 border border-slate-300 touch-none"
          >
            {/* Animasyonlu Dolum (Başlangıç -> Bitiş) */}
            <div
              className={`absolute inset-y-0 rounded-lg bg-gradient-to-r from-indigo-500 via-indigo-600 to-emerald-500 ${
                draggingHandle ? '' : 'transition-all duration-200 ease-out'
              }`}
              style={{ left: `${leftPercent}%`, width: `${widthPercent}%` }}
            />

            {/* Ay ayırıcı çizgiler */}
            <div className="absolute inset-0 flex pointer-events-none">
              {ACADEMIC_MONTHS.map((m, idx) => (
                <div
                  key={m.label}
                  style={{ flexGrow: m.weight, flexBasis: 0 }}
                  className={
                    idx < ACADEMIC_MONTHS.length - 1
                      ? 'border-r border-white/70'
                      : ''
                  }
                />
              ))}
            </div>

            {/* 36 Hafta tıklanabilir dilimleri */}
            <div
              className="relative z-10 grid h-full"
              style={{ gridTemplateColumns: 'repeat(36, minmax(0, 1fr))' }}
            >
              {Array.from({ length: TOTAL_WEEKS }, (_, i) => i + 1).map(
                (week) => (
                  <button
                    key={week}
                    type="button"
                    onClick={() => handleWeekClick(week)}
                    title={`${week}. Eğitim Haftası`}
                    className="h-full cursor-pointer hover:bg-white/25 focus:outline-none"
                  />
                )
              )}
            </div>

            {/* SOL SÜRÜKLEME TUTAMACI (BAŞLANGIÇ) */}
            <button
              type="button"
              aria-label="Başlangıç haftasını sürükle"
              title="Başlangıç haftasını sürükleyerek ayarla"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDraggingHandle('start');
              }}
              style={{ left: `${leftPercent}%` }}
              className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-20 w-5 h-7 rounded-md bg-white border-2 border-indigo-600 shadow-md flex items-center justify-center cursor-ew-resize touch-none transition-transform ${
                draggingHandle === 'start'
                  ? 'scale-110 ring-2 ring-indigo-300'
                  : 'hover:scale-105'
              }`}
            >
              <span className="flex gap-0.5 pointer-events-none">
                <span className="w-0.5 h-3 bg-indigo-600 rounded-full" />
                <span className="w-0.5 h-3 bg-indigo-600 rounded-full" />
              </span>
            </button>

            {/* SAĞ SÜRÜKLEME TUTAMACI (BİTİŞ) */}
            <button
              type="button"
              aria-label="Bitiş haftasını sürükle"
              title="Bitiş haftasını sürükleyerek ayarla"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDraggingHandle('end');
              }}
              style={{ left: `${leftPercent + widthPercent}%` }}
              className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-20 w-5 h-7 rounded-md bg-white border-2 border-emerald-600 shadow-md flex items-center justify-center cursor-ew-resize touch-none transition-transform ${
                draggingHandle === 'end'
                  ? 'scale-110 ring-2 ring-emerald-300'
                  : 'hover:scale-105'
              }`}
            >
              <span className="flex gap-0.5 pointer-events-none">
                <span className="w-0.5 h-3 bg-emerald-600 rounded-full" />
                <span className="w-0.5 h-3 bg-emerald-600 rounded-full" />
              </span>
            </button>
          </div>

          {/* Altta hafta sayıları */}
          <div className="flex w-full text-[9px] sm:text-[10px] font-mono font-bold text-slate-400">
            {ACADEMIC_MONTHS.map((m) => (
              <div
                key={m.label}
                style={{ flexGrow: m.weight, flexBasis: 0 }}
                className="text-center"
              >
                {m.startWeek === m.endWeek
                  ? `${m.endWeek}`
                  : `${m.startWeek}-${m.endWeek}`}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 2. DERSLERİN KAZANIMLARI (kapalı gelir, isteyen açar) */}
      <div className="space-y-2">
        {subjects.map((subject) => {
          const excluded = excludedOutcomes[subject] ?? [];
          const visibleOutcomes = (outcomesBySubject.get(subject) ?? []).filter(
            (o) => o.minWeek >= startWeek && o.minWeek <= endWeek
          );
          const activeCount = visibleOutcomes.filter(
            (o) => !excluded.includes(o.outcome_code)
          ).length;

          return (
            <details
              key={subject}
              className="group bg-white rounded-xl border border-slate-200 overflow-hidden"
            >
              <summary className="px-4 py-3 flex items-center justify-between gap-3 cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden">
                <span className="text-sm font-bold text-slate-900">
                  {subject}
                </span>
                <span className="text-xs font-semibold text-slate-500 shrink-0">
                  {activeCount === visibleOutcomes.length
                    ? `${activeCount} kazanım`
                    : `${activeCount} / ${visibleOutcomes.length} kazanım`}
                  <span className="ml-2 inline-block text-slate-400 transition-transform group-open:rotate-180">
                    ▾
                  </span>
                </span>
              </summary>
              <div className="max-h-72 overflow-y-auto border-t border-slate-100 divide-y divide-slate-100">
                {visibleOutcomes.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-4">
                    Bu aralıkta kazanım yok.
                  </p>
                ) : (
                  visibleOutcomes.map((o) => (
                    <label
                      key={o.outcome_code}
                      className="flex items-start gap-3 px-4 py-2.5 cursor-pointer hover:bg-slate-50"
                    >
                      <input
                        type="checkbox"
                        checked={!excluded.includes(o.outcome_code)}
                        onChange={() => toggleOutcome(subject, o.outcome_code)}
                        className="mt-0.5 accent-indigo-600 shrink-0"
                      />
                      <span className="min-w-0 text-xs text-slate-700 leading-relaxed">
                        <span className="font-mono font-bold text-indigo-700 mr-1.5">
                          {o.outcome_code}
                        </span>
                        {o.outcome_title}
                      </span>
                    </label>
                  ))
                )}
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
};
