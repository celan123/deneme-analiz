import React, { useEffect, useMemo, useRef, useState } from 'react';
import { serverNow } from '../lib/serverClock';
import {
  createExamFromPoolSelection,
  deleteExam,
  fetchWizardOutcomeSummary,
  type WizardOutcomeRow,
} from '../services/adminService';
import { setExamClassrooms } from '../services/classroomService';
import {
  countAvailableQuestions,
  countReplacements,
  fetchPoolQuestionsByIds,
  pickQuestionsForScope,
  pickReplacement,
  type ReplacementMode,
  type WizardScope,
} from '../services/examWizardService';
import {
  submitQuestionReview,
  type ReviewDecision,
} from '../services/questionReviewService';
import type { ClassroomWithDetails } from '../types/classroom';
import type { PoolQuestion } from '../types/exam';
import {
  fromDatetimeLocalValue,
  toDatetimeLocalValue,
} from '../utils/examSchedule';
import {
  TOTAL_WEEKS,
  WIZARD_GRADES,
  WIZARD_STEPS,
  clearWizardDraft,
  createWizardDraft,
  currentAcademicWeek,
  getMonthForWeek,
  lgsQuotas,
  loadWizardDraft,
  saveWizardDraft,
  selectionKey,
  sortSubjects,
  suggestExamTitle,
  type ExamWizardDraft,
  type WizardAccess,
  type WizardItem,
  type WizardMode,
  type WizardStep,
} from '../utils/examWizard';
import {
  gunVeSaat,
  ODEV_SURESI_DK,
  odevZamani,
  onerilenAcilis,
  onerilenTeslim,
  sinavSozleri,
  teslimSecenekleri,
} from '../utils/odev';
import { ONLY_ASSIGNED_EXAMS } from '../utils/sinavErisimi';
import { cokKurumlu, sinifAdlari } from '../utils/sinifBolumleri';
import { CurriculumTimelineSelector } from './CurriculumTimelineSelector';
import { ExamWizardReview, type RejectionReport } from './ExamWizardReview';
import { SinifSecimBolumleri } from './SinifBolumleri';

interface ExamWizardProps {
  teacherId: string;
  classrooms: ClassroomWithDetails[];
  isAdmin: boolean;
  onClose: () => void;
  onCreated: (
    examId: string,
    questionCount: number,
    odev: boolean
  ) => Promise<void>;
  /** Yalnızca admin: JSON dosyasından sınav yükleme ekranı */
  onOpenJsonImport?: () => void;
}

interface PendingReview {
  questionId: string;
  decision: ReviewDecision;
  note?: string;
  durationSeconds: number;
}

const errorText = (err: unknown, fallback: string) =>
  err instanceof Error ? err.message : fallback;

const pad = (n: number) => String(n).padStart(2, '0');

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** datetime-local değerine dakika ekler. */
function addMinutes(localValue: string, minutes: number): string {
  const iso = fromDatetimeLocalValue(localValue);
  if (!iso) return '';
  return toDatetimeLocalValue(
    new Date(new Date(iso).getTime() + minutes * 60_000).toISOString()
  );
}

function formatLocal(value: string): string {
  if (!value) return '—';
  return new Date(value).toLocaleString('tr-TR', {
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Tek seçimlik büyük seçenek kutusu. */
const ChoiceCard: React.FC<{
  selected: boolean;
  title: string;
  detail?: string;
  onSelect: () => void;
}> = ({ selected, title, detail, onSelect }) => (
  <button
    type="button"
    role="radio"
    aria-checked={selected}
    onClick={onSelect}
    className={`w-full text-left px-4 py-3.5 rounded-xl border-2 transition-colors cursor-pointer ${
      selected
        ? 'border-indigo-600 bg-indigo-50'
        : 'border-slate-200 bg-white hover:border-indigo-300'
    }`}
  >
    <span className="flex items-center justify-between gap-3">
      <span className="text-sm font-extrabold text-slate-900">{title}</span>
      <span
        aria-hidden="true"
        className={`w-5 h-5 rounded-full border-2 shrink-0 ${
          selected
            ? 'border-indigo-600 bg-indigo-600 ring-2 ring-inset ring-white'
            : 'border-slate-300'
        }`}
      />
    </span>
    {detail && (
      <span className="block mt-1 text-xs text-slate-600 leading-relaxed">
        {detail}
      </span>
    )}
  </button>
);

const chipClass = (active: boolean) =>
  `px-3.5 py-2 rounded-xl border text-xs font-bold cursor-pointer ${
    active
      ? 'bg-indigo-600 border-indigo-600 text-white'
      : 'bg-white border-slate-300 text-slate-700 hover:border-indigo-400'
  }`;

const CountStepper: React.FC<{
  label: string;
  value: number;
  max: number;
  onChange: (value: number) => void;
}> = ({ label, value, max, onChange }) => {
  const set = (v: number) => onChange(Math.min(max, Math.max(0, v)));
  const buttonClass =
    'w-9 h-9 rounded-lg border border-slate-300 bg-white text-lg font-bold text-slate-700 enabled:hover:border-indigo-400 enabled:cursor-pointer disabled:opacity-35';
  return (
    <span className="flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        aria-label={`${label} soru sayısını azalt`}
        disabled={value <= 0}
        onClick={() => set(value - 1)}
        className={buttonClass}
      >
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={max}
        aria-label={`${label} soru sayısı`}
        value={value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => set(Math.floor(Number(e.target.value)) || 0)}
        className="w-14 h-9 rounded-lg border border-slate-300 bg-white text-center text-sm font-extrabold text-slate-900 focus:border-indigo-500 focus:outline-none"
      />
      <button
        type="button"
        aria-label={`${label} soru sayısını artır`}
        disabled={value >= max}
        onClick={() => set(value + 1)}
        className={buttonClass}
      >
        +
      </button>
    </span>
  );
};

export const ExamWizard: React.FC<ExamWizardProps> = ({
  teacherId,
  classrooms,
  isAdmin,
  onClose,
  onCreated,
  onOpenJsonImport,
}) => {
  const [initialDraft] = useState<ExamWizardDraft | null>(() =>
    loadWizardDraft(teacherId)
  );
  const [draft, setDraft] = useState<ExamWizardDraft>(
    () => initialDraft ?? createWizardDraft()
  );
  const [showResumeNote, setShowResumeNote] = useState<boolean>(
    initialDraft !== null && initialDraft.step !== 'GRADE'
  );

  const [outcomes, setOutcomes] = useState<{
    grade: number;
    rows: WizardOutcomeRow[];
  } | null>(null);
  const [availability, setAvailability] = useState<{
    key: string;
    counts: Record<string, number>;
  } | null>(null);
  const [questions, setQuestions] = useState<Map<string, PoolQuestion>>(
    () => new Map()
  );
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  // Yükleme hatası adım değişince silinmez; "Tekrar dene" ile giderilir
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  // Kaydedilemeyen onay/ret oyları yayın sırasında yeniden gönderilir
  const pendingReviewsRef = useRef<Map<string, PendingReview>>(new Map());
  const topRef = useRef<HTMLElement>(null);

  const patch = (changes: Partial<ExamWizardDraft>) =>
    setDraft((prev) => ({ ...prev, ...changes }));

  // Her adım ekranın başından başlar
  useEffect(() => {
    topRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [draft.step]);

  const finishedRef = useRef<boolean>(false);
  useEffect(() => {
    if (!finishedRef.current) saveWizardDraft(teacherId, draft);
  }, [teacherId, draft]);

  // ---- Veri yükleme -------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    fetchWizardOutcomeSummary([draft.grade])
      .then((rows) => {
        if (cancelled) return;
        setLoadError(null);
        setOutcomes({ grade: draft.grade, rows });
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(errorText(err, 'Soru havuzu yüklenemedi.'));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [draft.grade, reloadNonce]);

  const outcomeRows = useMemo(
    () => (outcomes?.grade === draft.grade ? outcomes.rows : null),
    [outcomes, draft.grade]
  );

  const gradeSubjects = useMemo(
    () =>
      sortSubjects(
        Array.from(new Set((outcomeRows ?? []).map((o) => o.subject)))
      ),
    [outcomeRows]
  );

  const subjects = useMemo(() => {
    if (draft.mode === 'LGS') return Object.keys(lgsQuotas(draft.grade));
    if (draft.mode === 'SINGLE_SUBJECT') {
      return draft.singleSubject ? [draft.singleSubject] : [];
    }
    return gradeSubjects;
  }, [draft.mode, draft.grade, draft.singleSubject, gradeSubjects]);

  const scopeFor = (subject: string): WizardScope => ({
    grade: draft.grade,
    subject,
    startWeek: draft.startWeek,
    endWeek: draft.endWeek,
    excludedOutcomeCodes: draft.excludedOutcomes[subject] ?? [],
  });

  const scopesKey = JSON.stringify(subjects.map(scopeFor));
  useEffect(() => {
    if (draft.step !== 'COUNTS') return;
    const scopes = JSON.parse(scopesKey) as WizardScope[];
    if (scopes.length === 0) return; // Ders listesi henüz gelmedi
    let cancelled = false;
    Promise.all(scopes.map(countAvailableQuestions))
      .then((counts) => {
        if (cancelled) return;
        const bySubject = Object.fromEntries(
          scopes.map((s, i) => [s.subject, counts[i]])
        );
        setLoadError(null);
        setAvailability({ key: scopesKey, counts: bySubject });
        // Müfredat daraltıldıysa girilen sayılar havuzda olanı aşmasın
        setDraft((prev) => ({
          ...prev,
          counts: Object.fromEntries(
            Object.entries(prev.counts).map(([s, n]) => [
              s,
              s in bySubject ? Math.min(n, bySubject[s]) : n,
            ])
          ),
        }));
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(errorText(err, 'Soru sayıları alınamadı.'));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [draft.step, scopesKey, reloadNonce]);

  const availableCounts =
    availability?.key === scopesKey ? availability.counts : null;

  // Taslaktan dönüldüyse onay ekranındaki soruların içeriğini yeniden getir
  const missingIds = draft.items
    .map((it) => it.questionId)
    .filter((id) => !questions.has(id))
    .join(',');
  useEffect(() => {
    if (draft.step !== 'REVIEW' || !missingIds) return;
    let cancelled = false;
    const wanted = missingIds.split(',');
    fetchPoolQuestionsByIds(wanted)
      .then((loaded) => {
        if (cancelled) return;
        if (loaded.size === 0) {
          setLoadError('Sorular yüklenemedi.');
          return;
        }
        setLoadError(null);
        setQuestions((prev) => new Map([...prev, ...loaded]));
        // Arada havuzdan kalkmış soru varsa listeden düşür
        setDraft((prev) => ({
          ...prev,
          items: prev.items.filter(
            (it) =>
              loaded.has(it.questionId) || !wanted.includes(it.questionId)
          ),
        }));
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(errorText(err, 'Sorular yüklenemedi.'));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [draft.step, missingIds, reloadNonce]);

  // ---- Türetilen değerler ---------------------------------------------------
  const activeSubjects = subjects.filter((s) => (draft.counts[s] ?? 0) > 0);
  const totalQuestions = activeSubjects.reduce(
    (sum, s) => sum + draft.counts[s],
    0
  );
  const currentKey = selectionKey(draft, activeSubjects);
  const itemsAreCurrent =
    draft.items.length > 0 && draft.itemsKey === currentKey;
  const allApproved =
    draft.items.length > 0 && draft.items.every((it) => it.approved);

  const seviyedekiSiniflar = classrooms.filter(
    (c) => c.grade == null || c.grade === draft.grade
  );
  // O seviyede sınıf yoksa öbür sınıflar seçilebilir (ör. 8-A'ya 7. sınıf
  // tekrarı); yoksa öğretmen sınavını hiç yayınlayamaz
  const eligibleClassrooms =
    seviyedekiSiniflar.length > 0 ? seviyedekiSiniflar : classrooms;
  const selectedClassrooms = eligibleClassrooms.filter((c) =>
    draft.classIds.includes(c.id)
  );
  const cokKurum = cokKurumlu(classrooms);
  const shortSubjects = activeSubjects
    .map((s) => ({
      subject: s,
      wanted: draft.counts[s],
      found: draft.items.filter((it) => it.subject === s).length,
    }))
    .filter((s) => s.found < s.wanted);

  const stepIndex = WIZARD_STEPS.findIndex((s) => s.id === draft.step);

  const soz = sinavSozleri(draft.odev);
  // Ödev yalnızca sınıfa verilir; öğretmenin sınav için seçtiği katılım silinmez
  const access: WizardAccess = draft.odev ? 'CLASSES' : draft.access;

  const scheduleProblem = (): string | null => {
    if (draft.odev) return odevZamani(draft, serverNow()).sorun;
    if (!draft.scheduled) return null;
    const start = fromDatetimeLocalValue(draft.startsAt);
    const end = fromDatetimeLocalValue(draft.endsAt);
    if (!start || !end) return 'Başlangıç ve bitiş saatini gir.';
    const startMs = new Date(start).getTime();
    const endMs = new Date(end).getTime();
    if (endMs <= startMs) return 'Bitiş saati başlangıçtan sonra olmalı.';
    if (endMs <= new Date().getTime()) return 'Bitiş saati geçmişte kalıyor.';
    if (endMs - startMs < draft.durationMinutes * 60_000) {
      return `Başlangıç ile bitiş arası, ${draft.durationMinutes} dakikalık süreden kısa.`;
    }
    return null;
  };

  /** Adım tamamlanmadıysa öğretmene gösterilecek eksik. */
  const problemOf = (step: WizardStep): string | null => {
    switch (step) {
      case 'GRADE':
      case 'CURRICULUM':
        return null;
      case 'MODE':
        return draft.mode === 'SINGLE_SUBJECT' && !draft.singleSubject
          ? 'Hangi dersten sınav yapacağını seç.'
          : null;
      case 'COUNTS':
        return totalQuestions === 0 ? 'En az bir dersten soru ekle.' : null;
      case 'ACCESS':
        // Ödevde süre yoktur; öğretmenin sınav için yazdığı süreye bakılmaz
        if (
          !draft.odev &&
          !(draft.durationMinutes >= 5 && draft.durationMinutes <= 240)
        ) {
          return 'Süre 5 ile 240 dakika arasında olmalı.';
        }
        return (
          scheduleProblem() ??
          (access !== 'PUBLIC' && selectedClassrooms.length === 0
            ? draft.odev
              ? 'Ödevi vereceğin en az bir sınıf seç.'
              : ONLY_ASSIGNED_EXAMS
                ? 'Sınavı vereceğin en az bir sınıf seç.'
                : 'En az bir sınıf seç ya da sınavı herkese aç.'
            : null)
        );
      case 'NAME':
        return draft.title.trim() ? null : `${soz.Ada} bir ad ver.`;
      case 'REVIEW':
        return allApproved ? null : 'Yayınlamak için bütün soruları onayla.';
    }
  };
  const problem = problemOf(draft.step);

  // ---- Adım geçişleri ---------------------------------------------------------
  const goToStep = (step: WizardStep) => {
    setError(null);
    setShowResumeNote(false);
    setDraft((prev) => ({
      ...prev,
      step,
      title:
        step === 'NAME' && !prev.titleEdited
          ? suggestExamTitle(prev)
          : prev.title,
    }));
  };

  const selectGrade = (grade: number) => {
    if (grade === draft.grade) return;
    // Ders, kazanım ve sınıf seçimleri eski sınıf seviyesine aitti
    patch({
      grade,
      singleSubject: '',
      excludedOutcomes: {},
      counts: draft.mode === 'LGS' ? lgsQuotas(grade) : {},
      classIds: [],
      items: [],
      itemsKey: '',
      rejectedIds: [],
    });
  };

  const selectMode = (mode: WizardMode) => {
    if (mode === draft.mode) return;
    const durationMinutes = mode === 'LGS' ? 155 : 40;
    patch({
      mode,
      singleSubject: '',
      counts: mode === 'LGS' ? lgsQuotas(draft.grade) : {},
      durationMinutes,
      endsAt: draft.startsAt ? addMinutes(draft.startsAt, durationMinutes) : '',
    });
  };

  const selectOdev = () => {
    const simdi = serverNow();
    const teslim = fromDatetimeLocalValue(draft.odevTeslim);
    patch({
      odev: true,
      // Eski taslaktan kalan, geçmişteki son teslim yerine yenisi önerilir
      odevTeslim:
        teslim && new Date(teslim).getTime() > simdi
          ? draft.odevTeslim
          : onerilenTeslim(simdi),
    });
  };

  const selectSingleSubject = (subject: string) =>
    patch({
      singleSubject: subject,
      counts: { [subject]: draft.counts[subject] ?? 20 },
    });

  const selectRange = (startWeek: number, endWeek: number) =>
    patch({
      startWeek,
      endWeek,
      // Dar aralıkta kısılmış LGS sayıları, aralık genişleyince geri gelsin
      ...(draft.mode === 'LGS' ? { counts: lgsQuotas(draft.grade) } : {}),
    });

  const handleFetchQuestions = async () => {
    if (itemsAreCurrent) {
      goToStep('REVIEW');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const picked = await Promise.all(
        activeSubjects.map(async (subject) => ({
          subject,
          ids: await pickQuestionsForScope(
            scopeFor(subject),
            draft.counts[subject]
          ),
        }))
      );
      const loaded = await fetchPoolQuestionsByIds(
        picked.flatMap((p) => p.ids)
      );
      const items: WizardItem[] = picked.flatMap(({ subject, ids }) =>
        ids
          .filter((id) => loaded.has(id))
          .map((questionId) => ({
            questionId,
            subject,
            approved: false,
            replaced: false,
          }))
      );
      if (items.length === 0) {
        throw new Error('Bu seçimlere uygun soru bulunamadı.');
      }
      setQuestions(loaded);
      patch({ items, itemsKey: currentKey, rejectedIds: [], step: 'REVIEW' });
    } catch (err) {
      setError(errorText(err, 'Sorular getirilemedi.'));
    } finally {
      setBusy(false);
    }
  };

  // ---- Soru onayı -------------------------------------------------------------
  const sendReview = async (review: PendingReview) => {
    pendingReviewsRef.current.set(review.questionId, review);
    await submitQuestionReview({ ...review, reviewerId: teacherId });
    if (pendingReviewsRef.current.get(review.questionId) === review) {
      pendingReviewsRef.current.delete(review.questionId);
    }
  };

  const handleApprove = (index: number, durationSeconds: number) => {
    const target = draft.items[index];
    setDraft((prev) => ({
      ...prev,
      items: prev.items.map((it, i) =>
        i === index ? { ...it, approved: true } : it
      ),
    }));
    sendReview({
      questionId: target.questionId,
      decision: 'APPROVE',
      durationSeconds,
    }).catch(() => {
      // Yayın sırasında yeniden gönderilir
    });
  };

  const usedIds = (subject: string) => [
    ...draft.items
      .filter((it) => it.subject === subject)
      .map((it) => it.questionId),
    ...draft.rejectedIds,
  ];

  const handleCountReplacements = (index: number) => {
    const target = draft.items[index];
    return countReplacements(
      scopeFor(target.subject),
      questions.get(target.questionId)!,
      usedIds(target.subject)
    );
  };

  const handleReplace = async (
    index: number,
    mode: ReplacementMode,
    report: RejectionReport,
    durationSeconds: number
  ): Promise<boolean> => {
    const target = draft.items[index];
    const next = await pickReplacement(
      scopeFor(target.subject),
      questions.get(target.questionId)!,
      mode,
      usedIds(target.subject)
    );
    if (!next) return false;

    if (report.faulty) {
      sendReview({
        questionId: target.questionId,
        decision: 'REJECT',
        note: report.note,
        durationSeconds,
      }).catch(() => {
        // Yayın sırasında yeniden gönderilir
      });
    }
    setQuestions((prev) => new Map(prev).set(next.id, next));
    setDraft((prev) => ({
      ...prev,
      items: prev.items.map((it, i) =>
        i === index
          ? {
              questionId: next.id,
              subject: target.subject,
              approved: false,
              replaced: true,
            }
          : it
      ),
      rejectedIds: [...prev.rejectedIds, target.questionId],
    }));
    return true;
  };

  // ---- Yayın ------------------------------------------------------------------
  /** Uzun sorunun altında, ekranın dışında kalan uyarıyı görünür yere getirir */
  const showError = (message: string) => {
    setError(message);
    requestAnimationFrame(() =>
      errorRef.current?.scrollIntoView({ block: 'center' })
    );
  };

  const handlePublish = async () => {
    const blocked = WIZARD_STEPS.map((s) => problemOf(s.id)).find(Boolean);
    if (blocked) {
      showError(blocked);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const classIds =
        access === 'PUBLIC' ? [] : selectedClassrooms.map((c) => c.id);
      const saatler = draft.odev
        ? odevZamani(draft, serverNow())
        : draft.scheduled
          ? {
              startsAt: fromDatetimeLocalValue(draft.startsAt),
              endsAt: fromDatetimeLocalValue(draft.endsAt),
            }
          : { startsAt: null, endsAt: null };
      // Ödevin günü son teslim günüdür
      const gun = draft.odev
        ? draft.odevTeslim
        : draft.scheduled
          ? draft.startsAt
          : '';
      const examId = await createExamFromPoolSelection({
        title: draft.title.trim(),
        examDate: gun ? gun.slice(0, 10) : localToday(),
        wrongPenaltyRatio: draft.penalty,
        examScope: classIds.length > 0 ? 'CLASSROOM' : 'NATIONAL',
        allowGuests: access !== 'CLASSES',
        status: 'PUBLISHED',
        showSolutionsAfterFinish: true,
        durationMinutes: draft.odev ? ODEV_SURESI_DK : draft.durationMinutes,
        startsAt: saatler.startsAt,
        endsAt: saatler.endsAt,
        questionIds: draft.items.map((it) => it.questionId),
        ownerId: teacherId,
      });

      if (classIds.length > 0) {
        try {
          await setExamClassrooms(examId, classIds);
        } catch (err) {
          // Sınıfsız kalan sınav öğrencilere yanlış görünür; geri al
          await deleteExam(examId).catch(() => {});
          throw err;
        }
      }

      await Promise.allSettled(
        Array.from(pendingReviewsRef.current.values()).map(sendReview)
      );
      finishedRef.current = true;
      clearWizardDraft(teacherId);
      await onCreated(examId, draft.items.length, draft.odev);
    } catch (err) {
      showError(errorText(err, `${soz.Ad} oluşturulamadı.`));
    } finally {
      setBusy(false);
    }
  };

  const handleRestart = () => {
    setQuestions(new Map());
    setShowResumeNote(false);
    setError(null);
    setDraft(createWizardDraft());
  };

  // ---- Adım içerikleri ----------------------------------------------------------
  const thisWeek = currentAcademicWeek();
  const rangePresets = [
    { label: 'Yıl başından bugüne', start: 1, end: thisWeek },
    { label: 'Son 4 hafta', start: Math.max(1, thisWeek - 3), end: thisWeek },
    { label: 'Bütün yıl', start: 1, end: TOTAL_WEEKS },
  ];

  const accessLabel =
    access === 'PUBLIC'
      ? 'Herkese açık'
      : `${sinifAdlari(selectedClassrooms, cokKurum) || 'Sınıf seçilmedi'}${
          access === 'CLASSES_AND_GUESTS' ? ' ve misafirler' : ''
        }`;
  const gunSaat = (yerel: string) => {
    const iso = fromDatetimeLocalValue(yerel);
    return iso ? gunVeSaat(iso) : '—';
  };
  const modeLabel =
    draft.mode === 'LGS'
      ? 'LGS düzeni'
      : draft.mode === 'SINGLE_SUBJECT'
        ? `Tek ders: ${draft.singleSubject}`
        : 'Özel';

  const summary: { step: WizardStep; label: string; value: string }[] = [
    { step: 'GRADE', label: 'Sınıf', value: `${draft.grade}. sınıf` },
    { step: 'MODE', label: 'Mod', value: modeLabel },
    {
      step: 'CURRICULUM',
      label: 'Müfredat',
      value: `${draft.startWeek}.–${draft.endWeek}. hafta (${getMonthForWeek(draft.startWeek).label} – ${getMonthForWeek(draft.endWeek).label})`,
    },
    {
      step: 'COUNTS',
      label: 'Sorular',
      value: `${totalQuestions} soru: ${activeSubjects
        .map((s) => `${s} ${draft.counts[s]}`)
        .join(', ')}`,
    },
    ...(draft.odev
      ? [
          {
            step: 'ACCESS' as const,
            label: 'Teslim',
            value: `${gunSaat(draft.odevTeslim)}${
              draft.odevHemen
                ? ', yayınlanınca açılır'
                : ` (açılış: ${gunSaat(draft.odevAcilis)})`
            }`,
          },
        ]
      : [
          {
            step: 'ACCESS' as const,
            label: 'Süre',
            value: `${draft.durationMinutes} dakika, ${
              draft.scheduled
                ? `${formatLocal(draft.startsAt)} – ${formatLocal(draft.endsAt)}`
                : 'hemen açılır, bitiş saati yok'
            }`,
          },
        ]),
    {
      step: 'ACCESS',
      label: draft.odev ? 'Sınıflar' : 'Katılım',
      value: accessLabel,
    },
  ];

  const labelClass = 'block text-xs font-bold text-slate-700 mb-1.5';
  const inputClass =
    'w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none';

  const headings: Record<WizardStep, { title: string; hint: string }> = {
    GRADE: {
      title: 'Hangi sınıf için sınav hazırlıyorsun?',
      hint: 'Sorular ve dersler bu sınıfa göre gelir.',
    },
    MODE: {
      title: 'Nasıl bir sınav olsun?',
      hint: `${draft.grade}. sınıf için sınav türünü seç.`,
    },
    CURRICULUM: {
      title: 'Hangi konular sorulsun?',
      hint: 'Hafta aralığını seç. İstersen dersin üstüne dokunup tek tek kazanım çıkar.',
    },
    COUNTS: {
      title: 'Her dersten kaç soru olsun?',
      hint:
        draft.mode === 'LGS'
          ? 'LGS dağılımı hazır geldi, istersen değiştir.'
          : draft.mode === 'SINGLE_SUBJECT'
            ? 'Sınavdaki toplam soru sayısını belirle.'
            : 'Sormak istemediğin dersi 0 bırak.',
    },
    ACCESS: {
      title: 'Ne zaman yapılsın, kimler girsin?',
      hint: 'Belirli bir saatte sınav yap ya da ödev olarak ver.',
    },
    NAME: {
      title: `${soz.Adin} adı ne olsun?`,
      hint: 'Son kontrol: bir şeyi değiştirmek için üstüne dokun.',
    },
    REVIEW: {
      title: 'Soruları onayla',
      hint: 'Her soruya bak. Beğenmediğini reddet, yerine yenisi gelsin.',
    },
  };

  const renderStep = () => {
    switch (draft.step) {
      case 'GRADE':
        return (
          <div
            role="radiogroup"
            aria-label="Sınıf seviyesi"
            className="grid grid-cols-2 gap-3"
          >
            {WIZARD_GRADES.map((grade) => (
              <button
                key={grade}
                type="button"
                role="radio"
                aria-checked={draft.grade === grade}
                onClick={() => selectGrade(grade)}
                className={`py-6 rounded-2xl border-2 text-center cursor-pointer transition-colors ${
                  draft.grade === grade
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-slate-200 bg-white text-slate-800 hover:border-indigo-300'
                }`}
              >
                <span className="block text-3xl font-black">{grade}</span>
                <span className="block text-xs font-bold mt-0.5">Sınıf</span>
              </button>
            ))}
          </div>
        );

      case 'MODE':
        return (
          <div className="space-y-4">
            <div
              role="radiogroup"
              aria-label="Sınav modu"
              className="space-y-2.5"
            >
              <ChoiceCard
                selected={draft.mode === 'CUSTOM'}
                title="Özel"
                detail="Dersleri ve soru sayılarını kendin belirle."
                onSelect={() => selectMode('CUSTOM')}
              />
              <ChoiceCard
                selected={draft.mode === 'SINGLE_SUBJECT'}
                title="Tek ders"
                detail="Yalnızca bir dersten tarama sınavı."
                onSelect={() => selectMode('SINGLE_SUBJECT')}
              />
              <ChoiceCard
                selected={draft.mode === 'LGS'}
                title={draft.grade === 8 ? 'LGS denemesi' : 'LGS düzeni'}
                detail={
                  draft.grade === 8
                    ? '90 soru, 155 dakika: gerçek LGS dağılımı.'
                    : '90 soru, 155 dakika: LGS dağılımı, İnkılap Tarihi yerine Sosyal Bilgiler.'
                }
                onSelect={() => selectMode('LGS')}
              />
            </div>
            {draft.mode === 'SINGLE_SUBJECT' && (
              <div
                role="radiogroup"
                aria-label="Ders"
                className="flex flex-wrap gap-2 pt-1"
              >
                {gradeSubjects.map((subject) => (
                  <button
                    key={subject}
                    type="button"
                    role="radio"
                    aria-checked={draft.singleSubject === subject}
                    onClick={() => selectSingleSubject(subject)}
                    className={chipClass(draft.singleSubject === subject)}
                  >
                    {subject}
                  </button>
                ))}
              </div>
            )}
          </div>
        );

      case 'CURRICULUM':
        return (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-2">
              {rangePresets.map((p) => {
                const active =
                  draft.startWeek === p.start && draft.endWeek === p.end;
                return (
                  <button
                    key={p.label}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectRange(p.start, p.end)}
                    className={chipClass(active)}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
            <CurriculumTimelineSelector
              outcomes={outcomeRows ?? []}
              startWeek={draft.startWeek}
              endWeek={draft.endWeek}
              onRangeChange={selectRange}
              excludedOutcomes={draft.excludedOutcomes}
              onExcludedChange={(subject, codes) =>
                patch({
                  excludedOutcomes: {
                    ...draft.excludedOutcomes,
                    [subject]: codes,
                  },
                })
              }
              subjects={subjects}
            />
          </div>
        );

      case 'COUNTS':
        return (
          <div className="space-y-3">
            {draft.mode === 'CUSTOM' && availableCounts && (
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-600">
                Hepsine:
                {[5, 10, 20].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() =>
                      patch({
                        counts: Object.fromEntries(
                          subjects.map((s) => [
                            s,
                            Math.min(n, availableCounts[s] ?? 0),
                          ])
                        ),
                      })
                    }
                    className={chipClass(false)}
                  >
                    {n} soru
                  </button>
                ))}
              </div>
            )}
            <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
              {subjects.map((subject) => {
                const max = availableCounts?.[subject];
                const wanted =
                  draft.mode === 'LGS' ? lgsQuotas(draft.grade)[subject] : 0;
                const short = max !== undefined && max < wanted;
                return (
                  <li
                    key={subject}
                    className="px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-slate-900">
                        {subject}
                      </span>
                      <span
                        className={`block text-xs ${
                          short
                            ? 'text-amber-800 font-semibold'
                            : 'text-slate-500'
                        }`}
                      >
                        {max === undefined
                          ? 'Sayılıyor...'
                          : short
                            ? `Bu aralıkta yalnızca ${max} soru var`
                            : `Havuzda ${max} uygun soru`}
                      </span>
                    </span>
                    <CountStepper
                      label={subject}
                      value={draft.counts[subject] ?? 0}
                      max={max ?? draft.counts[subject] ?? 0}
                      onChange={(n) =>
                        patch({ counts: { ...draft.counts, [subject]: n } })
                      }
                    />
                  </li>
                );
              })}
            </ul>
            <p className="text-right text-sm font-extrabold text-slate-900">
              Toplam {totalQuestions} soru
            </p>
          </div>
        );

      case 'ACCESS':
        return (
          <div className="space-y-6">
            <div className="grid sm:grid-cols-2 gap-3">
              {draft.odev ? (
                // Alan kalkınca sayfa kaymasın diye yeri korunur
                <div>
                  <p className={labelClass}>Süre</p>
                  <p className="w-full rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-600">
                    Ödevde süre yok, son teslim var
                  </p>
                </div>
              ) : (
                <div>
                  <label htmlFor="wiz-sure" className={labelClass}>
                    Süre (dakika)
                  </label>
                  <input
                    id="wiz-sure"
                    type="number"
                    inputMode="numeric"
                    min={5}
                    max={240}
                    value={draft.durationMinutes || ''}
                    onChange={(e) => {
                      const durationMinutes = Number(e.target.value) || 0;
                      patch({
                        durationMinutes,
                        endsAt:
                          draft.startsAt && durationMinutes >= 5
                            ? addMinutes(draft.startsAt, durationMinutes)
                            : draft.endsAt,
                      });
                    }}
                    className={inputClass}
                  />
                </div>
              )}
              <div>
                <label htmlFor="wiz-goturme" className={labelClass}>
                  Yanlış cevap
                </label>
                <select
                  id="wiz-goturme"
                  value={draft.penalty}
                  onChange={(e) => patch({ penalty: Number(e.target.value) })}
                  className={inputClass}
                >
                  <option value={0.333}>3 yanlış 1 doğruyu götürür</option>
                  <option value={0.25}>4 yanlış 1 doğruyu götürür</option>
                  <option value={0}>Doğruyu götürmez</option>
                </select>
              </div>
            </div>

            <div className="space-y-2.5">
              <h3 className={labelClass}>Ne zaman?</h3>
              <div
                role="radiogroup"
                aria-label="Sınav zamanı"
                className="grid sm:grid-cols-3 gap-2.5"
              >
                <ChoiceCard
                  selected={!draft.odev && draft.scheduled}
                  title="Belirli bir saatte"
                  detail="Öğrenciler bekleme odasında toplanır, birlikte başlar."
                  onSelect={() => patch({ odev: false, scheduled: true })}
                />
                <ChoiceCard
                  selected={draft.odev}
                  title="Ödev"
                  detail="Son teslime kadar açık kalır. Öğrenci istediği saatte yapar, ara verebilir."
                  onSelect={selectOdev}
                />
                <ChoiceCard
                  selected={!draft.odev && !draft.scheduled}
                  title="Hemen açılsın"
                  detail="Bitiş saati yok. Bitiren öğrenci cevapları hemen görür."
                  onSelect={() => patch({ odev: false, scheduled: false })}
                />
              </div>
              {draft.odev && (
                <div className="space-y-4 pt-1">
                  <div>
                    <label htmlFor="wiz-teslim" className={labelClass}>
                      Son teslim
                    </label>
                    <div className="flex flex-wrap gap-2 mb-2.5">
                      {teslimSecenekleri(serverNow()).map((s) => (
                        <button
                          key={s.deger}
                          type="button"
                          aria-pressed={draft.odevTeslim === s.deger}
                          onClick={() => patch({ odevTeslim: s.deger })}
                          className={chipClass(draft.odevTeslim === s.deger)}
                        >
                          {s.etiket}
                        </button>
                      ))}
                    </div>
                    <input
                      id="wiz-teslim"
                      type="datetime-local"
                      value={draft.odevTeslim}
                      onChange={(e) => patch({ odevTeslim: e.target.value })}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <h4 className={labelClass}>Ne zaman açılsın?</h4>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        aria-pressed={draft.odevHemen}
                        onClick={() => patch({ odevHemen: true })}
                        className={chipClass(draft.odevHemen)}
                      >
                        Yayınlayınca
                      </button>
                      <button
                        type="button"
                        aria-pressed={!draft.odevHemen}
                        onClick={() =>
                          patch({
                            odevHemen: false,
                            odevAcilis:
                              draft.odevAcilis || onerilenAcilis(serverNow()),
                          })
                        }
                        className={chipClass(!draft.odevHemen)}
                      >
                        Başka bir zaman
                      </button>
                    </div>
                    {!draft.odevHemen && (
                      <input
                        type="datetime-local"
                        aria-label="Açılış günü ve saati"
                        value={draft.odevAcilis}
                        onChange={(e) => patch({ odevAcilis: e.target.value })}
                        className={`${inputClass} mt-2.5`}
                      />
                    )}
                  </div>
                  <p className="px-4 py-3 rounded-xl bg-indigo-50 text-xs text-indigo-950 leading-relaxed">
                    Ara veren öğrenci, son teslime kadar kaldığı yerden devam
                    eder. Cevaplar son teslimden sonra herkese birlikte açılır.
                  </p>
                </div>
              )}
              {!draft.odev && draft.scheduled && (
                <div className="grid sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label htmlFor="wiz-baslangic" className={labelClass}>
                      Başlangıç
                    </label>
                    <input
                      id="wiz-baslangic"
                      type="datetime-local"
                      value={draft.startsAt}
                      onChange={(e) =>
                        patch({
                          startsAt: e.target.value,
                          endsAt: addMinutes(
                            e.target.value,
                            draft.durationMinutes
                          ),
                        })
                      }
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="wiz-bitis" className={labelClass}>
                      Bitiş (süreye göre dolar)
                    </label>
                    <input
                      id="wiz-bitis"
                      type="datetime-local"
                      value={draft.endsAt}
                      onChange={(e) => patch({ endsAt: e.target.value })}
                      className={inputClass}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              <h3 className={labelClass}>
                {draft.odev ? 'Hangi sınıflara?' : 'Kimler girebilir?'}
              </h3>
              {!draft.odev && (
                <div
                  role="radiogroup"
                  aria-label="Katılım"
                  className="space-y-2.5"
                >
                  {(
                    [
                      {
                        id: 'CLASSES',
                        title: 'Yalnızca seçtiğim sınıflar',
                        detail: 'Başka öğrenci giremez.',
                      },
                      {
                        id: 'CLASSES_AND_GUESTS',
                        title: 'Seçtiğim sınıflar ve misafirler',
                        detail:
                          'Dışarıdan girenler misafir sayılır, resmi sıralamayı etkilemez.',
                      },
                      ...(ONLY_ASSIGNED_EXAMS
                        ? []
                        : [
                            {
                              id: 'PUBLIC',
                              title: 'Herkese açık',
                              detail:
                                'Türkiye geneli: giren herkes resmi sıralamaya katılır.',
                            },
                          ]),
                    ] as { id: WizardAccess; title: string; detail: string }[]
                  ).map((a) => (
                    <ChoiceCard
                      key={a.id}
                      selected={draft.access === a.id}
                      title={a.title}
                      detail={a.detail}
                      onSelect={() => patch({ access: a.id })}
                    />
                  ))}
                </div>
              )}
              {access !== 'PUBLIC' &&
                seviyedekiSiniflar.length === 0 &&
                eligibleClassrooms.length > 0 && (
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {draft.grade}. sınıf seviyesinde sınıfın yok; {soz.adi} öbür
                    sınıflarına verebilirsin.
                  </p>
                )}
              {access !== 'PUBLIC' &&
                (eligibleClassrooms.length > 0 ? (
                  <SinifSecimBolumleri
                    siniflar={eligibleClassrooms}
                    yonetici={isAdmin}
                    cokKurum={cokKurum}
                    secili={draft.classIds}
                  >
                    {(liste) => (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {liste.map((c) => {
                          const checked = draft.classIds.includes(c.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              aria-pressed={checked}
                              onClick={() =>
                                setDraft((prev) => ({
                                  ...prev,
                                  classIds: prev.classIds.includes(c.id)
                                    ? prev.classIds.filter((id) => id !== c.id)
                                    : [...prev.classIds, c.id],
                                }))
                              }
                              className={chipClass(checked)}
                            >
                              {checked ? '✓ ' : ''}
                              {c.name} ({c.members.length} öğrenci)
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </SinifSecimBolumleri>
                ) : (
                  <p className="px-4 py-3 rounded-xl bg-amber-50 text-xs text-amber-900 leading-relaxed">
                    {draft.grade}. sınıf seviyesinde kayıtlı sınıfın yok. Önce
                    “Sınıflarım” sekmesinden sınıf oluşturabilirsin; bu taslak
                    kaybolmaz.
                  </p>
                ))}
            </div>
          </div>
        );

      case 'NAME':
        return (
          <div className="space-y-5">
            <div>
              <label htmlFor="wiz-ad" className={labelClass}>
                {soz.Ad} adı
              </label>
              <input
                id="wiz-ad"
                type="text"
                maxLength={120}
                value={draft.title}
                onChange={(e) =>
                  patch({
                    title: e.target.value,
                    titleEdited: e.target.value.trim() !== '',
                  })
                }
                className={inputClass}
              />
            </div>
            <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white overflow-hidden">
              {summary.map((row) => (
                <li key={row.label}>
                  <button
                    type="button"
                    onClick={() => goToStep(row.step)}
                    className="w-full text-left px-4 py-3 flex items-start gap-4 hover:bg-slate-50 cursor-pointer"
                  >
                    <span className="w-16 shrink-0 text-xs font-bold text-slate-500 pt-0.5">
                      {row.label}
                    </span>
                    <span className="flex-1 min-w-0 text-sm font-semibold text-slate-900">
                      {row.value}
                    </span>
                    <span className="text-xs font-bold text-indigo-700 pt-0.5">
                      Değiştir
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {draft.items.length > 0 && !itemsAreCurrent && (
              <p className="px-4 py-3 rounded-xl bg-amber-50 text-xs text-amber-900 leading-relaxed">
                Ders, konu ya da soru sayısını değiştirdin. Sorular yeniden
                seçilecek ve önceki onayların sıfırlanacak.
              </p>
            )}
          </div>
        );

      case 'REVIEW':
        return missingIds ? (
          <p className="py-10 text-center text-sm text-slate-500">
            Sorular yükleniyor...
          </p>
        ) : (
          <div className="space-y-4">
            {shortSubjects.length > 0 && (
              <p className="px-4 py-3 rounded-xl bg-amber-50 text-xs text-amber-900 leading-relaxed">
                Bazı derslerde istediğin kadar soru bulunamadı:{' '}
                {shortSubjects
                  .map((s) => `${s.subject} ${s.found} / ${s.wanted}`)
                  .join(', ')}
                .
              </p>
            )}
            <ExamWizardReview
              key={draft.itemsKey}
              items={draft.items}
              questions={questions}
              onApprove={handleApprove}
              onCountReplacements={handleCountReplacements}
              onReplace={handleReplace}
            />
          </div>
        );
    }
  };

  const needsPool =
    draft.step === 'MODE' ||
    draft.step === 'CURRICULUM' ||
    draft.step === 'COUNTS';
  const loadingPool = needsPool && outcomeRows === null;
  const waitingData =
    loadingPool ||
    (draft.step === 'COUNTS' && !availableCounts) ||
    (draft.step === 'REVIEW' && missingIds !== '');

  const shownError = error ?? (waitingData ? loadError : null);

  const previousStep = WIZARD_STEPS[stepIndex - 1]?.id;
  const primaryLabel =
    draft.step === 'REVIEW'
      ? busy
        ? 'Yayınlanıyor...'
        : `${soz.Adi} yayınla`
      : draft.step === 'NAME'
        ? busy
          ? 'Sorular getiriliyor...'
          : itemsAreCurrent
            ? 'Soru onayına dön'
            : 'Soruları getir'
        : 'Devam';
  const handlePrimary = () => {
    if (draft.step === 'REVIEW') void handlePublish();
    else if (draft.step === 'NAME') void handleFetchQuestions();
    else goToStep(WIZARD_STEPS[stepIndex + 1].id);
  };

  return (
    <section
      ref={topRef}
      aria-label="Yeni sınav hazırla"
      className={`mx-auto scroll-mt-3 md:scroll-mt-20 ${
        draft.step === 'REVIEW' ? 'max-w-3xl' : 'max-w-2xl'
      }`}
    >
      <div className="bg-slate-50 rounded-3xl border border-slate-200 shadow-sm">
        {/* ADIM GÖSTERGESİ */}
        <header className="px-4 sm:px-7 pt-5 space-y-3">
          <div className="flex items-center justify-between gap-3 text-xs font-bold">
            <span className="text-indigo-700">
              Adım {stepIndex + 1} / {WIZARD_STEPS.length} •{' '}
              {draft.step === 'NAME'
                ? `${soz.Ad} adı`
                : draft.odev && draft.step === 'ACCESS'
                  ? 'Son teslim ve sınıflar'
                  : WIZARD_STEPS[stepIndex].label}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Kapat
            </button>
          </div>
          <div className="flex gap-1.5" aria-hidden="true">
            {WIZARD_STEPS.map((s, i) => (
              <span
                key={s.id}
                className={`h-1.5 flex-1 rounded-full ${
                  i <= stepIndex ? 'bg-indigo-600' : 'bg-slate-200'
                }`}
              />
            ))}
          </div>
          {showResumeNote && (
            <p className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-indigo-50 text-xs text-indigo-950">
              Yarım kalan {draft.odev ? 'ödevine' : 'sınavına'} kaldığın yerden
              devam ediyorsun.
              <button
                type="button"
                onClick={handleRestart}
                className="font-bold underline cursor-pointer"
              >
                Baştan başla
              </button>
            </p>
          )}
        </header>

        <div className="px-4 sm:px-7 py-6 space-y-5">
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
              {headings[draft.step].title}
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              {headings[draft.step].hint}
            </p>
          </div>

          {!loadingPool
            ? renderStep()
            : !shownError && (
                <p className="py-10 text-center text-sm text-slate-500">
                  Konular yükleniyor...
                </p>
              )}

          {shownError && (
            <div
              ref={errorRef}
              role="alert"
              className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 flex items-center justify-between gap-3"
            >
              <span>{shownError}</span>
              {waitingData && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setLoadError(null);
                    setReloadNonce((n) => n + 1);
                  }}
                  className="underline cursor-pointer shrink-0"
                >
                  Tekrar dene
                </button>
              )}
            </div>
          )}

          {draft.step === 'GRADE' && onOpenJsonImport && (
            <button
              type="button"
              onClick={onOpenJsonImport}
              className="text-xs font-bold text-slate-600 hover:text-indigo-700 hover:underline cursor-pointer"
            >
              Bunun yerine JSON dosyasından sınav yükle
            </button>
          )}
        </div>

        {/* GERİ / DEVAM */}
        <footer className="sticky bottom-0 z-10 px-4 sm:px-7 py-4 bg-white border-t border-slate-200 rounded-b-3xl flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {problem && !waitingData && (
            <p className="basis-full sm:hidden text-xs text-slate-600 text-center">
              {problem}
            </p>
          )}
          {previousStep ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => goToStep(previousStep)}
              className="px-3 py-2.5 rounded-xl text-sm font-bold text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-40 shrink-0"
            >
              ← Geri
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-3 min-w-0">
            {problem && !waitingData && (
              <span className="hidden sm:inline text-xs text-slate-600 text-right">
                {problem}
              </span>
            )}
            <button
              type="button"
              disabled={busy || waitingData || problem !== null}
              onClick={handlePrimary}
              className={`px-5 sm:px-6 py-2.5 rounded-xl text-sm font-extrabold text-white shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                draft.step === 'REVIEW'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-indigo-600 hover:bg-indigo-700'
              }`}
            >
              {primaryLabel}
            </button>
          </div>
        </footer>
      </div>
    </section>
  );
};
