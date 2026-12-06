import React, { useLayoutEffect, useRef, useState } from 'react';

interface OptionsLayoutProps<K extends string> {
  options: readonly K[];
  /** Tek bir şıkkın tam öğesini (düğme / kutu) çizer. */
  renderOption: (opt: K) => React.ReactNode;
  /** Şıklar arası boşluk (px); sütun hesabında da kullanılır. */
  gap?: number;
  className?: string;
}

/** Sığma payı: sütun, en geniş şıktan bu kadar geniş olmalı. */
const SLACK_PX = 4;

/**
 * Şıkları sığdığı ölçüde yan yana dizer (LGS kitapçığındaki gibi):
 * hepsi tek satıra sığıyorsa tek satır (A B C D), sığmıyorsa 2×2,
 * o da sığmıyorsa alt alta. Karar, her şıkkın satır kırmadan kapladığı
 * genişliğin görünmez bir kopyada ölçülmesiyle verilir; kap genişliği
 * değişince (ekran döndürme, pencere boyutu) yeniden hesaplanır.
 */
export function OptionsLayout<K extends string>({
  options,
  renderOption,
  gap = 10,
  className = '',
}: OptionsLayoutProps<K>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(1);

  const n = options.length;

  useLayoutEffect(() => {
    const container = containerRef.current;
    const measure = measureRef.current;
    if (!container || !measure) return;

    const candidates = n >= 4 ? [n, 2, 1] : [n, 1];

    const compute = () => {
      const available = container.clientWidth;
      if (available <= 0) return;
      const items = Array.from(measure.children) as HTMLElement[];
      const need = Math.max(
        0,
        ...items.map((el) => el.getBoundingClientRect().width)
      );
      const fit =
        candidates.find(
          (c) => (available - (c - 1) * gap) / c >= need + SLACK_PX
        ) ?? 1;
      setCols(fit);
    };

    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(container);
    for (const el of Array.from(measure.children)) ro.observe(el);
    return () => ro.disconnect();
  });

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {/* Ölçüm kopyası: görünmez, tıklanamaz, odaklanamaz. */}
      <div
        aria-hidden="true"
        inert
        className="absolute inset-x-0 top-0 h-0 overflow-hidden invisible pointer-events-none"
      >
        <div ref={measureRef} className="w-max">
          {options.map((opt) => (
            <div key={opt} className="w-max whitespace-nowrap">
              {renderOption(opt)}
            </div>
          ))}
        </div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
          gap,
        }}
      >
        {options.map((opt) => (
          <React.Fragment key={opt}>{renderOption(opt)}</React.Fragment>
        ))}
      </div>
    </div>
  );
}
