import React, { useEffect, useMemo, useRef, useState } from 'react';
import { serverNow, syncServerClock } from '../lib/serverClock';
import { supabase } from '../lib/supabase';
import {
  fetchExamSchedule,
  openExamSession,
  sendExamHeartbeat,
  startExamSession,
  type ExamSessionState,
} from '../services/examSessionService';
import {
  clearPendingSubmission,
  loadPendingSubmission,
  savePendingSubmission,
  type PendingSubmission,
} from '../services/pendingSubmissions';
import { fetchStudentCompletedExams } from '../services/examService';
import { fetchStudentClassrooms } from '../services/classroomService';
import { createStudentRecordId } from '../utils/studentId';
import type { UserProfile } from '../types/auth';
import type {
  Exam,
  ExamDataset,
  OptionChoice,
  ParticipationType,
  Question,
  Student,
  StudentAnswer,
  StudentCompletedAttempt,
  ValidOption,
} from '../types/exam';
import {
  formatCountdown,
  formatScheduleWindow,
  getExamScheduleState,
} from '../utils/examSchedule';
import { gunVeSaat, kalanSure, odevMi, sinavSozleri } from '../utils/odev';
import { buildDraftKey } from '../utils/sinavTaslagi';
import {
  QuestionDrawingArea,
  type DrawingStroke,
} from './QuestionDrawingArea';
import { SoruGovdesi } from './SoruGovdesi';
import { StudentPostExamReport } from './StudentPostExamReport';
import { ResultsPendingCard } from './ResultsPendingCard';
import { OptionContent } from './OptionContent';
import { OptionsLayout } from './OptionsLayout';

interface StudentExamViewProps {
  exam: Exam;
  questions: Question[];
  dataset: ExamDataset;
  profile: UserProfile | null;
  isStaff: boolean;
  isPreviewMode?: boolean;
  lockedParticipationType?: ParticipationType;
  /** Kayıt başarısızsa hata fırlatmalı; cevaplar saklanıp yeniden gönderilir. */
  onComplete: (student: Student, answers: StudentAnswer[]) => Promise<void>;
  /** Sonuçlar açıldıysa null, açılmadıysa beklenecek saniyeyi döndürür. */
  onRefreshResults?: () => Promise<number | null>;
  onGoToDashboard: () => void;
  onBackToLobby?: () => void;
  /** Sınavı daha önce tamamlamış öğrenciyi kendi karnesine götürür. */
  onViewCompletedReport?: (studentId: string) => void;
}

type ExamPhase =
  // Öğrencinin sunucudaki oturumu soruluyor
  | 'CONNECTING'
  // Sınava girilemez (sunucu sebebi yazar)
  | 'CLOSED'
  | 'WAITING_ROOM'
  | 'START'
  | 'IN_PROGRESS'
  | 'SUBMITTING'
  | 'FINISHED'
  // Bu sınavı daha önce teslim etmiş (ör. telefonun geri tuşuyla dönmüş)
  | 'ALREADY_DONE';

type RankingState = 'WAITING' | 'LOADING' | 'READY' | 'ERROR';

// Bitiş saatinde herkes aynı anda teslim ettiği için istekler kısa bir
// aralığa, sıralama sorguları daha geniş bir aralığa rastgele dağıtılır.
const AUTO_SUBMIT_SPREAD_MS = 4_000;
const RANKING_DELAY_MIN_MS = 4_000;
const RANKING_DELAY_SPREAD_MS = 21_000;

function submitRetryDelay(attempt: number): number {
  const cap = Math.min(30_000, 2_000 * 2 ** attempt);
  return cap * (0.5 + Math.random() * 0.5);
}

function describeSubmitError(err: unknown): string {
  if (!navigator.onLine) return 'İnternet bağlantısı yok.';
  const message = (err as { message?: unknown } | null)?.message;
  if (typeof message !== 'string' || !message) return 'Sunucuya ulaşılamadı.';
  return /fetch|network|abort/i.test(message)
    ? 'Sunucuya ulaşılamadı.'
    : message;
}

interface ExamDraftSnapshot {
  phase: ExamPhase;
  currentIdx: number;
  selectedAnswers: Record<string, OptionChoice>;
  changeCounts: Record<string, number>;
  timeSpentMap: Record<string, number>;
  flaggedIds: string[];
  /** Lobide "9 / 15 soru" yazabilmek için */
  questionCount?: number;
  deadlineMs: number | null;
  /** Öğrencinin sınava başladığı an (en erken bitirme süresi buna göre) */
  startedAtMs: number | null;
  fullName: string;
  classroom: string;
  schoolName: string;
  participationType: ParticipationType;
  savedAt: number;
}

const DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 saat
// Ödev günlerce açık kalır: yarım bırakıp günler sonra dönen öğrencinin
// cevapları silinmesin. Taslak zaten sunucudaki oturumla eşleştirilir.
const ODEV_DRAFT_MAX_AGE_MS = 60 * DRAFT_MAX_AGE_MS;

/** Sınav sırasında sunucuya "buradayım" sinyali aralığı (rastgele ±%20). */
const HEARTBEAT_MS = 30_000;
/** Bekleme odasında sunucuya yoklama aralığı (rastgele ±%20). */
const WAITING_POLL_MS = 15_000;
/** Sınav saati gelince 150 öğrencinin isteği aynı ana düşmesin. */
const START_SPREAD_MS = 1_500;

const NO_QUESTIONS: Question[] = [];

/** Öğrenci sınavı, sürenin bu oranı dolmadan elle bitiremez. */
const MIN_FINISH_RATIO = 0.3;

/** Ödevde son teslime bu kadar kala geri sayım görünür. */
const ODEV_GERI_SAYIM_MS = 60 * 60_000;
/** Ödevde ekrana bu kadar dokunulmazsa öğrenci ara vermiş sayılır. */
const ODEV_ARA_MS = 5 * 60_000;
/** Sunucu son teslimden 10 dk sonrasına kadar gelen cevabı resmi sayar. */
const ODEV_GEC_TESLIM_MS = 9 * 60_000;
/** Son teslimi sunucuya sorarken en çok bu kadar beklenir. */
const ODEV_SORMA_MS = 5_000;

/** Palet başlığına sığması için uzun ders adlarını kısaltır. */
const KISA_DERS_ADLARI: Record<string, string> = {
  'T.C. İnkılap Tarihi ve Atatürkçülük': 'İnkılap Tarihi',
  'Din Kültürü ve Ahlak Bilgisi': 'Din Kültürü',
};

function kisaDersAdi(subject: string | null | undefined): string {
  const ad = subject?.trim() || 'Genel';
  return KISA_DERS_ADLARI[ad] ?? ad;
}

type Bolum = 'Sözel' | 'Sayısal';

/** LGS oturumları: Matematik ve Fen sayısal, diğer dersler sözel. */
const SAYISAL_DERSLER = new Set(['Matematik', 'Fen Bilimleri']);

function dersBolumu(subject: string): Bolum {
  return SAYISAL_DERSLER.has(subject.trim()) ? 'Sayısal' : 'Sözel';
}

interface PaletGrubu {
  subject: string;
  /** no: sorunun kendi dersindeki sırası (1'den başlar). */
  items: { q: Question; idx: number; no: number }[];
}

function loadExamDraft(
  key: string,
  maxAgeMs: number
): ExamDraftSnapshot | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ExamDraftSnapshot>;
    if (!parsed || typeof parsed.savedAt !== 'number') return null;
    if (Date.now() - parsed.savedAt > maxAgeMs) {
      window.localStorage.removeItem(key);
      return null;
    }
    return {
      phase: parsed.phase === 'IN_PROGRESS' ? 'IN_PROGRESS' : 'START',
      currentIdx: typeof parsed.currentIdx === 'number' ? parsed.currentIdx : 0,
      selectedAnswers: parsed.selectedAnswers ?? {},
      changeCounts: parsed.changeCounts ?? {},
      timeSpentMap: parsed.timeSpentMap ?? {},
      flaggedIds: Array.isArray(parsed.flaggedIds) ? parsed.flaggedIds : [],
      deadlineMs:
        typeof parsed.deadlineMs === 'number' ? parsed.deadlineMs : null,
      startedAtMs:
        typeof parsed.startedAtMs === 'number' ? parsed.startedAtMs : null,
      fullName: typeof parsed.fullName === 'string' ? parsed.fullName : '',
      classroom:
        typeof parsed.classroom === 'string' ? parsed.classroom : '',
      schoolName:
        typeof parsed.schoolName === 'string' ? parsed.schoolName : '',
      participationType:
        parsed.participationType === 'GUEST' ? 'GUEST' : 'OFFICIAL',
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

/**
 * Taslağın bitiş saati sınavın şimdiki başlangıcından önceyse taslak bu
 * oturuma ait değildir (sınav saati sonradan değişmiş ya da öğrenci sınavı
 * saatinden önce açmış). Böyle bir taslak sınav açılır açılmaz süresi geçmiş
 * sayılıp boş teslim edilmesine yol açar; atılır.
 */
function isDraftFromEarlierWindow(
  draft: ExamDraftSnapshot,
  startsAt: string | null | undefined
): boolean {
  if (draft.deadlineMs === null || !startsAt) return false;
  const startMs = new Date(startsAt).getTime();
  if (Number.isNaN(startMs)) return false;
  return draft.deadlineMs <= startMs;
}

function saveExamDraft(key: string, snapshot: ExamDraftSnapshot): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(snapshot));
  } catch {
    // Depolama kotası doluysa veya gizli mod engelliyorsa sessiz geç
  }
}

function clearExamDraft(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Sessiz geç
  }
}

export const StudentExamView: React.FC<StudentExamViewProps> = ({
  exam,
  questions,
  dataset,
  profile,
  isStaff,
  isPreviewMode = false,
  lockedParticipationType,
  onComplete,
  onRefreshResults,
  onGoToDashboard,
  onBackToLobby,
  onViewCompletedReport,
}) => {
  // Öğrencide sınavın başlama anı, bitiş saati ve katılım türü sunucudaki
  // oturumdan gelir; sorular da ancak sınav başlarken sunucudan alınır.
  // Öğretmenin önizlemesi ve kendi denemesi eskisi gibi cihazda işler.
  const usesServerSession = !isPreviewMode && !isStaff && Boolean(supabase);
  const [paperQuestions, setPaperQuestions] = useState<Question[] | null>(null);
  const [session, setSession] = useState<ExamSessionState | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [closedReason, setClosedReason] = useState<string | null>(null);
  const [connectNonce, setConnectNonce] = useState<number>(0);
  const [startingSession, setStartingSession] = useState<boolean>(false);

  const sourceQuestions = usesServerSession
    ? (paperQuestions ?? NO_QUESTIONS)
    : questions;
  const sortedQuestions = useMemo(
    () =>
      [...sourceQuestions].sort((a, b) => a.question_number - b.question_number),
    [sourceQuestions]
  );

  // Soru paleti: ardışık aynı dersteki sorular tek blokta toplanır ve her
  // derste numara 1'den başlar (LGS kitapçığındaki gibi). Bloklar da ardışık
  // olarak Sözel (Türkçe, Sosyal/İnkılap, Din, İngilizce) ve Sayısal
  // (Matematik, Fen) bölümlerine ayrılır.
  const paletteGroups = useMemo(() => {
    const groups: PaletGrubu[] = [];
    sortedQuestions.forEach((q, idx) => {
      const subject = q.subject?.trim() || 'Genel';
      const last = groups[groups.length - 1];
      if (last && last.subject === subject) {
        last.items.push({ q, idx, no: last.items.length + 1 });
      } else {
        groups.push({ subject, items: [{ q, idx, no: 1 }] });
      }
    });
    return groups;
  }, [sortedQuestions]);

  const paletteSections = useMemo(() => {
    const sections: { bolum: Bolum; groups: PaletGrubu[] }[] = [];
    paletteGroups.forEach((group) => {
      const bolum = dersBolumu(group.subject);
      const last = sections[sections.length - 1];
      if (last && last.bolum === bolum) last.groups.push(group);
      else sections.push({ bolum, groups: [group] });
    });
    return sections;
  }, [paletteGroups]);

  // Soru başlığı için: sorunun kendi dersindeki sırası ve dersin soru sayısı.
  const dersIciKonum = useMemo(() => {
    const konum = new Map<number, { no: number; toplam: number }>();
    paletteGroups.forEach((group) =>
      group.items.forEach(({ idx, no }) =>
        konum.set(idx, { no, toplam: group.items.length })
      )
    );
    return konum;
  }, [paletteGroups]);

  const allowGuests = exam.allow_guests ?? true;
  // Öğrenci için serbest mod yoktur: sınav saati ve katılım türü her zaman
  // kilitlidir. Serbest seçim yalnızca öğretmenin kendi denemesi içindir.
  const isLockedMode =
    Boolean(lockedParticipationType) || (!isStaff && !isPreviewMode);

  const draftKey = useMemo(
    () => buildDraftKey(exam.id, profile?.id, isPreviewMode),
    [exam.id, profile?.id, isPreviewMode]
  );

  // Ödevde bekleme odası ve çözme süresi yoktur: öğrenci istediği an başlar,
  // ara verir ve son teslime kadar kaldığı yerden devam eder
  const odev = !isPreviewMode && odevMi(exam);
  const soz = sinavSozleri(odev);

  const [initialDraft] = useState<ExamDraftSnapshot | null>(() => {
    const draft = loadExamDraft(
      draftKey,
      odev ? ODEV_DRAFT_MAX_AGE_MS : DRAFT_MAX_AGE_MS
    );
    if (draft && !odev && isDraftFromEarlierWindow(draft, exam.starts_at)) {
      clearExamDraft(draftKey);
      return null;
    }
    return draft;
  });

  // Teslim edilmiş ama sunucuya ulaştığı doğrulanmamış cevaplar
  const [pending, setPending] = useState<PendingSubmission | null>(() =>
    isPreviewMode ? null : loadPendingSubmission(profile?.id, exam.id)
  );

  // Resmi oturumda başlayıp bitişten sonra dönen öğrenci misafir sayılmaz
  const effectiveLockedType: ParticipationType | undefined =
    !isPreviewMode &&
    initialDraft?.phase === 'IN_PROGRESS' &&
    initialDraft.participationType === 'OFFICIAL'
      ? 'OFFICIAL'
      : lockedParticipationType;

  const hasRestoredAnswers = Boolean(
    initialDraft &&
      Object.values(initialDraft.selectedAnswers).some((val) => val !== null)
  );
  const [showRestoredBanner, setShowRestoredBanner] =
    useState<boolean>(hasRestoredAnswers);

  // Canlı başlangıç/bitiş saatleri (öğretmen erken başlatırsa anında güncellenir)
  const [liveStartsAt, setLiveStartsAt] = useState<string | null>(
    exam.starts_at ?? null
  );
  const [liveEndsAt, setLiveEndsAt] = useState<string | null>(
    exam.ends_at ?? null
  );

  /** Ödeve başka cihazda başlanmış: oradaki cevaplar burada yoktur */
  const [baskaCihaz, setBaskaCihaz] = useState<boolean>(false);

  // Önizlemede ara ekran atlanır; zamanlı sınavda erken girildiyse Bekleme Odası açılır
  const startsInWaitingRoom =
    !usesServerSession &&
    !isPreviewMode &&
    isLockedMode &&
    getExamScheduleState(exam).phase === 'UPCOMING';

  const [phase, setPhase] = useState<ExamPhase>(() => {
    if (pending) return 'SUBMITTING';
    if (usesServerSession) return 'CONNECTING';
    if (startsInWaitingRoom) return 'WAITING_ROOM';
    if (isPreviewMode) return 'IN_PROGRESS';
    if (initialDraft?.phase === 'IN_PROGRESS') return 'IN_PROGRESS';
    return 'START';
  });

  // Aynı sınava ikinci kez girilmesin: daha önceki teslim aranır. Sorgu
  // bitene kadar başlat düğmesi kapalı; sorgu başarısızsa sunucu korur.
  const [priorAttempt, setPriorAttempt] =
    useState<StudentCompletedAttempt | null>(null);
  const [priorChecked, setPriorChecked] = useState<boolean>(
    () => isPreviewMode || !profile?.id || pending !== null
  );

  useEffect(() => {
    if (priorChecked || !profile?.id) return;
    let cancelled = false;
    fetchStudentCompletedExams(profile.id)
      .then((attempts) => {
        if (cancelled) return;
        const found = attempts.find((a) => a.exam_id === exam.id) ?? null;
        if (!found) return;
        setPriorAttempt(found);
        clearExamDraft(draftKey);
        setPhase((p) =>
          p === 'START' ||
          p === 'WAITING_ROOM' ||
          p === 'IN_PROGRESS' ||
          p === 'CONNECTING'
            ? 'ALREADY_DONE'
            : p
        );
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setPriorChecked(true);
      });
    return () => {
      cancelled = true;
    };
    // Yalnızca açılışta bir kez
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [waitingRegistered, setWaitingRegistered] = useState<boolean>(false);
  const [waitingNowMs, setWaitingNowMs] = useState<number>(() => serverNow());

  const [fullName, setFullName] = useState<string>(
    initialDraft?.fullName || profile?.full_name || ''
  );
  const [classroom, setClassroom] = useState<string>(
    initialDraft?.classroom || profile?.classroom || 'Bireysel'
  );
  // Öğrencinin üye olduğu ve sınavın atandığı sınıfın adı; bulunursa şube buradan
  // gelir ve öğrenci değiştiremez (eskiden boş şube 8-A'ya düşüyordu).
  const [enrolledClassName, setEnrolledClassName] = useState<string | null>(
    null
  );

  useEffect(() => {
    if (isPreviewMode || !profile?.id) return;
    let cancelled = false;
    const assignedIds = new Set(exam.assigned_classroom_ids ?? []);
    fetchStudentClassrooms()
      .then((list) => {
        if (cancelled || list.length === 0) return;
        // Liste varsayılan sınıfla (resmî okul) başlar: sınav birden çok
        // sınıfına atanmışsa ya da hiçbirine atanmamışsa o sınıf sayılır
        const match =
          list.find((c) => assignedIds.has(c.classroom_id)) ??
          list.find((c) => c.varsayilan) ??
          (list.length === 1 ? list[0] : null);
        if (!match) return;
        setEnrolledClassName(match.name);
        setClassroom(match.name);
        // Kurum sınıftan gelir (öğrenci okul yazmaz)
        setSchoolName(match.school_name ?? '');
      })
      .catch(() => {
        /* sınıf okunamazsa öğrenci şubeyi elle seçer */
      });
    return () => {
      cancelled = true;
    };
  }, [isPreviewMode, profile?.id, exam.assigned_classroom_ids]);
  const [schoolName, setSchoolName] = useState<string>(
    initialDraft?.schoolName || profile?.school_name || ''
  );
  const [participationType, setParticipationType] = useState<ParticipationType>(
    isPreviewMode
      ? 'GUEST'
      : (effectiveLockedType ??
          initialDraft?.participationType ??
          'OFFICIAL')
  );

  const [currentIdx, setCurrentIdx] = useState<number>(() => {
    const idx = initialDraft?.currentIdx ?? 0;
    // Oturumda sorular sonradan gelir; sıra o zaman sınırlanır
    if (sortedQuestions.length === 0) return usesServerSession ? Math.max(0, idx) : 0;
    return Math.min(Math.max(0, idx), sortedQuestions.length - 1);
  });
  const [selectedAnswers, setSelectedAnswers] = useState<
    Record<string, OptionChoice>
  >(() => initialDraft?.selectedAnswers ?? {});
  const [changeCounts, setChangeCounts] = useState<Record<string, number>>(
    () => initialDraft?.changeCounts ?? {}
  );
  const [timeSpentMap, setTimeSpentMap] = useState<Record<string, number>>(
    () => initialDraft?.timeSpentMap ?? {}
  );
  const [flaggedIds, setFlaggedIds] = useState<Set<string>>(
    () => new Set(initialDraft?.flaggedIds ?? [])
  );
  const [drawingsByQuestion, setDrawingsByQuestion] = useState<
    Record<string, DrawingStroke[]>
  >({});

  const [sending, setSending] = useState<boolean>(true);
  const [sendError, setSendError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState<number>(0);
  const [rankingState, setRankingState] = useState<RankingState>('WAITING');
  const [deadlineMs, setDeadlineMs] = useState<number | null>(
    () => initialDraft?.deadlineMs ?? null
  );
  const [remainingMs, setRemainingMs] = useState<number | null>(null);
  const [startedAtMs, setStartedAtMs] = useState<number | null>(
    () => initialDraft?.startedAtMs ?? null
  );
  const [confirmFinishOpen, setConfirmFinishOpen] = useState<boolean>(false);
  const [completedRecord, setCompletedRecord] = useState<{
    student: Student;
    answers: StudentAnswer[];
  } | null>(null);

  const currentQuestion = sortedQuestions[currentIdx];
  const currentQuestionIdRef = useRef<string | undefined>(currentQuestion?.id);
  currentQuestionIdRef.current = currentQuestion?.id;

  // Aktif sorunun dersi paletin en üstünde ayrı renkte gösterilir; ders
  // değişince palet kaydırması başa alınır ki o blok görünür olsun.
  const activeGroup = useMemo(
    () =>
      paletteGroups.find((g) => g.items.some(({ idx }) => idx === currentIdx)) ??
      null,
    [paletteGroups, currentIdx]
  );
  const paletteScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    paletteScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [activeGroup]);

  const autoSubmittedRef = useRef<boolean>(false);
  const finishExamRef = useRef<(isAuto: boolean) => void>(() => {});
  const sonTeslimRef = useRef<() => void>(() => {});
  const finishedRef = useRef<boolean>(pending !== null);
  const firstSendDelayRef = useRef<number>(0);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const onRefreshResultsRef = useRef(onRefreshResults);
  onRefreshResultsRef.current = onRefreshResults;

  // Ekran kapanırken/arka plana düşerken en güncel state'i kaydetmek için ref
  const latestDraftRef = useRef<ExamDraftSnapshot>({
    phase,
    currentIdx,
    selectedAnswers,
    changeCounts,
    timeSpentMap,
    flaggedIds: Array.from(flaggedIds),
    questionCount: sortedQuestions.length,
    deadlineMs,
    startedAtMs,
    fullName,
    classroom,
    schoolName,
    participationType,
    savedAt: Date.now(),
  });

  latestDraftRef.current = {
    phase,
    currentIdx,
    selectedAnswers,
    changeCounts,
    timeSpentMap,
    flaggedIds: Array.from(flaggedIds),
    questionCount: sortedQuestions.length,
    deadlineMs,
    startedAtMs,
    fullName,
    classroom,
    schoolName,
    participationType,
    savedAt: Date.now(),
  };

  // Cevaplar veya soru sırası değiştikçe anında localStorage'a yaz
  useEffect(() => {
    if (phase !== 'IN_PROGRESS') return;
    saveExamDraft(draftKey, latestDraftRef.current);
  }, [
    draftKey,
    phase,
    currentIdx,
    selectedAnswers,
    changeCounts,
    flaggedIds,
    deadlineMs,
    startedAtMs,
    fullName,
    classroom,
    schoolName,
    participationType,
  ]);

  // Ekran kilidi, sekme değişimi veya sayfa kapanışında son sürelerle birlikte zorla kaydet
  useEffect(() => {
    const flushDraft = () => {
      if (latestDraftRef.current.phase !== 'IN_PROGRESS') return;
      saveExamDraft(draftKey, {
        ...latestDraftRef.current,
        savedAt: Date.now(),
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushDraft();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', flushDraft);
    window.addEventListener('beforeunload', flushDraft);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', flushDraft);
      window.removeEventListener('beforeunload', flushDraft);
    };
  }, [draftKey]);

  // Önizleme karnesi için ana dataset'i bozmadan yalnızca bellekte geçici veri birleştir
  const reportDataset = useMemo<ExamDataset>(() => {
    if (!isPreviewMode || !completedRecord) return dataset;
    return {
      ...dataset,
      students: [...dataset.students, completedRecord.student],
      answers: [...dataset.answers, ...completedRecord.answers],
    };
  }, [isPreviewMode, completedRecord, dataset]);

  useEffect(() => {
    // Oturumda katılım türünü sunucu belirler (aşağıdaki açılış ve başlatma)
    if (usesServerSession) return;
    if (isPreviewMode) {
      setParticipationType('GUEST');
    } else if (effectiveLockedType) {
      setParticipationType(effectiveLockedType);
    }
  }, [usesServerSession, isPreviewMode, effectiveLockedType]);

  // Sınav ekranı açılınca sunucu saati tazelenir (son ölçüm yeniyse istek atılmaz)
  useEffect(() => {
    if (!isPreviewMode) void syncServerClock();
  }, [isPreviewMode]);

  // =========================================================================
  // SUNUCU OTURUMU: AÇILIŞ, BAŞLATMA, BEKLEME ODASI, SİNYAL
  // =========================================================================

  // Sunucunun bildirdiği sınav saatini ekrana işler (öğretmen saati
  // değiştirdiyse ya da "Şimdi Başlat" dediyse burada güncellenir).
  const applySessionSchedule = (st: ExamSessionState) => {
    setLiveStartsAt(st.startsAt);
    setLiveEndsAt(st.endsAt);
  };

  const startingRef = useRef<boolean>(false);
  const startFailuresRef = useRef<number>(0);
  const nextStartAttemptRef = useRef<number>(0);
  const waitingStartTimerRef = useRef<number | undefined>(undefined);
  const unmountedRef = useRef<boolean>(false);
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      window.clearTimeout(waitingStartTimerRef.current);
    };
  }, []);

  // Sınavı sunucuda başlatır ya da başlamış oturuma döner. Sorular, bitiş
  // saati ve katılım türü yanıtta gelir; saat gelmediyse bekleme odası açılır.
  // devam: oturum daha önce başlamıştı (sayfa yenilendi, telefon kapandı)
  const beginServerSession = async (devam = false): Promise<void> => {
    if (startingRef.current || unmountedRef.current) return;
    startingRef.current = true;
    setStartingSession(true);
    try {
      const st = await startExamSession(exam.id);
      if (unmountedRef.current) return;
      startFailuresRef.current = 0;
      setSessionError(null);
      setSession(st);
      applySessionSchedule(st);

      if (st.status === 'BASLADI' && st.questions && st.deadlineAt && st.startedAt) {
        const serverStartedMs = new Date(st.startedAt).getTime();
        // Bu cihazdaki taslak başka bir denemeden kaldıysa (ör. bu sürümden
        // önce) cevapları bu oturuma taşınmaz.
        const draftStarted = initialDraft?.startedAtMs ?? null;
        const taslakBuOturumun =
          draftStarted !== null &&
          Math.abs(draftStarted - serverStartedMs) <= 5_000;
        setBaskaCihaz(odev && devam && !taslakBuOturumun);
        if (initialDraft && !taslakBuOturumun) {
          setSelectedAnswers({});
          setChangeCounts({});
          setTimeSpentMap({});
          setFlaggedIds(new Set());
          setCurrentIdx(0);
          setShowRestoredBanner(false);
        } else {
          const last = Math.max(0, st.questions.length - 1);
          setCurrentIdx((i) => Math.min(Math.max(0, i), last));
        }
        setPaperQuestions(st.questions);
        setStartedAtMs(serverStartedMs);
        setDeadlineMs(new Date(st.deadlineAt).getTime());
        if (st.participationType) setParticipationType(st.participationType);
        setPhase('IN_PROGRESS');
        return;
      }
      if (st.status === 'BEKLIYOR') {
        setPhase('WAITING_ROOM');
        return;
      }
      if (st.status === 'TESLIM_EDILDI') {
        clearExamDraft(draftKey);
        setPhase('ALREADY_DONE');
        return;
      }
      setClosedReason(st.reason ?? 'Bu sınava şu an girilemez.');
      setPhase('CLOSED');
    } catch (err) {
      if (unmountedRef.current) return;
      startFailuresRef.current += 1;
      nextStartAttemptRef.current =
        Date.now() + Math.min(15_000, 1_000 * 2 ** startFailuresRef.current);
      setSessionError(describeSubmitError(err));
    } finally {
      startingRef.current = false;
      if (!unmountedRef.current) setStartingSession(false);
    }
  };

  // Açılış: öğrencinin sunucudaki durumu sorulur (soru gelmez)
  useEffect(() => {
    if (phase !== 'CONNECTING') return;
    let cancelled = false;
    openExamSession(exam.id)
      .then(async (st) => {
        if (cancelled) return;
        setSession(st);
        applySessionSchedule(st);
        if (st.participationType) setParticipationType(st.participationType);
        switch (st.status) {
          case 'TESLIM_EDILDI':
            clearExamDraft(draftKey);
            setPhase('ALREADY_DONE');
            return;
          case 'BASLADI':
            // Sayfa yenilendi ya da telefon kapandı: kaldığı yerden devam
            await beginServerSession(true);
            return;
          case 'BEKLIYOR':
            setWaitingRegistered(true);
            setPhase('WAITING_ROOM');
            return;
          case 'ACIK':
            setPhase('START');
            return;
          default:
            setClosedReason(st.reason ?? 'Bu sınava şu an girilemez.');
            setPhase('CLOSED');
        }
      })
      .catch((err) => {
        if (!cancelled) setSessionError(describeSubmitError(err));
      });
    return () => {
      cancelled = true;
    };
    // beginServerSession her çizimde yenilenir; açılış yalnızca faza bağlı
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, connectNonce, exam.id]);

  // Bekleme odası: sunucuya aralıklı yoklama (öğretmen "burada" görür) ve
  // öğretmenin "Şimdi Başlat" komutunu anında yakalayan dinleyici
  useEffect(() => {
    if (phase !== 'WAITING_ROOM') return;

    let cancelled = false;

    const clockId = window.setInterval(() => {
      setWaitingNowMs(serverNow());
    }, 1000);

    const applyUpdatedSchedule = (
      nextStarts: string | null,
      nextEnds: string | null
    ) => {
      if (cancelled) return;
      setLiveStartsAt(nextStarts);
      setLiveEndsAt(nextEnds);
    };

    let pollId: number | undefined;
    const schedulePoll = () => {
      pollId = window.setTimeout(
        poll,
        WAITING_POLL_MS * (0.8 + Math.random() * 0.4)
      );
    };
    const poll = async () => {
      try {
        if (usesServerSession) {
          const st = await openExamSession(exam.id);
          if (cancelled) return;
          setWaitingRegistered(true);
          applyUpdatedSchedule(st.startsAt, st.endsAt);
          if (st.status === 'TESLIM_EDILDI') {
            setPhase('ALREADY_DONE');
            return;
          }
          if (st.status === 'KAPALI') {
            setClosedReason(st.reason ?? 'Bu sınava şu an girilemez.');
            setPhase('CLOSED');
            return;
          }
        } else {
          const latest = await fetchExamSchedule(exam.id);
          if (cancelled) return;
          if (latest) {
            setWaitingRegistered(true);
            applyUpdatedSchedule(latest.starts_at, latest.ends_at);
          }
        }
      } catch {
        // Bir sonraki yoklamada yeniden denenir
      }
      if (!cancelled) schedulePoll();
    };
    schedulePoll();

    const channel = supabase
      ? supabase
          .channel(`exam-start-${exam.id}`)
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'exams',
              filter: `id=eq.${exam.id}`,
            },
            (payload) => {
              const row = payload.new as {
                starts_at?: string | null;
                ends_at?: string | null;
              };
              applyUpdatedSchedule(
                row.starts_at ?? null,
                row.ends_at ?? null
              );
            }
          )
          .subscribe()
      : null;

    return () => {
      cancelled = true;
      window.clearInterval(clockId);
      window.clearTimeout(pollId);
      if (channel && supabase) {
        supabase.removeChannel(channel);
      }
    };
  }, [phase, exam.id, usesServerSession]);

  // Bekleme odasında geri sayım 00:00'a ulaşınca sınav açılır. Oturumda
  // sorular sunucudan istenir; sunucu "henüz değil" derse saat güncellenir ve
  // bir sonraki saniyede yeniden denenir.
  useEffect(() => {
    if (phase !== 'WAITING_ROOM') return;
    const sched = getExamScheduleState(
      { starts_at: liveStartsAt, ends_at: liveEndsAt },
      waitingNowMs
    );
    if (sched.phase !== 'LIVE' && sched.phase !== 'ALWAYS_OPEN') return;
    // Ödev açılınca kendiliğinden başlamaz, öğrenci kendisi başlatır
    if (odev) {
      setPhase('START');
      return;
    }
    if (!usesServerSession) {
      setPhase('IN_PROGRESS');
      return;
    }
    if (startingRef.current || waitingStartTimerRef.current !== undefined) return;
    if (Date.now() < nextStartAttemptRef.current) return;
    waitingStartTimerRef.current = window.setTimeout(() => {
      waitingStartTimerRef.current = undefined;
      void beginServerSession();
    }, Math.random() * START_SPREAD_MS);
    // beginServerSession her çizimde yenilenir; tetik saate bağlı
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, liveStartsAt, liveEndsAt, waitingNowMs, usesServerSession, odev]);

  // Ödevin başlama ekranında son teslime kalan süre güncel kalsın
  useEffect(() => {
    if (phase !== 'START' || !odev) return;
    const guncelle = () => setWaitingNowMs(serverNow());
    const ilk = window.setTimeout(guncelle, 0);
    const id = window.setInterval(guncelle, 10_000);
    return () => {
      window.clearTimeout(ilk);
      window.clearInterval(id);
    };
  }, [phase, odev]);

  // Sınav sırasında 30 sn'de bir sunucuya sinyal: öğretmen yoklamada kimin
  // çözdüğünü, kimin bağlantısının koptuğunu ve kaç soru cevaplandığını görür.
  const answeredCountRef = useRef<number>(0);
  useEffect(() => {
    answeredCountRef.current = Object.values(selectedAnswers).filter(Boolean).length;
  }, [selectedAnswers]);

  useEffect(() => {
    if (phase !== 'IN_PROGRESS' || !usesServerSession) return;

    let cancelled = false;
    let inFlight = false;
    let timer: number | undefined;

    const beat = async () => {
      if (inFlight || cancelled) return;
      inFlight = true;
      try {
        const res = await sendExamHeartbeat(exam.id, answeredCountRef.current);
        if (!cancelled && res.deadlineAt) {
          const next = new Date(res.deadlineAt).getTime();
          setDeadlineMs((prev) => (prev === next ? prev : next));
          // Öğretmen son teslimi değiştirdiyse ekrandaki tarih de değişir
          if (odev) setLiveEndsAt(res.deadlineAt);
        }
      } catch {
        // Bağlantı yoksa bir sonraki sinyalde yeniden denenir
      } finally {
        inFlight = false;
      }
      if (!cancelled) {
        window.clearTimeout(timer);
        timer = window.setTimeout(
          beat,
          HEARTBEAT_MS * (0.8 + Math.random() * 0.4)
        );
      }
    };

    timer = window.setTimeout(beat, 2_000 + Math.random() * 3_000);

    // Telefon kilitten açılınca hemen bildir
    const onVisible = () => {
      if (document.visibilityState === 'visible') void beat();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [phase, usesServerSession, exam.id, odev]);

  // Ödevde öğrencinin ekrana son dokunduğu an; ara verdiği anlaşılsın diye
  const sonDokunusRef = useRef<number>(0);
  useEffect(() => {
    if (phase !== 'IN_PROGRESS' || !odev) return;
    const dokundu = () => {
      sonDokunusRef.current = Date.now();
    };
    dokundu();
    const olaylar = ['pointerdown', 'keydown', 'scroll'] as const;
    olaylar.forEach((ad) => window.addEventListener(ad, dokundu, true));
    return () =>
      olaylar.forEach((ad) => window.removeEventListener(ad, dokundu, true));
  }, [phase, odev]);

  // Sınav aktifken her saniye aktif sorunun süre sayacını 1 artır
  useEffect(() => {
    if (phase !== 'IN_PROGRESS') return;

    const timer = window.setInterval(() => {
      const qId = currentQuestionIdRef.current;
      if (!qId) return;
      // Ödeve verilen ara, sorunun çözme süresine yazılmaz
      if (
        odev &&
        (document.visibilityState === 'hidden' ||
          Date.now() - sonDokunusRef.current > ODEV_ARA_MS)
      ) {
        return;
      }
      setTimeSpentMap((prev) => ({
        ...prev,
        [qId]: (prev[qId] ?? 0) + 1,
      }));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [phase, odev]);

  // Ödeve ara: cevaplar bu cihazda kalır, öğretmen kaç soru yapıldığını görür
  const handleAraVer = () => {
    saveExamDraft(draftKey, { ...latestDraftRef.current, savedAt: Date.now() });
    void sendExamHeartbeat(exam.id, answeredCountRef.current).catch(
      () => undefined
    );
    onBackToLobby?.();
  };

  // Oturum kaydı sunucuda kalır; öğretmen öğrencinin ayrıldığını, ekranından
  // sinyal gelmeyince görür.
  const handleLeaveWaitingRoom = () => {
    window.clearTimeout(waitingStartTimerRef.current);
    waitingStartTimerRef.current = undefined;
    onBackToLobby?.();
  };

  // Lobide, sınava girmeden önce görünen soru sayısı
  const questionCount = usesServerSession
    ? (paperQuestions?.length ?? session?.questionCount ?? 0)
    : sortedQuestions.length;

  const handleStartExam = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || questionCount === 0) return;
    if (!priorChecked || priorAttempt) return;

    if (usesServerSession) {
      void beginServerSession();
      return;
    }

    if (
      isLockedMode &&
      getExamScheduleState({ starts_at: liveStartsAt, ends_at: liveEndsAt })
        .phase === 'UPCOMING'
    ) {
      setPhase('WAITING_ROOM');
      return;
    }

    setPhase('IN_PROGRESS');
  };

  const handleSelectOption = (questionId: string, option: ValidOption) => {
    setSelectedAnswers((prev) => {
      const previousChoice = prev[questionId] ?? null;

      if (previousChoice === option) {
        return { ...prev, [questionId]: null };
      }

      if (previousChoice !== null && previousChoice !== option) {
        setChangeCounts((cPrev) => ({
          ...cPrev,
          [questionId]: (cPrev[questionId] ?? 0) + 1,
        }));
      }

      return { ...prev, [questionId]: option };
    });
  };

  const handleToggleFlag = (questionId: string) => {
    setFlaggedIds((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) next.delete(questionId);
      else next.add(questionId);
      return next;
    });
  };

  const handleFinishExam = (isAuto = false) => {
    if (finishedRef.current) return;
    finishedRef.current = true;

    // Oturumda tür sunucudan gelir; teslimde de sunucu yeniden karar verir
    const effectiveParticipation: ParticipationType = isPreviewMode
      ? 'GUEST'
      : usesServerSession
        ? participationType
        : (effectiveLockedType ??
          (allowGuests ? participationType : 'OFFICIAL'));

    const newStudent: Student = {
      id: isPreviewMode ? `preview-${Date.now()}` : createStudentRecordId(),
      full_name: isPreviewMode
        ? `${fullName.trim() || profile?.full_name || 'Öğretmen'} (Önizleme)`
        : fullName.trim() || profile?.full_name || 'Öğrenci',
      classroom,
      participation_type: effectiveParticipation,
      school_name: schoolName.trim() || null,
    };

    const finalAnswers: StudentAnswer[] = sortedQuestions.map((q) => ({
      exam_id: exam.id,
      student_id: newStudent.id,
      question_id: q.id,
      selected_option: selectedAnswers[q.id] ?? null,
      time_spent_seconds: timeSpentMap[q.id] ?? 0,
      change_count: changeCounts[q.id] ?? 0,
    }));

    // Önizleme modunda veritabanına ve canlı analiz verisine hiçbir kayıt yazılmaz
    if (isPreviewMode) {
      clearExamDraft(draftKey);
      setCompletedRecord({ student: newStudent, answers: finalAnswers });
      setPhase('FINISHED');
      return;
    }

    const submission: PendingSubmission = {
      examId: exam.id,
      examTitle: exam.title,
      userId: profile?.id ?? null,
      student: newStudent,
      answers: finalAnswers,
      savedAt: Date.now(),
    };
    // Taslak ancak cevaplar kalıcı kuyruğa yazıldıysa silinir
    if (savePendingSubmission(submission)) clearExamDraft(draftKey);

    firstSendDelayRef.current = isAuto
      ? Math.random() * AUTO_SUBMIT_SPREAD_MS
      : 0;
    setSending(true);
    setSendError(null);
    setPending(submission);
    setPhase('SUBMITTING');
  };

  finishExamRef.current = handleFinishExam;

  // Son teslim gelince ekrandaki cevaplar kendiliğinden teslim edilir. Önce
  // sunucuya sorulur: telefon uyurken öğretmen son teslimi uzatmış olabilir.
  const handleSonTeslim = async () => {
    const teslimMs = deadlineMs ?? serverNow();
    try {
      const { deadlineAt } = await Promise.race([
        sendExamHeartbeat(exam.id, answeredCountRef.current),
        new Promise<never>((_, reject) => {
          window.setTimeout(() => reject(new Error('zaman aşımı')), ODEV_SORMA_MS);
        }),
      ]);
      if (unmountedRef.current) return;
      if (deadlineAt) {
        setLiveEndsAt(deadlineAt);
        const yeniMs = new Date(deadlineAt).getTime();
        if (yeniMs > serverNow()) {
          setDeadlineMs(yeniMs);
          return;
        }
      }
    } catch {
      // Bağlantı yoksa bilinen son teslim geçerlidir
    }
    if (unmountedRef.current || finishedRef.current) return;
    // Geç kalan cevap resmi sayılmaz, boş kâğıt da gönderilmez. Cevaplar bu
    // cihazda kalır; öğretmen son teslimi uzatırsa öğrenci devam eder.
    if (
      answeredCountRef.current > 0 &&
      serverNow() - teslimMs < ODEV_GEC_TESLIM_MS
    ) {
      finishExamRef.current(true);
    } else {
      setPhase('CLOSED');
    }
  };
  // Sayaç her zaman son çizimdeki cevaplarla teslim etsin
  useEffect(() => {
    sonTeslimRef.current = () => void handleSonTeslim();
  });

  // Sınav süresinin %30'u dolmadan öğrenci sınavı elle bitiremez (önizlemede
  // ve süre dolunca otomatik teslimde kural yok). Sınav penceresi daha erken
  // kapanıyorsa kilit en geç o ana kadar sürer. Ödevin süresi olmadığı için
  // kilidi de yoktur.
  const minFinishElapsedMs = Math.round(
    (exam.duration_minutes ?? 40) * 60 * 1000 * MIN_FINISH_RATIO
  );
  const finishLockLeftMs =
    !isPreviewMode &&
    !odev &&
    startedAtMs !== null &&
    deadlineMs !== null &&
    remainingMs !== null
      ? Math.max(
          0,
          Math.min(startedAtMs + minFinishElapsedMs, deadlineMs) -
            (deadlineMs - remainingMs)
        )
      : 0;
  const finishLocked = finishLockLeftMs > 0;

  // Elle bitirme: önce süre kilidi, sonra onay penceresi
  const requestFinishExam = () => {
    if (finishLocked) return;
    setConfirmFinishOpen(true);
  };

  // Sunucu onaylayana kadar aynı kayıt kimliğiyle artan aralıklarla gönder
  useEffect(() => {
    if (phase !== 'SUBMITTING' || !pending) return;

    let cancelled = false;
    let timer: number | undefined;

    const send = async (attempt: number) => {
      setSending(true);
      try {
        await onCompleteRef.current(pending.student, pending.answers);
      } catch (err) {
        if (cancelled) return;
        setSendError(describeSubmitError(err));
        setSending(false);
        timer = window.setTimeout(
          () => void send(attempt + 1),
          submitRetryDelay(attempt)
        );
        return;
      }

      clearPendingSubmission(pending.userId, pending.examId);
      clearExamDraft(draftKey);
      if (cancelled) return;
      setCompletedRecord({
        student: pending.student,
        answers: pending.answers,
      });
      setRankingState('WAITING');
      setPhase('FINISHED');
    };

    timer = window.setTimeout(() => void send(0), firstSendDelayRef.current);
    firstSendDelayRef.current = 0;

    const retryNow = () => setRetryNonce((n) => n + 1);
    const warnBeforeLeave = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('online', retryNow);
    window.addEventListener('beforeunload', warnBeforeLeave);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener('online', retryNow);
      window.removeEventListener('beforeunload', warnBeforeLeave);
    };
  }, [phase, pending, retryNonce, draftKey]);

  const refreshRanking = async () => {
    setRankingState('LOADING');
    try {
      await onRefreshResultsRef.current?.();
      setRankingState('READY');
    } catch {
      setRankingState('ERROR');
    }
  };

  // Cevaplar kapalıyken tazelemeyi ResultsPendingCard yürütür
  const answersHidden = !isPreviewMode && dataset.answers_revealed === false;

  const checkHiddenResults = async (): Promise<number | null> => {
    const wait = (await onRefreshResultsRef.current?.()) ?? null;
    if (wait === null) setRankingState('READY');
    return wait;
  };

  // Sıralama, teslim yoğunluğu geçsin diye rastgele bir gecikmeyle çekilir
  useEffect(() => {
    if (
      phase !== 'FINISHED' ||
      isPreviewMode ||
      answersHidden ||
      rankingState !== 'WAITING'
    ) {
      return;
    }
    const id = window.setTimeout(
      () => void refreshRanking(),
      RANKING_DELAY_MIN_MS + Math.random() * RANKING_DELAY_SPREAD_MS
    );
    return () => window.clearTimeout(id);
  }, [phase, isPreviewMode, answersHidden, rankingState]);

  // Sınav içi geri sayım ve bitiş saatinde otomatik teslim (Önizleme modunda çalışmaz)
  useEffect(() => {
    if (phase !== 'IN_PROGRESS' || isPreviewMode) {
      setRemainingMs(null);
      return;
    }

    autoSubmittedRef.current = false;
    const baseDeadline =
      deadlineMs ?? serverNow() + (exam.duration_minutes ?? 40) * 60 * 1000;
    const scheduleEndMs = liveEndsAt ? new Date(liveEndsAt).getTime() : null;

    // Oturumda bitiş saati sunucudadır (resmi katılımda sınavın bitişini
    // zaten aşmaz); cihazda yeniden hesaplanmaz.
    const effectiveDeadline =
      !usesServerSession &&
      scheduleEndMs &&
      scheduleEndMs > serverNow() &&
      participationType === 'OFFICIAL'
        ? Math.min(baseDeadline, scheduleEndMs)
        : baseDeadline;

    if (deadlineMs !== effectiveDeadline) {
      setDeadlineMs(effectiveDeadline);
    }

    const tick = () => {
      setStartedAtMs((s) => s ?? serverNow());
      const left = Math.max(0, effectiveDeadline - serverNow());
      setRemainingMs(left);
      if (left === 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        if (odev) sonTeslimRef.current();
        else finishExamRef.current(true);
      }
    };

    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [
    phase,
    isPreviewMode,
    usesServerSession,
    deadlineMs,
    exam.duration_minutes,
    liveEndsAt,
    participationType,
    odev,
  ]);

  const handleRetake = () => {
    clearExamDraft(draftKey);
    if (!isStaff && onBackToLobby) {
      onBackToLobby();
      return;
    }
    setCurrentIdx(0);
    setSelectedAnswers({});
    setChangeCounts({});
    setTimeSpentMap({});
    setFlaggedIds(new Set());
    setDrawingsByQuestion({});
    setDeadlineMs(null);
    setShowRestoredBanner(false);
    setCompletedRecord(null);
    setPending(null);
    finishedRef.current = false;
    setPhase(isPreviewMode ? 'IN_PROGRESS' : 'START');
  };

  // =========================================================================
  // OTURUM SORULUYOR / SINAVA GİRİLEMEZ
  // =========================================================================
  if (phase === 'CONNECTING' || phase === 'CLOSED') {
    const closed = phase === 'CLOSED';
    const odevBitti =
      odev &&
      getExamScheduleState({
        starts_at: liveStartsAt,
        // Başlatma reddedilince sunucu saatleri göndermez
        ends_at: liveEndsAt ?? exam.ends_at,
      }).phase === 'ENDED';
    return (
      <div className="max-w-xl mx-auto p-6 md:p-10">
        <div
          role="status"
          className="bg-white rounded-2xl border border-slate-200 shadow-sm p-8 text-center space-y-4"
        >
          <h2 className="text-lg font-black text-slate-900">{exam.title}</h2>
          {closed ? (
            <p className="text-sm font-semibold text-rose-700">
              {!odevBitti
                ? (closedReason ?? `Bu ${soz.ada} şu an girilemez.`)
                : Object.values(selectedAnswers).some(Boolean)
                  ? 'Bu ödevin son teslimi geçti, cevapların teslim edilmedi. Cevapların bu cihazda duruyor: öğretmenin son teslimi uzatırsa kaldığın yerden devam edebilirsin.'
                  : 'Bu ödevin son teslimi geçti.'}
            </p>
          ) : sessionError || startingSession ? (
            <>
              <p className="text-sm text-slate-600">
                {startingSession
                  ? `${soz.Adin} açılıyor...`
                  : `${soz.Ad} bilgileri alınamadı.`}
              </p>
              {sessionError && !startingSession && (
                <>
                  <p className="text-xs font-semibold text-rose-700">
                    Sebep: {sessionError}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSessionError(null);
                      setConnectNonce((n) => n + 1);
                    }}
                    className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-extrabold cursor-pointer"
                  >
                    Tekrar dene
                  </button>
                </>
              )}
            </>
          ) : (
            <p className="text-sm text-slate-600">{soz.Ad} bilgileri alınıyor...</p>
          )}
          {onBackToLobby && (
            <div>
              <button
                type="button"
                onClick={onBackToLobby}
                className="px-5 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-sm font-bold cursor-pointer hover:border-indigo-300"
              >
                ← Lobiye Dön
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // FAZ 0: CANLI BEKLEME ODASI (SORULAR KİLİTLİ, GERİ SAYIM AKTİF)
  // =========================================================================
  if (phase === 'WAITING_ROOM') {
    const sched = getExamScheduleState(
      { starts_at: liveStartsAt, ends_at: liveEndsAt },
      waitingNowMs
    );
    if (odev) {
      return (
        <div className="max-w-xl mx-auto p-6 md:p-10">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-8 text-center space-y-4">
            <h1 className="text-lg font-black text-slate-900">{exam.title}</h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Bu ödev henüz açılmadı.
              {liveStartsAt && (
                <>
                  <br />
                  Açılış: <strong>{gunVeSaat(liveStartsAt)}</strong>
                </>
              )}
            </p>
            {onBackToLobby && (
              <button
                type="button"
                onClick={handleLeaveWaitingRoom}
                className="px-5 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-sm font-bold cursor-pointer hover:border-indigo-300"
              >
                ← Lobiye Dön
              </button>
            )}
          </div>
        </div>
      );
    }
    const windowText = formatScheduleWindow(liveStartsAt, liveEndsAt);
    const opening = sched.phase === 'LIVE' || sched.phase === 'ALWAYS_OPEN';

    return (
      <div className="max-w-xl mx-auto p-6 md:p-10 space-y-5">
        <div className="bg-white rounded-3xl shadow-xl border border-slate-200 overflow-hidden">
          <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white p-8 text-center space-y-4">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-xs font-extrabold">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              {waitingRegistered
                ? 'Bekleme Odasındasın — Öğretmenine Bildirildi'
                : 'Bekleme Odasına Bağlanılıyor...'}
            </div>

            <h1 className="text-2xl font-extrabold leading-snug">
              {exam.title}
            </h1>

            {windowText && (
              <p className="text-xs font-semibold text-indigo-200">
                Planlanan Oturum: {windowText}
              </p>
            )}

            <div className="py-5 px-6 rounded-2xl bg-slate-950/60 border border-slate-700/80 inline-block min-w-[240px]">
              <span className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1">
                Başlamasına Kalan Süre
              </span>
              <span className="font-mono text-4xl sm:text-5xl font-black tracking-wider text-amber-300">
                {formatCountdown(sched.msUntilStart)}
              </span>
            </div>

            {usesServerSession && opening && (
              <p role="status" className="text-xs font-bold text-emerald-200">
                {sessionError
                  ? `Sorular alınamadı (${sessionError}). Yeniden deneniyor...`
                  : 'Sorular yükleniyor...'}
              </p>
            )}
          </div>

          <div className="p-7 space-y-5 text-center">
            <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-100 text-xs text-indigo-950 space-y-1.5 leading-relaxed">
              <p className="font-extrabold">
                🔒 Sorular sınav başladığında otomatik açılacaktır.
              </p>
              <p className="text-indigo-800">
                Sayfayı kapatmadan burada bekle. Süre dolduğunda veya öğretmenin
                sınıf tamamlandığı için sınavı{' '}
                <strong>erken başlattığında</strong> 1. soru anında ekranına
                gelecektir.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-slate-600 font-semibold">
              <span className="px-3 py-1 rounded-lg bg-slate-100">
                Katılımcı: <strong>{fullName || profile?.full_name}</strong>
              </span>
              <span className="px-3 py-1 rounded-lg bg-slate-100">
                {questionCount} Soru • {exam.duration_minutes ?? 40} dk
              </span>
            </div>

            {onBackToLobby && (
              <button
                type="button"
                onClick={handleLeaveWaitingRoom}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-600 cursor-pointer"
              >
                ← Bekleme Odasından Ayrıl
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'ALREADY_DONE') {
    return (
      <div className="max-w-xl mx-auto p-6 md:p-10">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-8 text-center space-y-4">
          <div className="text-4xl">✅</div>
          <h2 className="text-lg font-black text-slate-900">
            Bu {soz.adi} zaten tamamladın
          </h2>
          <p className="text-sm text-slate-600">
            {odev ? (
              <>
                {exam.title}: cevapların teslim edildi. Her ödev bir kez yapılır;
                sonuçlarını son teslimden sonra karnende görebilirsin.
              </>
            ) : (
              <>
                {exam.title} sınavına daha önce katıldın. Her sınava bir kez
                girilebilir; sonuçlarını karnende görebilirsin.
              </>
            )}
          </p>
          <div className="flex flex-col sm:flex-row gap-2 justify-center pt-2">
            {priorAttempt && onViewCompletedReport && (
              <button
                type="button"
                onClick={() => onViewCompletedReport(priorAttempt.student_id)}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold cursor-pointer"
              >
                Karneni Gör →
              </button>
            )}
            {onBackToLobby && (
              <button
                type="button"
                onClick={onBackToLobby}
                className="px-5 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-sm font-bold cursor-pointer hover:border-indigo-300"
              >
                ← Lobiye Dön
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // FAZ 1: SINAV GİRİŞ EKRANI (YALNIZCA GERÇEK ÖĞRENCİ / SERBEST MOD)
  // =========================================================================
  if (phase === 'START') {
    const teslimeKalanMs = liveEndsAt
      ? new Date(liveEndsAt).getTime() - waitingNowMs
      : null;
    return (
      <div className="max-w-xl mx-auto p-6 md:p-10 space-y-4">
        {onBackToLobby && (
          <button
            type="button"
            onClick={onBackToLobby}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-indigo-700 cursor-pointer"
          >
            ← Öğrenci Lobisine Dön
          </button>
        )}

        <div className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
          <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white p-7 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 text-xs font-bold uppercase tracking-wider">
                {odev
                  ? 'Ödev'
                  : exam.exam_scope === 'CLASSROOM'
                    ? 'Kurum / Sınıf Denemesi'
                    : 'Türkiye Geneli Deneme'}
              </span>
              {exam.exam_code && (
                <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-indigo-200">
                  {exam.exam_code}
                </span>
              )}
            </div>
            <h1 className="text-2xl font-extrabold">{exam.title}</h1>
            <p className="text-xs text-slate-300">
              {questionCount} Soru •{' '}
              {odev ? '' : `${exam.duration_minutes ?? 40} dk • `}
              Yanlış Götürme: {exam.wrong_penalty_ratio}
            </p>
          </div>

          <form onSubmit={handleStartExam} className="p-7 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-1">
                  Ad Soyad
                </label>
                <input
                  type="text"
                  required
                  placeholder="Örn: Ali Yılmaz"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="student-classroom"
                  className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-1"
                >
                  {enrolledClassName ? 'Sınıfın' : 'Şube / Seviye'}
                </label>
                {enrolledClassName ? (
                  <p
                    id="student-classroom"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-bold text-slate-900"
                  >
                    {enrolledClassName}
                  </p>
                ) : (
                <select
                  id="student-classroom"
                  value={classroom}
                  onChange={(e) => setClassroom(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="5-A">5-A Şubesi</option>
                  <option value="5-B">5-B Şubesi</option>
                  <option value="5-C">5-C Şubesi</option>
                  <option value="5-D">5-D Şubesi</option>
                  <option value="6-A">6-A Şubesi</option>
                  <option value="7-A">7-A Şubesi</option>
                  <option value="8-A">8-A Şubesi</option>
                  <option value="8-B">8-B Şubesi</option>
                  <option value="8-C">8-C Şubesi</option>
                  <option value="Bireysel">Bireysel / YKS</option>
                </select>
                )}
              </div>
            </div>

            {odev && liveEndsAt ? (
              <div className="p-4 rounded-xl border border-violet-200 bg-violet-50 text-sm text-violet-950 space-y-2 leading-relaxed">
                <p className="font-extrabold">
                  Son teslim: {gunVeSaat(liveEndsAt)}
                </p>
                <p>
                  İstediğin zaman ara verebilirsin. Cevapların bu cihazda
                  saklanır, aynı telefondan ya da bilgisayardan kaldığın yerden
                  devam edersin.
                </p>
                <p>
                  Bitirince <strong>Ödevi Teslim Et</strong> düğmesine bas.
                </p>
                {teslimeKalanMs !== null &&
                  teslimeKalanMs > 0 &&
                  teslimeKalanMs < ODEV_GERI_SAYIM_MS && (
                    <p className="px-3 py-2 rounded-lg bg-amber-100 font-bold text-amber-950">
                      Son teslime {kalanSure(teslimeKalanMs)} kaldı.
                    </p>
                  )}
              </div>
            ) : isLockedMode ? (
              <div
                className={`p-4 rounded-xl border text-xs space-y-1 ${
                  participationType === 'OFFICIAL'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-fuchsia-50 border-fuchsia-200 text-fuchsia-900'
                }`}
              >
                <p className="font-extrabold uppercase tracking-wider">
                  {participationType === 'OFFICIAL'
                    ? '✓ Resmi Katılım (Otomatik)'
                    : '✦ Misafir / Gölge Katılım (Otomatik)'}
                </p>
                <p className="leading-relaxed opacity-90">
                  {participationType === 'OFFICIAL'
                    ? 'Sonuçların resmi sıralamaya ve analiz raporlarına doğrudan dahil edilecektir.'
                    : 'Kurumun resmi ortalamasını etkilemeden sınava katılır; bitirdiğinde gölge sıralamanı görürsün.'}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <span className="block text-xs font-bold text-slate-600 uppercase tracking-wider">
                  Katılım Türü
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setParticipationType('OFFICIAL')}
                    className={`p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer ${
                      participationType === 'OFFICIAL'
                        ? 'border-emerald-600 bg-emerald-50/70'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-slate-900">
                        Resmi Katılım
                      </span>
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                      Resmi ortalamaya ve resmi sıralamaya dahil olur.
                    </p>
                  </button>

                  <button
                    type="button"
                    disabled={!allowGuests}
                    onClick={() => setParticipationType('GUEST')}
                    className={`p-3.5 rounded-xl border-2 text-left transition-all ${
                      !allowGuests
                        ? 'border-slate-200 bg-slate-100 opacity-50 cursor-not-allowed'
                        : participationType === 'GUEST'
                          ? 'border-fuchsia-600 bg-fuchsia-50/70 cursor-pointer'
                          : 'border-slate-200 hover:border-slate-300 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-slate-900">
                        Misafir (Gölge)
                      </span>
                      <span className="w-2.5 h-2.5 rounded-full bg-fuchsia-500" />
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                      {allowGuests
                        ? 'Resmi ortalamayı etkilemeden gölge sıralama üretir.'
                        : 'Misafir katılımı kapalı.'}
                    </p>
                  </button>
                </div>
              </div>
            )}

            {sessionError && !startingSession && (
              <p role="alert" className="text-xs font-semibold text-rose-700">
                {soz.Ad} başlatılamadı: {sessionError} Tekrar deneyebilirsin.
              </p>
            )}

            <button
              type="submit"
              disabled={
                questionCount === 0 ||
                !fullName.trim() ||
                !priorChecked ||
                startingSession
              }
              className="w-full py-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white font-extrabold text-sm shadow-md shadow-indigo-600/20 transition-colors cursor-pointer"
            >
              {!priorChecked
                ? 'Kontrol ediliyor...'
                : startingSession
                  ? `${soz.Ad} açılıyor...`
                  : `${soz.Ada} Başla →`}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // =========================================================================
  // TESLİM: CEVAPLAR SUNUCUYA ULAŞANA KADAR
  // =========================================================================
  if (phase === 'SUBMITTING' && pending) {
    return (
      <div className="max-w-xl mx-auto p-6 md:p-10">
        <div
          role="status"
          className="bg-white rounded-2xl shadow-lg border border-slate-200 p-8 text-center space-y-4"
        >
          <h1 className="text-xl font-extrabold text-slate-900">
            {sendError
              ? 'Cevapların henüz gönderilemedi'
              : 'Cevapların gönderiliyor...'}
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            {sendError
              ? 'Merak etme, cevapların bu cihazda saklı ve otomatik olarak yeniden gönderiliyor. Bu sayfayı kapatma.'
              : 'Bu birkaç saniye sürebilir. Sayfayı kapatma.'}
          </p>
          {sendError && (
            <>
              <p className="text-xs font-semibold text-rose-700">
                Sebep: {sendError}
              </p>
              <button
                type="button"
                disabled={sending}
                onClick={() => setRetryNonce((n) => n + 1)}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-extrabold cursor-pointer"
              >
                {sending ? 'Gönderiliyor...' : 'Tekrar gönder'}
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // FAZ 3: SINAV SONU KARNESİ
  // =========================================================================
  if (phase === 'FINISHED' && completedRecord) {
    return (
      <div>
        <div className="max-w-5xl mx-auto px-6 md:px-8 pt-6 flex flex-wrap items-center justify-between gap-3">
          {onBackToLobby && (
            <button
              type="button"
              onClick={onBackToLobby}
              className="px-4 py-2 rounded-xl bg-white border border-slate-200 shadow-xs text-xs font-bold text-slate-700 hover:text-indigo-700 hover:border-indigo-300 cursor-pointer"
            >
              {isPreviewMode
                ? '← Öğretmen Lobisine Dön'
                : '← Öğrenci Lobisine Dön'}
            </button>
          )}
          {isPreviewMode && (
            <span className="px-3.5 py-1.5 rounded-xl bg-amber-100 border border-amber-300 text-amber-950 text-xs font-extrabold">
              👁 Önizleme Karnesi — Veritabanına kaydedilmedi
            </span>
          )}
          {!isPreviewMode && !answersHidden && onRefreshResults && (
            <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold text-slate-600">
              <span role="status">
                ✓ Cevapların kaydedildi.{' '}
                {rankingState === 'READY'
                  ? 'Sıralama, diğer öğrenciler bitirdikçe değişir.'
                  : rankingState === 'ERROR'
                    ? 'Sıralama şu an alınamadı.'
                    : 'Sıralaman birazdan güncellenecek...'}
              </span>
              {(rankingState === 'READY' || rankingState === 'ERROR') && (
                <button
                  type="button"
                  onClick={() => void refreshRanking()}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-bold text-indigo-700 hover:border-indigo-300 cursor-pointer"
                >
                  Sıralamayı yenile
                </button>
              )}
            </div>
          )}
        </div>
        {answersHidden ? (
          <ResultsPendingCard
            examTitle={exam.title}
            endsAt={liveEndsAt}
            odev={odev}
            onCheck={checkHiddenResults}
          />
        ) : (
          <StudentPostExamReport
            dataset={reportDataset}
            student={completedRecord.student}
            answers={completedRecord.answers}
            isStaff={isStaff}
            onRetake={handleRetake}
            onGoToDashboard={onGoToDashboard}
          />
        )}
      </div>
    );
  }

  if (!currentQuestion) {
    return (
      <div className="max-w-xl mx-auto p-8 text-center space-y-4">
        <div className="bg-white p-8 rounded-2xl border border-slate-200 space-y-3">
          <p className="text-sm font-bold text-slate-700">
            Bu {soz.ada} henüz soru eklenmemiş.
          </p>
          {onBackToLobby && (
            <button
              type="button"
              onClick={onBackToLobby}
              className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
            >
              ← Lobiye Dön
            </button>
          )}
        </div>
      </div>
    );
  }

  const availableOptions: ValidOption[] =
    currentQuestion.correct_option === 'E' || Boolean(currentQuestion.options?.E)
      ? ['A', 'B', 'C', 'D', 'E']
      : ['A', 'B', 'C', 'D'];

  const answeredCount = Object.values(selectedAnswers).filter(Boolean).length;
  const isFlagged = flaggedIds.has(currentQuestion.id);

  const renderPaletteButtons = (group: PaletGrubu) => (
    <div className="grid grid-cols-5 gap-2">
      {group.items.map(({ q, idx, no }) => {
        const isCurrent = idx === currentIdx;
        const isAnswered = Boolean(selectedAnswers[q.id]);
        const flagged = flaggedIds.has(q.id);

        return (
          <button
            key={q.id}
            type="button"
            onClick={() => setCurrentIdx(idx)}
            className={`h-9 rounded-lg text-xs font-black transition-all cursor-pointer border ${
              isCurrent
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                : flagged
                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                  : isAnswered
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
          >
            {paletteGroups.length > 1 ? no : q.question_number}
          </button>
        );
      })}
    </div>
  );

  // =========================================================================
  // FAZ 2: AKTİF SINAV ÇÖZÜM / ÖNİZLEME EKRANI
  // =========================================================================
  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 md:p-8 space-y-4">
      {odev && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          {onBackToLobby && (
            <button
              type="button"
              onClick={handleAraVer}
              className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:border-violet-400 text-slate-700 text-xs font-bold cursor-pointer"
            >
              ← Ara ver
            </button>
          )}
          {liveEndsAt && (
            <p className="text-xs font-bold text-violet-900">
              Son teslim: {gunVeSaat(liveEndsAt)}
            </p>
          )}
        </div>
      )}

      {showRestoredBanner && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-emerald-900">
          <span className="font-bold">
            {odev
              ? '✓ Kaldığın yerden devam ediyorsun, önceki cevapların duruyor.'
              : '✓ Önceki oturumdan işaretlediğin cevaplar otomatik geri yüklendi.'}
          </span>
          <button
            type="button"
            onClick={() => setShowRestoredBanner(false)}
            className="font-extrabold underline cursor-pointer shrink-0"
          >
            Tamam
          </button>
        </div>
      )}

      {baskaCihaz && (
        <p className="bg-amber-50 border border-amber-300 rounded-2xl px-4 py-2.5 text-xs font-bold text-amber-950 leading-relaxed">
          Bu ödeve başka bir telefonda ya da bilgisayarda başlamışsın. Oradaki
          cevapların burada görünmez; mümkünse oradan devam et.
        </p>
      )}

      {isPreviewMode && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-amber-950">
            <span className="px-2.5 py-0.5 rounded-lg bg-amber-200 font-black uppercase tracking-wider text-[10px]">
              Önizleme Modu
            </span>
            <span className="font-bold">
              {exam.title} — Cevapların veritabanına yazılmaz ve sınıf
              istatistiklerini etkilemez.
            </span>
          </div>
          {onBackToLobby && (
            <button
              type="button"
              onClick={onBackToLobby}
              className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer shrink-0"
            >
              ← Lobiye Dön
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        <div className="lg:col-span-3 space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-7 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="px-3 py-1 rounded-lg bg-indigo-600 text-white text-xs font-black">
                  {paletteGroups.length > 1 && dersIciKonum.has(currentIdx) ? (
                    <>
                      Soru {dersIciKonum.get(currentIdx)!.no} /{' '}
                      {dersIciKonum.get(currentIdx)!.toplam}
                    </>
                  ) : (
                    <>
                      Soru {currentQuestion.question_number} /{' '}
                      {sortedQuestions.length}
                    </>
                  )}
                </span>
                {paletteGroups.length > 1 && (
                  <span
                    title={currentQuestion.subject}
                    className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-100 text-xs font-extrabold"
                  >
                    {kisaDersAdi(currentQuestion.subject)}
                  </span>
                )}
                {remainingMs !== null &&
                  (!odev || remainingMs <= ODEV_GERI_SAYIM_MS) && (
                    <span
                      className={`font-mono px-2.5 py-1 rounded-lg text-xs font-black border ${
                        remainingMs <= 60_000
                          ? 'bg-rose-600 text-white border-rose-700 animate-pulse'
                          : remainingMs <= 300_000
                            ? 'bg-amber-100 text-amber-900 border-amber-300'
                            : 'bg-slate-900 text-emerald-300 border-slate-800'
                      }`}
                    >
                      ⏱ {formatCountdown(remainingMs)}
                    </span>
                )}
                {!odev && (
                  <span className="text-xs text-slate-500 font-semibold">
                    Bu soru: {timeSpentMap[currentQuestion.id] ?? 0} sn
                  </span>
                )}
                {!isPreviewMode && participationType === 'GUEST' && (
                  <span className="px-2 py-0.5 rounded bg-fuchsia-100 text-fuchsia-800 text-[10px] font-extrabold uppercase">
                    Misafir Modu
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => handleToggleFlag(currentQuestion.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                  isFlagged
                    ? 'bg-amber-50 border-amber-300 text-amber-800'
                    : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
                }`}
              >
                {isFlagged ? '⚑ İşaretlendi' : '⚐ Sonra Bak'}
              </button>
            </div>

            <QuestionDrawingArea
              strokes={drawingsByQuestion[currentQuestion.id] ?? []}
              onStrokesChange={(nextStrokes) =>
                setDrawingsByQuestion((prev) => ({
                  ...prev,
                  [currentQuestion.id]: nextStrokes,
                }))
              }
            >
              <SoruGovdesi
                key={currentQuestion.id}
                metin={
                  currentQuestion.question_text ?? currentQuestion.outcome_title
                }
                svgKodu={currentQuestion.svg_code}
                className="text-base sm:text-lg text-slate-900 leading-relaxed"
              />
            </QuestionDrawingArea>

            <OptionsLayout
              className="pt-1"
              options={availableOptions}
              renderOption={(opt) => {
                const isSelected = selectedAnswers[currentQuestion.id] === opt;
                const optionValue = currentQuestion.options?.[opt];

                return (
                  <button
                    type="button"
                    onClick={() => handleSelectOption(currentQuestion.id, opt)}
                    className={`w-full text-left p-4 rounded-xl border-2 flex items-center gap-3.5 transition-all cursor-pointer ${
                      isSelected
                        ? 'border-indigo-600 bg-indigo-50/70 shadow-xs'
                        : 'border-slate-200 bg-white hover:border-indigo-200 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`w-8 h-8 rounded-lg flex items-center justify-center font-black text-xs shrink-0 ${
                        isSelected
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {opt}
                    </span>
                    <span className="text-sm font-semibold text-slate-800">
                      <OptionContent value={optionValue} fallback={`${opt} Seçeneği`} />
                    </span>
                  </button>
                );
              }}
            />

            <div className="flex items-center justify-between pt-4 border-t border-slate-100">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 disabled:opacity-35 hover:bg-slate-50 cursor-pointer"
              >
                ← Önceki
              </button>

              {currentIdx < sortedQuestions.length - 1 ? (
                <button
                  type="button"
                  onClick={() =>
                    setCurrentIdx((i) =>
                      Math.min(sortedQuestions.length - 1, i + 1)
                    )
                  }
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                >
                  Sonraki Soru →
                </button>
              ) : (
                <button
                  type="button"
                  disabled={finishLocked}
                  onClick={requestFinishExam}
                  className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-extrabold shadow-md shadow-emerald-600/20 cursor-pointer"
                >
                  {isPreviewMode
                    ? 'Önizlemeyi Bitir & Karneyi Gör'
                    : odev
                      ? 'Ödevi Teslim Et'
                      : 'Sınavı Bitir & Karnemi Gör'}
                </button>
              )}
            </div>
          </div>

          {/* Bitirip düğmeye basmayan öğrencinin ödevi gitmez */}
          {odev && answeredCount === sortedQuestions.length && (
            <div
              role="status"
              className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <p className="text-sm font-bold text-emerald-950 leading-relaxed">
                Bütün soruları cevapladın. Ödevinin öğretmenine gitmesi için
                teslim et.
              </p>
              {currentIdx < sortedQuestions.length - 1 && (
                <button
                  type="button"
                  onClick={requestFinishExam}
                  className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer"
                >
                  Ödevi Teslim Et
                </button>
              )}
            </div>
          )}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                Soru Paleti
              </h2>
              <span className="text-xs font-bold text-indigo-600">
                {answeredCount}/{sortedQuestions.length}
              </span>
            </div>

            <div
              ref={paletteScrollRef}
              className="space-y-5 lg:max-h-[calc(100vh-15rem)] lg:overflow-y-auto lg:pr-1"
            >
              {/* Aktif ders: paletin en üstünde, farklı renkte */}
              {activeGroup && paletteGroups.length > 1 && (
                <section className="rounded-xl border-2 border-sky-300 bg-sky-50 p-3 space-y-2 shadow-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {paletteSections.length > 1 && (
                        <span
                          className={`shrink-0 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider text-white ${
                            dersBolumu(activeGroup.subject) === 'Sözel'
                              ? 'bg-indigo-600'
                              : 'bg-teal-600'
                          }`}
                        >
                          {dersBolumu(activeGroup.subject)}
                        </span>
                      )}
                      <h3
                        title={activeGroup.subject}
                        className="text-xs font-extrabold text-sky-900 truncate"
                      >
                        {kisaDersAdi(activeGroup.subject)}
                      </h3>
                    </div>
                    <span className="shrink-0 text-[10px] font-bold text-sky-700">
                      {
                        activeGroup.items.filter(
                          ({ q }) => selectedAnswers[q.id]
                        ).length
                      }
                      /{activeGroup.items.length}
                    </span>
                  </div>
                  {renderPaletteButtons(activeGroup)}
                </section>
              )}

              {paletteSections.map((section) => {
                const sectionItems = section.groups.flatMap((g) => g.items);
                const sectionAnswered = sectionItems.filter(
                  ({ q }) => selectedAnswers[q.id]
                ).length;
                // Aktif ders yukarıda gösterildiği için burada tekrar edilmez.
                const groups =
                  paletteGroups.length > 1
                    ? section.groups.filter((g) => g !== activeGroup)
                    : section.groups;
                if (groups.length === 0) return null;

                return (
                  <div
                    key={`${section.bolum}-${sectionItems[0].idx}`}
                    className="space-y-4"
                  >
                    {paletteSections.length > 1 && (
                      <div
                        className={`flex items-center justify-between px-3 py-1.5 rounded-lg text-white ${
                          section.bolum === 'Sözel'
                            ? 'bg-indigo-600'
                            : 'bg-teal-600'
                        }`}
                      >
                        <span className="text-[11px] font-black uppercase tracking-wider">
                          {section.bolum} Bölüm
                        </span>
                        <span className="text-[10px] font-bold opacity-90">
                          {sectionAnswered}/{sectionItems.length}
                        </span>
                      </div>
                    )}
                    {groups.map((group) => {
                      const groupAnswered = group.items.filter(
                        ({ q }) => selectedAnswers[q.id]
                      ).length;

                      return (
                        <section key={`${group.subject}-${group.items[0].idx}`}>
                          {paletteGroups.length > 1 && (
                            <div className="flex items-center justify-between gap-2 mb-2 pb-1 border-b border-slate-100">
                              <h3
                                title={group.subject}
                                className="text-[11px] font-extrabold truncate text-slate-600"
                              >
                                {kisaDersAdi(group.subject)}
                              </h3>
                              <span className="shrink-0 text-[10px] font-bold text-slate-400">
                                {groupAnswered}/{group.items.length}
                              </span>
                            </div>
                          )}
                          {renderPaletteButtons(group)}
                        </section>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              disabled={finishLocked}
              onClick={requestFinishExam}
              className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer transition-colors"
            >
              {isPreviewMode
                ? 'Önizlemeyi Bitir'
                : odev
                  ? 'Ödevi Teslim Et'
                  : 'Sınavı Erken Bitir'}
            </button>
          </div>
        </aside>
      </div>

      {confirmFinishOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bitirme-onayi-baslik"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h2
              id="bitirme-onayi-baslik"
              className="text-base font-extrabold text-slate-900"
            >
              {isPreviewMode
                ? 'Önizlemeyi bitirmek istiyor musun?'
                : odev
                  ? 'Ödevi teslim etmek istiyor musun?'
                  : 'Sınavı bitirmek istiyor musun?'}
            </h2>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 py-2">
                <p className="text-lg font-black text-emerald-700">{answeredCount}</p>
                <p className="text-[10px] font-bold text-emerald-800">Cevaplanan</p>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 py-2">
                <p className="text-lg font-black text-slate-700">
                  {sortedQuestions.length - answeredCount}
                </p>
                <p className="text-[10px] font-bold text-slate-600">Boş</p>
              </div>
              <div className="rounded-xl bg-amber-50 border border-amber-200 py-2">
                <p className="text-lg font-black text-amber-700">{flaggedIds.size}</p>
                <p className="text-[10px] font-bold text-amber-800">Sonra Bak</p>
              </div>
            </div>
            {!isPreviewMode && (
              <p className="text-xs text-slate-600 leading-relaxed">
                {odev
                  ? 'Teslim ettikten sonra cevaplarını değiştiremezsin.'
                  : 'Bitirdikten sonra cevaplarını değiştiremez ve sınava geri dönemezsin.'}
              </p>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setConfirmFinishOpen(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
              >
                {soz.Ada} Dön
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmFinishOpen(false);
                  handleFinishExam();
                }}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer"
              >
                {odev ? 'Evet, Teslim Et' : 'Evet, Bitir'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};