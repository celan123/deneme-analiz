import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ALL_REVIEW_FILTER,
  fetchAvailablePoolSubjects,
  fetchMyReviewedQuestions,
  fetchUnreviewedQuestions,
  submitQuestionReview,
  updateReviewerSubject,
  type ReviewablePoolQuestion,
  type ReviewDecision,
  type ReviewedEntry,
  type ReviewFilter,
  type ReviewQueueUnit,
} from '../services/questionReviewService';
import type { UserProfile } from '../types/auth';
import type { ValidOption } from '../types/exam';
import { FormattedQuestionText } from './FormattedQuestionText';
import { Logo } from './Logo';
import { SvgPreview } from './SvgPreview';
import { OptionContent } from './OptionContent';
import { OptionsLayout } from './OptionsLayout';
import { Gul, GulKarsilama } from './GulKarsilama';
import { KokluMetin } from './KokluMetin';

/** Gül karşılamasının ilk girişte en az kalacağı süre */
const GUL_MIN_MS = 2200;

interface QuestionReviewPanelProps {
  userId: string;
  /** Bekleme ekranında gül göster (kişisel karşılama) */
  karsilamaGulu?: boolean;
  profile: (UserProfile & { subject?: string | null }) | null;
  onProfileUpdated?: () => Promise<void>;
  onExit?: () => void;
  onSignOut: () => Promise<void>;
}

const DEFAULT_SUBJECTS = [
  'Matematik',
  'Fen Bilimleri',
  'Sosyal Bilgiler',
  'Türkçe',
  'İngilizce',
  // Ders adları havuzdaki (question_pool.subject) adlarla birebir aynı olmalı; aksi hâlde listede iki kez görünür
  'Din Kültürü ve Ahlak Bilgisi',
  'T.C. İnkılap Tarihi ve Atatürkçülük',
];

/*
 * Süzgeç açılır listede metin anahtarıyla tutulur:
 *   'ALL'               → tüm sınıflar, tüm temalar
 *   'g:<sınıf>'         → bir sınıfın tüm temaları
 *   'u:<sınıf>:<ünite>' → bir sınıfın tek teması
 * Sınıfı girilmemiş sorular için <sınıf> = 0.
 * (Aynı tema adı birden çok sınıfta geçtiği için ünite tek başına yetmez.)
 */
const ALL_KEY = 'ALL';
const gradeOf = (g: number | null | undefined): number => g ?? 0;
const gradeKey = (g: number) => `g:${g}`;
const unitKey = (u: ReviewQueueUnit) => `u:${gradeOf(u.grade)}:${u.unit}`;
const gradeLabel = (g: number) => (g === 0 ? 'Sınıfı girilmemiş' : `${g}. Sınıf`);
const unitLabel = (unit: string) => unit || '(Ünitesi girilmemiş)';

function parseFilterKey(key: string): ReviewFilter {
  if (key.startsWith('g:')) return { grade: Number(key.slice(2)), unit: null };
  if (key.startsWith('u:')) {
    const rest = key.slice(2);
    const i = rest.indexOf(':');
    return { grade: Number(rest.slice(0, i)), unit: rest.slice(i + 1) };
  }
  return ALL_REVIEW_FILTER;
}

export const QuestionReviewPanel: React.FC<QuestionReviewPanelProps> = ({
  userId,
  karsilamaGulu = false,
  profile,
  onProfileUpdated,
  onExit,
  onSignOut,
}) => {
  const [selectedSubject, setSelectedSubject] = useState<string>(
    profile?.subject ?? ''
  );
  const [poolSubjects, setPoolSubjects] = useState<string[]>([]);
  // Sorular veritabanından 100'lük partiler hâlinde gelir (ders binlerce soru olsa da)
  const [questions, setQuestions] = useState<ReviewablePoolQuestion[]>([]);
  const [reviewedTotal, setReviewedTotal] = useState<number>(0);
  const [remainingTotal, setRemainingTotal] = useState<number>(0);
  const [units, setUnits] = useState<ReviewQueueUnit[]>([]);
  const [filterKey, setFilterKey] = useState<string>(ALL_KEY);
  // Karar verilmiş sorular (eskiden yeniye); bunlara geri dönülüp karar değiştirilebilir
  const [history, setHistory] = useState<ReviewedEntry[]>([]);
  // Gezinme sırası: [...history, ...questions]; pos bu dizideki konumdur
  const [pos, setPos] = useState<number>(0);

  const [note, setNote] = useState<string>('');
  const [showSolution, setShowSolution] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Yükleme çok kısa sürse de gül bir an görünüp kaybolmasın
  const [gulBekliyor, setGulBekliyor] = useState<boolean>(karsilamaGulu);

  useEffect(() => {
    if (!karsilamaGulu) return;
    const t = window.setTimeout(() => setGulBekliyor(false), GUL_MIN_MS);
    return () => window.clearTimeout(t);
  }, [karsilamaGulu]);

  // Aktif inceleme süresi sayacı (ekran kapanınca / sekme değişince durur)
  const accumulatedMsRef = useRef<number>(0);
  const activeStartRef = useRef<number | null>(null);

  useEffect(() => {
    fetchAvailablePoolSubjects()
      .then((subs) => {
        const merged = Array.from(new Set([...subs, ...DEFAULT_SUBJECTS])).sort(
          (a, b) => a.localeCompare(b, 'tr')
        );
        setPoolSubjects(merged);
      })
      .catch(() => setPoolSubjects(DEFAULT_SUBJECTS));
  }, []);

  const loadQueue = useCallback(async (subject: string, key: string) => {
    if (!subject) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const filter = parseFilterKey(key);
    try {
      const [res, past] = await Promise.all([
        fetchUnreviewedQuestions(subject, filter),
        // Geçmiş gelmese de inceleme sürsün
        fetchMyReviewedQuestions(subject, filter).catch((err) => {
          console.warn('İncelenen sorular alınamadı:', err);
          return [] as ReviewedEntry[];
        }),
      ]);
      setQuestions(res.questions);
      setReviewedTotal(res.reviewedCount);
      setRemainingTotal(res.remainingTotal);
      setUnits(res.units);
      setHistory(past);
      // Kaldığı yerden: ilk karar verilmemiş soru
      setPos(past.length);
      setNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sorular yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedSubject) {
      void loadQueue(selectedSubject, filterKey);
    } else {
      setLoading(false);
    }
  }, [selectedSubject, filterKey, loadQueue]);

  // Temalar sınıf sınıf: [[5, [...]], [6, [...]], ...]; sınıfı girilmemişler en sonda
  const unitsByGrade = useMemo(() => {
    const map = new Map<number, ReviewQueueUnit[]>();
    for (const u of units) {
      const g = gradeOf(u.grade);
      map.set(g, [...(map.get(g) ?? []), u]);
    }
    return [...map.entries()]
      .sort(([a], [b]) => (a === 0 ? 1 : b === 0 ? -1 : a - b))
      .map(
        ([g, list]) =>
          [
            g,
            list.sort((a, b) =>
              a.unit.localeCompare(b.unit, 'tr', { numeric: true })
            ),
          ] as const
      );
  }, [units]);

  const activeFilter = parseFilterKey(filterKey);
  const matchesFilter = (u: ReviewQueueUnit) =>
    activeFilter.grade === null ||
    (gradeOf(u.grade) === activeFilter.grade &&
      (activeFilter.unit === null || u.unit === activeFilter.unit));

  // Seçili süzgeçte (tümü / bir sınıf / tek tema) kalan soru sayısı
  const remainingInFilter =
    activeFilter.grade === null
      ? remainingTotal
      : units.filter(matchesFilter).reduce((t, u) => t + u.kalan, 0);

  // Seçili süzgeç listede yoksa (o sınıf/tema bitti) seçim yine görünsün
  const filterOptionMissing =
    filterKey !== ALL_KEY &&
    !units.some((u) =>
      activeFilter.unit === null
        ? gradeOf(u.grade) === activeFilter.grade
        : unitKey(u) === filterKey
    );

  // Gezinme: önce karar verilmiş sorular, sonra sıradakiler
  const inHistory = pos < history.length;
  const historyEntry = inHistory ? history[pos] : null;
  const queueIdx = pos - history.length;
  const currentQuestion: ReviewablePoolQuestion | null = historyEntry
    ? historyEntry.question
    : (questions[queueIdx] ?? null);
  const sequenceLength = history.length + questions.length;

  // Soruya geç; not kutusunu o sorunun (varsa önceki) notuyla doldur
  const goTo = (next: number, list: ReviewedEntry[] = history) => {
    const target = Math.max(0, next);
    setPos(target);
    setNote(list[target]?.note ?? '');
    setShowSolution(false);
  };

  // Her yeni soruda süreyi sıfırla
  useEffect(() => {
    accumulatedMsRef.current = 0;
    activeStartRef.current =
      currentQuestion && !document.hidden ? Date.now() : null;
  }, [currentQuestion?.id]);

  // Sekme arka plana atıldığında / ekran kilitlendiğinde süreyi duraklat
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (activeStartRef.current !== null) {
          accumulatedMsRef.current += Date.now() - activeStartRef.current;
          activeStartRef.current = null;
        }
      } else if (currentQuestion) {
        activeStartRef.current = Date.now();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [currentQuestion]);

  const getElapsedSeconds = (): number => {
    const runningMs =
      activeStartRef.current !== null ? Date.now() - activeStartRef.current : 0;
    const totalMs = accumulatedMsRef.current + runningMs;
    return Math.max(1, Math.round(totalMs / 1000));
  };

  const handleSelectSubject = async (subject: string) => {
    setFilterKey(ALL_KEY);
    setSelectedSubject(subject);
    try {
      await updateReviewerSubject(userId, subject);
      await onProfileUpdated?.();
    } catch {
      // Profil güncellenemese bile incelemeye devam edebilsin
    }
  };

  const handleVote = async (decision: ReviewDecision) => {
    if (!currentQuestion || submitting) return;
    setSubmitting(true);
    setError(null);

    // Karar değiştirilirken önceki inceleme süresi korunur, üstüne eklenir
    const durationSeconds =
      getElapsedSeconds() + (historyEntry?.durationSeconds ?? 0);
    const decisionText = decision === 'APPROVE' ? '✓ Olur' : '✕ Olmaz';

    try {
      await submitQuestionReview({
        questionId: currentQuestion.id,
        reviewerId: userId,
        decision,
        note,
        durationSeconds,
      });

      const entry: ReviewedEntry = {
        question: currentQuestion,
        decision,
        note: note.trim(),
        durationSeconds,
      };

      setShowSolution(false);

      if (historyEntry) {
        // Daha önce karar verilmiş soru: kaydı güncelle, sıradakine geç
        const at = pos;
        const updated = history.map((e, i) => (i === at ? entry : e));
        setHistory(updated);
        goTo(at + 1, updated);
        setToast(`Karar güncellendi: ${decisionText}`);
      } else {
        const votedId = currentQuestion.id;
        const votedGrade = gradeOf(currentQuestion.grade);
        const votedUnit = currentQuestion.unit?.trim() || '';
        const batchEmptied = questions.length <= 1;
        const remainingAfter = remainingInFilter - 1;

        setQuestions((prev) => prev.filter((q) => q.id !== votedId));
        setHistory((prev) => [...prev, entry]);
        setReviewedTotal((c) => c + 1);
        setRemainingTotal((c) => Math.max(0, c - 1));
        setUnits((prev) =>
          prev
            .map((u) =>
              gradeOf(u.grade) === votedGrade && u.unit === votedUnit
                ? { ...u, kalan: u.kalan - 1 }
                : u
            )
            .filter((u) => u.kalan > 0)
        );
        // Oylanan soru geçmişin sonuna geçer; aynı sıradaki (yoksa ilk) yeni soruya geç
        const historyLenAfter = history.length + 1;
        const queueLenAfter = questions.length - 1;
        setPos(historyLenAfter + (queueIdx < queueLenAfter ? queueIdx : 0));
        setNote('');

        // Parti bitti ama bu süzgeçte soru kaldıysa sıradaki partiyi getir
        if (batchEmptied && remainingAfter > 0) {
          void loadQueue(selectedSubject, filterKey);
        }

        setToast(`${decisionText} olarak kaydedildi`);
      }
      window.setTimeout(() => setToast(null), 1800);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Değerlendirme kaydedilemedi.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  // BRANŞ SEÇİM EKRANI (İLK GİRİŞ)
  if (!selectedSubject) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-3xl shadow-lg border border-slate-200 p-6 space-y-5">
          <div className="space-y-1 text-center">
            <Logo className="w-24 h-24 mx-auto" />
            {karsilamaGulu && <Gul className="w-24 h-28 mx-auto" />}
            <span className="inline-block px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-extrabold uppercase tracking-wider">
              Soru Kalite Kontrol Paneli
            </span>
            <h1 className="text-xl font-extrabold text-slate-900">
              Hoş geldin, {profile?.full_name || 'Hocam'}
            </h1>
            <p className="text-xs text-slate-500">
              Sadece kendi dersindeki soruları görmek için branşını seç:
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2">
            {poolSubjects.map((sub) => (
              <button
                key={sub}
                type="button"
                onClick={() => handleSelectSubject(sub)}
                className="w-full py-3.5 px-4 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-indigo-600 hover:text-white hover:border-indigo-600 text-sm font-extrabold text-slate-800 transition-all cursor-pointer text-left flex items-center justify-between"
              >
                <span>{sub}</span>
                <span>→</span>
              </button>
            ))}
          </div>

          <div className="pt-2 flex justify-between items-center text-xs">
            {onExit && (
              <button
                type="button"
                onClick={onExit}
                className="font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                ← Ana Panele Dön
              </button>
            )}
            <button
              type="button"
              onClick={onSignOut}
              className="font-bold text-rose-600 hover:text-rose-800 cursor-pointer ml-auto"
            >
              Çıkış Yap
            </button>
          </div>
        </div>
      </div>
    );
  }

  const availableOptions: ValidOption[] =
    currentQuestion &&
    (currentQuestion.correct_option === 'E' ||
      Boolean(currentQuestion.options?.E))
      ? ['A', 'B', 'C', 'D', 'E']
      : ['A', 'B', 'C', 'D'];

  return (
    <div className="min-h-screen bg-slate-100 pb-10">
      {/* MOBİL ÖNCELİKLİ SABİT ÜST BAR */}
      <header className="sticky top-0 z-30 bg-slate-900 text-white px-4 py-3 shadow-md">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-2">
          <Logo className="w-10 h-10" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black text-emerald-300 truncate">
                {selectedSubject}
              </span>
              <button
                type="button"
                onClick={() => setSelectedSubject('')}
                className="text-[10px] px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold cursor-pointer"
              >
                Değiştir
              </button>
            </div>
            <p className="text-[11px] text-slate-400 font-semibold">
              Toplam incelemen:{' '}
              <strong className="text-white">{reviewedTotal}</strong> soru
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onExit && (
              <button
                type="button"
                onClick={onExit}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-bold text-slate-200 cursor-pointer"
              >
                Ana Panel
              </button>
            )}
            <button
              type="button"
              onClick={onSignOut}
              className="px-2.5 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600/40 text-rose-200 text-[11px] font-bold cursor-pointer"
            >
              Çıkış
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-xl mx-auto px-3.5 pt-4 space-y-3.5">
        {/* TEMA / ÜNİTE FİLTRESİ VE İLERLEME */}
        <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2 shadow-xs">
          <select
            value={filterKey}
            onChange={(e) => {
              setFilterKey(e.target.value);
              setShowSolution(false);
            }}
            className="flex-1 min-w-[180px] rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800"
          >
            <option value={ALL_KEY}>
              Tüm Sınıflar / Temalar ({remainingTotal} soru)
            </option>
            {unitsByGrade.map(([g, list]) => (
              <optgroup key={g} label={gradeLabel(g)}>
                <option value={gradeKey(g)}>
                  {gradeLabel(g)} · tüm temalar (
                  {list.reduce((t, u) => t + u.kalan, 0)})
                </option>
                {list.map((u) => (
                  <option key={unitKey(u)} value={unitKey(u)}>
                    {unitLabel(u.unit)} ({u.kalan})
                  </option>
                ))}
              </optgroup>
            ))}
            {/* Seçili sınıf / tema bitince listeden düşse de seçim görünür kalsın */}
            {filterOptionMissing && (
              <option value={filterKey}>
                {gradeLabel(activeFilter.grade ?? 0)}
                {activeFilter.unit === null
                  ? ' · tüm temalar'
                  : ` · ${unitLabel(activeFilter.unit)}`}{' '}
                (0)
              </option>
            )}
          </select>

          {currentQuestion &&
            (historyEntry ? (
              <span className="px-3 py-1.5 rounded-xl bg-amber-50 text-amber-800 text-xs font-black shrink-0">
                ↺ İncelenen {pos + 1} / {history.length}
              </span>
            ) : (
              <span className="px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 text-xs font-black shrink-0">
                {queueIdx + 1} / {remainingInFilter}
              </span>
            ))}
        </div>

        {/* BİLDİRİM / HATA */}
        {toast && (
          <div className="px-4 py-2.5 rounded-xl bg-slate-900 text-emerald-300 text-xs font-extrabold text-center shadow-md">
            {toast}
          </div>
        )}
        {error && (
          <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">
            {error}
          </div>
        )}

        {/* İÇERİK */}
        {karsilamaGulu && (loading || gulBekliyor) ? (
          <GulKarsilama ad={profile?.full_name} />
        ) : loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs font-bold text-slate-500">
            Sorular yükleniyor...
          </div>
        ) : !currentQuestion ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-3 shadow-xs">
            <div className="text-3xl">🎉</div>
            <h2 className="text-base font-extrabold text-slate-900">
              İncelenecek soru kalmadı!
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              <strong>{selectedSubject}</strong> dersinde şu an bekleyen tüm
              soruları değerlendirdin. Yeni sorular yüklendiğinde burada
              görünecek.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={() => goTo(history.length - 1)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  ← İncelediğim sorulara dön
                </button>
              )}
              <button
                type="button"
                onClick={() => loadQueue(selectedSubject, filterKey)}
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer"
              >
                Yenile
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
            {/* SORU NİTELİKLERİ KARTI */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2 shadow-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                {currentQuestion.grade && (
                  <span className="px-2.5 py-0.5 rounded-md bg-slate-900 text-white text-[11px] font-extrabold">
                    {currentQuestion.grade}. Sınıf
                  </span>
                )}
                <span className="px-2.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-100 font-mono text-[11px] font-extrabold">
                  {currentQuestion.outcome_code}
                </span>
                {currentQuestion.difficulty && (
                  <span className="px-2.5 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold">
                    {currentQuestion.difficulty}
                  </span>
                )}
                {currentQuestion.curriculum_week && (
                  <span className="px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-bold">
                    {currentQuestion.curriculum_week}. Hafta
                  </span>
                )}
              </div>

              {currentQuestion.unit && (
                <p className="text-[11px] font-bold text-slate-500">
                  Tema: {currentQuestion.unit}
                </p>
              )}
              <p className="text-xs font-semibold text-slate-700 leading-snug">
                <KokluMetin text={currentQuestion.outcome_title} />
              </p>
            </div>

            {/* ÖĞRENCİ GÖRÜNÜMÜ (SORU + SVG + ŞIKLAR) */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-xs">
              <SvgPreview svgCode={currentQuestion.svg_code} />

              <FormattedQuestionText
                key={currentQuestion.id}
                text={
                  currentQuestion.question_text ?? currentQuestion.outcome_title
                }
                className="text-sm sm:text-base font-semibold text-slate-900 leading-relaxed"
              />

              <OptionsLayout
                className="pt-1"
                gap={8}
                options={availableOptions}
                renderOption={(opt) => {
                  const isCorrect =
                    showSolution && currentQuestion.correct_option === opt;
                  return (
                    <div
                      className={`p-3 rounded-xl border flex items-center gap-3 ${
                        isCorrect
                          ? 'border-emerald-500 bg-emerald-50/70'
                          : 'border-slate-200 bg-slate-50/50'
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
                      <span className="text-xs sm:text-sm font-semibold text-slate-800">
                        <OptionContent value={currentQuestion.options?.[opt]} fallback={`${opt} Seçeneği`} />
                      </span>
                    </div>
                  );
                }}
              />

              {/* AÇILIR DOĞRU CEVAP VE ÇÖZÜM */}
              <div className="pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowSolution((v) => !v)}
                  className="text-xs font-extrabold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                >
                  {showSolution
                    ? '▲ Doğru Cevabı ve Çözümü Gizle'
                    : '▼ Doğru Cevabı ve Çözümü Kontrol Et'}
                </button>

                {showSolution && (
                  <div className="mt-2.5 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs text-slate-800 space-y-1">
                    <p className="font-extrabold text-emerald-900">
                      Doğru Cevap: {currentQuestion.correct_option}
                    </p>
                    {currentQuestion.solution && (
                      <p className="leading-relaxed">
                        <KokluMetin text={currentQuestion.solution} />
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* KARAR BUTONLARI + ALTINDA İLETİ KUTUSU */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-xs">
              {historyEntry && (
                <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-900 leading-snug">
                  Bu soruya daha önce{' '}
                  <span
                    className={
                      historyEntry.decision === 'APPROVE'
                        ? 'text-emerald-700'
                        : 'text-rose-700'
                    }
                  >
                    {historyEntry.decision === 'APPROVE' ? '✓ Olur' : '✕ Olmaz'}
                  </span>{' '}
                  dedin. Kararını ya da notunu değiştirmek için aşağıdan yeniden
                  seçebilirsin.
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleVote('APPROVE')}
                  className={`py-3.5 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-50 text-white text-sm font-black shadow-md shadow-emerald-600/20 cursor-pointer transition-all ${
                    historyEntry?.decision === 'APPROVE'
                      ? 'ring-4 ring-emerald-300 ring-offset-1'
                      : ''
                  }`}
                >
                  ✓ Olur
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleVote('REJECT')}
                  className={`py-3.5 px-4 rounded-2xl bg-rose-600 hover:bg-rose-700 active:scale-[0.98] disabled:opacity-50 text-white text-sm font-black shadow-md shadow-rose-600/20 cursor-pointer transition-all ${
                    historyEntry?.decision === 'REJECT'
                      ? 'ring-4 ring-rose-300 ring-offset-1'
                      : ''
                  }`}
                >
                  ✕ Olmaz
                </button>
              </div>

              <div className="space-y-1">
                <textarea
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Soruyla ilgili belirtmek istediğin bir şey varsa buraya yaz (opsiyonel)..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-800 focus:bg-white focus:border-indigo-500 focus:outline-none"
                />
                <p className="text-[10px] text-slate-400">
                  Not eklemek istersen önce buraya yazıp yukarıdan Olur / Olmaz
                  seçebilirsin.
                </p>
              </div>

              {sequenceLength > 1 && (
                <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                  <button
                    type="button"
                    disabled={pos === 0}
                    onClick={() => goTo(pos - 1)}
                    className="font-bold text-slate-500 disabled:opacity-30 cursor-pointer"
                  >
                    ← Önceki
                  </button>
                  {inHistory && questions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => goTo(history.length)}
                      className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold cursor-pointer"
                    >
                      Kaldığım yere dön ⏭
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={pos >= sequenceLength - 1}
                    onClick={() => goTo(pos + 1)}
                    className="font-bold text-slate-500 disabled:opacity-30 cursor-pointer"
                  >
                    {inHistory ? 'Sonraki →' : 'Atla / Sonraki →'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};