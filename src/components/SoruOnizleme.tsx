import React from 'react';
import type { PoolQuestion, ValidOption } from '../types/exam';
import { SoruGovdesi } from './SoruGovdesi';
import { KokluMetin } from './KokluMetin';
import { OptionContent } from './OptionContent';
import { OptionsLayout } from './OptionsLayout';

interface SoruOnizlemeProps {
  question: PoolQuestion;
  showSolution: boolean;
  onToggleSolution: () => void;
}

/** Öğretmenin soru incelerken gördüğü soru: görsel, metin, şıklar, çözüm. */
export const SoruOnizleme: React.FC<SoruOnizlemeProps> = ({
  question,
  showSolution,
  onToggleSolution,
}) => {
  const options: ValidOption[] =
    question.correct_option === 'E' || question.options?.E
      ? ['A', 'B', 'C', 'D', 'E']
      : ['A', 'B', 'C', 'D'];

  return (
    <>
      <SoruGovdesi
        metin={question.question_text ?? question.outcome_title}
        svgKodu={question.svg_code}
        className="text-sm sm:text-base text-slate-900 leading-relaxed"
      />
      <OptionsLayout
        gap={8}
        options={options}
        renderOption={(opt) => {
          const isCorrect = showSolution && question.correct_option === opt;
          return (
            <div
              className={`p-3 rounded-xl border flex items-center gap-3 ${
                isCorrect
                  ? 'border-emerald-500 bg-emerald-50'
                  : 'border-slate-200 bg-slate-50/60'
              }`}
            >
              <span
                className={`w-7 h-7 rounded-lg flex items-center justify-center font-black text-xs shrink-0 ${
                  isCorrect
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white border border-slate-200 text-slate-700'
                }`}
              >
                {opt}
              </span>
              <span className="text-sm font-semibold text-slate-800">
                <OptionContent
                  value={question.options?.[opt]}
                  fallback={`${opt} Seçeneği`}
                />
              </span>
            </div>
          );
        }}
      />

      <div className="pt-3 border-t border-slate-100">
        <button
          type="button"
          onClick={onToggleSolution}
          aria-expanded={showSolution}
          className="text-xs font-bold text-indigo-700 hover:underline cursor-pointer"
        >
          {showSolution
            ? 'Doğru cevabı ve çözümü gizle'
            : 'Doğru cevabı ve çözümü göster'}
        </button>
        {showSolution && (
          <div className="mt-2.5 p-3 rounded-xl bg-emerald-50 text-xs text-slate-800 space-y-1 leading-relaxed">
            <p className="font-bold text-emerald-900">
              Doğru cevap: {question.correct_option}
            </p>
            {question.solution && (
              <p>
                <KokluMetin text={question.solution} />
              </p>
            )}
          </div>
        )}
      </div>
    </>
  );
};
