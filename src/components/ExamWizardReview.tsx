import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ReplacementMode } from '../services/examWizardService';
import type { PoolQuestion, ValidOption } from '../types/exam';
import type { WizardItem } from '../utils/examWizard';
import { FormattedQuestionText } from './FormattedQuestionText';
import { KokluMetin } from './KokluMetin';
import { OptionContent } from './OptionContent';
import { OptionsLayout } from './OptionsLayout';
import { SvgPreview } from './SvgPreview';

export interface RejectionReport {
  /** true: soru hatalı, havuza "Olmaz" oyu olarak işlenir */
  faulty: boolean;
  note: string;
}

interface ExamWizardReviewProps {
  items: WizardItem[];
  questions: Map<string, PoolQuestion>;
  onApprove: (index: number, durationSeconds: number) => void;
  onCountReplacements: (
    index: number
  ) => Promise<Record<ReplacementMode, number>>;
  /** Soruyu değiştirir; uygun soru kalmadıysa false döner. */
  onReplace: (
    index: number,
    mode: ReplacementMode,
    report: RejectionReport,
    durationSeconds: number
  ) => Promise<boolean>;
}

function firstPending(items: WizardItem[], from = 0): number {
  const after = items.findIndex((it, i) => i >= from && !it.approved);
  return after !== -1 ? after : items.findIndex((it) => !it.approved);
}

const secondsSince = (startMs: number) =>
  Math.round((Date.now() - startMs) / 1000);

export const ExamWizardReview: React.FC<ExamWizardReviewProps> = ({
  items,
  questions,
  onApprove,
  onCountReplacements,
  onReplace,
}) => {
  const [index, setIndex] = useState<number>(() =>
    Math.max(0, firstPending(items))
  );
  const [showSolution, setShowSolution] = useState<boolean>(false);
  const [rejecting, setRejecting] = useState<boolean>(false);
  const [available, setAvailable] = useState<Record<
    ReplacementMode,
    number
  > | null>(null);
  const [faulty, setFaulty] = useState<boolean>(false);
  const [note, setNote] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const item = items[index];
  const question = item ? questions.get(item.questionId) : undefined;
  const approvedCount = items.filter((it) => it.approved).length;

  const shownAtRef = useRef<number>(0);
  const questionRef = useRef<HTMLElement>(null);
  // Geç gelen sayım, bu arada açılan başka sorunun kutusuna yazılmasın
  const countRequestRef = useRef<number>(0);
  useEffect(() => {
    shownAtRef.current = Date.now();
  }, [item?.questionId]);

  const groups = useMemo(() => {
    const map = new Map<string, number[]>();
    items.forEach((it, i) => {
      const list = map.get(it.subject) ?? [];
      list.push(i);
      map.set(it.subject, list);
    });
    return Array.from(map.entries());
  }, [items]);

  const closeReject = () => {
    countRequestRef.current += 1;
    setRejecting(false);
    setAvailable(null);
    setFaulty(false);
    setNote('');
    setError(null);
  };

  const goTo = (next: number) => {
    closeReject();
    setIndex(next);
    questionRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  const handleApprove = () => {
    onApprove(index, secondsSince(shownAtRef.current));
    const rest = items.map((it, i) =>
      i === index ? { ...it, approved: true } : it
    );
    const next = firstPending(rest, index + 1);
    if (next !== -1) goTo(next);
    else closeReject();
  };

  const handleOpenReject = async () => {
    const request = ++countRequestRef.current;
    setRejecting(true);
    setAvailable(null);
    setError(null);
    try {
      const counts = await onCountReplacements(index);
      if (request === countRequestRef.current) setAvailable(counts);
    } catch {
      if (request === countRequestRef.current) {
        setError('Yedek sorular sayılamadı. Vazgeçip yeniden dene.');
      }
    }
  };

  const handleReplace = async (mode: ReplacementMode) => {
    setBusy(true);
    setError(null);
    try {
      const ok = await onReplace(
        index,
        mode,
        { faulty, note },
        secondsSince(shownAtRef.current)
      );
      if (ok) {
        closeReject();
        questionRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      } else {
        setError('Bu seçenekte başka soru kalmadı.');
      }
    } catch {
      setError('Yeni soru getirilemedi, yeniden dene.');
    } finally {
      setBusy(false);
    }
  };

  if (!item || !question) return null;

  const positionInSubject =
    (groups.find(([s]) => s === item.subject)?.[1].indexOf(index) ?? 0) + 1;
  const options: ValidOption[] =
    question.correct_option === 'E' || question.options?.E
      ? ['A', 'B', 'C', 'D', 'E']
      : ['A', 'B', 'C', 'D'];

  const replacementChoices: {
    mode: ReplacementMode;
    title: string;
    detail: string;
  }[] = [
    {
      mode: 'SAME_OUTCOME',
      title: 'Aynı kazanımdan başka soru',
      detail: question.outcome_code,
    },
    {
      mode: 'SAME_UNIT',
      title: 'Kazanım değişsin, ünite/tema aynı kalsın',
      detail: question.unit ?? '',
    },
    {
      mode: 'OTHER_UNIT',
      title: 'Ünite/tema değişsin',
      detail: `${item.subject}, seçtiğin hafta aralığındaki diğer üniteler`,
    },
  ];

  return (
    <div className="space-y-4">
      {/* SORU PALETİ */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-3 text-xs font-bold">
          <span className="text-slate-700">
            {approvedCount} / {items.length} soru onaylandı
          </span>
          <span className="text-slate-500">
            {item.subject} • {positionInSubject}. soru
          </span>
        </div>
        <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
          <div
            className="h-full bg-emerald-500 transition-all"
            style={{ width: `${(approvedCount / items.length) * 100}%` }}
          />
        </div>
        <div className="max-h-40 overflow-y-auto space-y-2 p-0.5">
          {groups.map(([subject, indexes]) => (
            <div key={subject} className="space-y-1">
              <p className="text-[11px] font-bold text-slate-500">{subject}</p>
              <div className="flex flex-wrap gap-1.5">
                {indexes.map((i, pos) => {
                  const it = items[i];
                  return (
                    <button
                      key={i}
                      type="button"
                      disabled={busy}
                      onClick={() => goTo(i)}
                      aria-current={i === index ? 'true' : undefined}
                      aria-label={`${subject} ${pos + 1}. soru, ${
                        it.approved ? 'onaylandı' : 'onay bekliyor'
                      }`}
                      className={`w-8 h-8 rounded-lg border text-xs font-bold cursor-pointer ${
                        it.approved
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : 'bg-white border-slate-300 text-slate-700'
                      } ${i === index ? 'ring-2 ring-indigo-500 ring-offset-1' : ''}`}
                    >
                      {pos + 1}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* SORU */}
      <article
        ref={questionRef}
        className="scroll-mt-3 md:scroll-mt-20 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4"
      >
        <header className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
            <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-mono">
              {question.outcome_code}
            </span>
            {question.difficulty && (
              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                {question.difficulty}
              </span>
            )}
            {item.approved && (
              <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800">
                ✓ Onaylandı
              </span>
            )}
            {item.replaced && !item.approved && (
              <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900">
                Yeni gelen soru
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 leading-snug">
            {question.unit && (
              <span className="font-bold text-slate-700">
                {question.unit} —{' '}
              </span>
            )}
            <KokluMetin text={question.outcome_title} />
          </p>
        </header>

        <SvgPreview svgCode={question.svg_code} />
        <FormattedQuestionText
          key={question.id}
          text={question.question_text ?? question.outcome_title}
          className="text-sm sm:text-base font-semibold text-slate-900 leading-relaxed"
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
            onClick={() => setShowSolution((v) => !v)}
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
      </article>

      {/* KARAR */}
      {!rejecting ? (
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => void handleOpenReject()}
            className="py-3 rounded-xl border-2 border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-sm font-extrabold cursor-pointer"
          >
            ✕ Reddet, değiştir
          </button>
          {item.approved ? (
            <button
              type="button"
              disabled={approvedCount === items.length}
              onClick={() => goTo(firstPending(items, index + 1))}
              className="py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-sm font-extrabold cursor-pointer"
            >
              Sıradaki soru
            </button>
          ) : (
            <button
              type="button"
              onClick={handleApprove}
              className="py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold cursor-pointer"
            >
              ✓ Onayla
            </button>
          )}
        </div>
      ) : (
        <section
          aria-label="Soruyu değiştir"
          className="rounded-2xl border border-rose-200 bg-rose-50/50 p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-extrabold text-slate-900">
              Yerine nasıl bir soru gelsin?
            </h3>
            <button
              type="button"
              disabled={busy}
              onClick={closeReject}
              className="text-xs font-bold text-slate-600 hover:underline cursor-pointer"
            >
              Vazgeç
            </button>
          </div>

          <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={faulty}
              onChange={(e) => setFaulty(e.target.checked)}
              className="mt-0.5 accent-rose-600"
            />
            <span>
              <strong>Bu soru hatalı.</strong> İşaretlersen soru, inceleme
              kayıtlarına “Olmaz” olarak da işlenir. Yalnızca bu sınava
              uymuyorsa boş bırak.
            </span>
          </label>
          {faulty && (
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              aria-label="Hata notu"
              placeholder="Hata ne? (isteğe bağlı)"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
            />
          )}

          <div className="space-y-2">
            {replacementChoices.map((choice) => {
              const count = available?.[choice.mode];
              return (
                <button
                  key={choice.mode}
                  type="button"
                  disabled={busy || !count}
                  onClick={() => void handleReplace(choice.mode)}
                  className="w-full text-left px-4 py-3 rounded-xl border border-slate-300 bg-white enabled:hover:border-indigo-500 disabled:opacity-55 enabled:cursor-pointer flex items-center justify-between gap-3"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-slate-900">
                      {choice.title}
                    </span>
                    <span className="block text-xs text-slate-500">
                      {choice.detail}
                    </span>
                  </span>
                  <span className="text-xs font-bold text-slate-600 shrink-0">
                    {count === undefined
                      ? error
                        ? '—'
                        : 'Sayılıyor...'
                      : count === 0
                        ? 'Soru kalmadı'
                        : `${count} soru`}
                  </span>
                </button>
              );
            })}
          </div>
          {error && (
            <p role="alert" className="text-xs font-semibold text-rose-700">
              {error}
            </p>
          )}
        </section>
      )}
    </div>
  );
};
