
import { useCallback, useEffect, useState } from 'react';
import { AdminPanel } from './components/AdminPanel';
import { WhatsappMessages } from './components/WhatsappMessages';
import { AuthScreen } from './components/AuthScreen';
import { Logo } from './components/Logo';
import { ExamAnalyticsDashboard } from './components/ExamAnalyticsDashboard';
import { ExamImportView } from './components/ExamImportView';
import { SmartboardModeView } from './components/SmartboardModeView';
import { StudentExamView } from './components/StudentExamView';
import { StudentLobby } from './components/StudentLobby';
import { StudentPostExamReport } from './components/StudentPostExamReport';
import { ResultsPendingCard } from './components/ResultsPendingCard';
import { TeacherLobby } from './components/TeacherLobby';
import { KvkkGirisEkrani } from './components/KvkkGirisEkrani';
import { ProfilTamamlaEkrani } from './components/ProfilTamamlaEkrani';
import { KurumlarimEkrani } from './components/KurumlarimEkrani';
import { useAuth } from './contexts/AuthContext';
import { useKvkkDurumu } from './contexts/useKvkkDurumu';
import { useKurumDurumu } from './contexts/useKurumDurumu';
import rawExamData from './data/mockExamData.json';
import { isSupabaseConfigured } from './lib/supabase';
import { startServerClockSync } from './lib/serverClock';
import {  fetchAllExams,  fetchExamDataset,  refreshExamResults,  soruIptaliKaydet,  submitStudentExam,} from './services/examService';
import { QuestionReviewPanel } from './components/QuestionReviewPanel';
import { gulGosterilsinMi } from './components/GulKarsilama';
import type { SmartboardPayload } from './services/smartboardService';
import {
  clearSmartboardSession,
  loadSmartboardSession,
  saveSmartboardSession,
} from './utils/smartboardStorage';
import { odevMi } from './utils/odev';
import type {
  Exam,
  ExamDataset,
  ParticipationType,
  Student,
  StudentAnswer,
  StudentCompletedAttempt,
} from './types/exam';

type ViewMode =
  | 'TEACHER_LOBBY'
  | 'ANALYTICS'
  | 'STUDENT_LOBBY'
  | 'STUDENT_EXAM'
  | 'SAVED_REPORT'
  | 'IMPORT'
  | 'ADMIN'
  | 'WHATSAPP';

interface NavHistoryState {
  armaNav: true;
  viewMode: ViewMode;
  isPreviewMode: boolean;
  lockedParticipation?: ParticipationType;
  savedReportStudentId: string | null;
}

function App() {
  const { user, profile, authLoading, signOut, refreshProfile } = useAuth();
  const userId = user?.id ?? null;
  const kvkk = useKvkkDurumu(userId, profile?.role);
  const kurum = useKurumDurumu(userId, profile?.role);
  const [isReviewRoute, setIsReviewRoute] = useState<boolean>(
  () => window.location.pathname.startsWith('/inceleme')
);
  const [exams, setExams] = useState<Exam[]>([]);
  const [activeExamId, setActiveExamId] = useState<string>('exam-2026-02');
  const [dataset, setDataset] = useState<ExamDataset | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [dbError, setDbError] = useState<string | null>(null);
  const [isLiveDb, setIsLiveDb] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<ViewMode>('TEACHER_LOBBY');

  // Güvenli Akıllı Tahta Modu (sekmeye kaydedilir: yenilemede korunur, kapatınca silinir)
  const [smartboardPayload, setSmartboardPayload] =
    useState<SmartboardPayload | null>(loadSmartboardSession);

  const openSmartboard = (payload: SmartboardPayload) => {
    saveSmartboardSession(payload);
    setSmartboardPayload(payload);
  };

  const closeSmartboard = () => {
    clearSmartboardSession();
    setSmartboardPayload(null);
  };

  // Öğretmen Önizleme modu (veritabanına yazmaz, ara giriş ekranını atlar)
  const [isPreviewMode, setIsPreviewMode] = useState<boolean>(false);

  // Öğrenci lobisinden girerken kilitlenen Resmi/Misafir türü
  const [lockedParticipation, setLockedParticipation] = useState<
    ParticipationType | undefined
  >(undefined);

  // Daha önce tamamlanmış sınav karnesini açmak için öğrenci ID'si
  const [savedReportStudentId, setSavedReportStudentId] = useState<
    string | null
  >(null);

  const isAdmin = profile?.role === 'admin';
  const isStaff =
    !isSupabaseConfigured ||
    profile?.role === 'admin' ||
    profile?.role === 'teacher';

  // Tarayıcı geçmişine uyumlu ekran geçişi
  const navigateTo = useCallback(
    (
      nextView: ViewMode,
      opts?: {
        isPreviewMode?: boolean;
        lockedParticipation?: ParticipationType;
        savedReportStudentId?: string | null;
        replace?: boolean;
      }
    ) => {
      const nextPreview = opts?.isPreviewMode ?? false;
      const nextLocked = opts?.lockedParticipation;
      const nextReportId = opts?.savedReportStudentId ?? null;

      setIsPreviewMode(nextPreview);
      setLockedParticipation(nextLocked);
      setSavedReportStudentId(nextReportId);
      setViewMode(nextView);

      const state: NavHistoryState = {
        armaNav: true,
        viewMode: nextView,
        isPreviewMode: nextPreview,
        lockedParticipation: nextLocked,
        savedReportStudentId: nextReportId,
      };

      if (opts?.replace) {
        window.history.replaceState(state, '');
      } else {
        window.history.pushState(state, '');
      }
    },
    []
  );

  // Tarayıcı Geri / İleri tuşu dinleyicisi
  useEffect(() => {
    const initialState: NavHistoryState = {
      armaNav: true,
      viewMode,
      isPreviewMode,
      lockedParticipation,
      savedReportStudentId,
    };
    if (!window.history.state?.armaNav) {
      window.history.replaceState(initialState, '');
    }

    const handlePopState = (event: PopStateEvent) => {
      setIsReviewRoute(window.location.pathname.startsWith('/inceleme'));
      const st = event.state as NavHistoryState | null;
      if (st?.armaNav) {
        setIsPreviewMode(st.isPreviewMode);
        setLockedParticipation(st.lockedParticipation);
        setSavedReportStudentId(st.savedReportStudentId);
        setViewMode(st.viewMode);
      } else {
        setIsPreviewMode(false);
        setLockedParticipation(undefined);
        setSavedReportStudentId(null);
        setViewMode(isStaff ? 'TEACHER_LOBBY' : 'STUDENT_LOBBY');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
    // Sadece rol değiştiğinde fallback ekranını güncelle
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStaff]);

  useEffect(() => {
    if (profile?.role === 'student') {
      setViewMode((prev) =>
        prev === 'STUDENT_EXAM' || prev === 'SAVED_REPORT'
          ? prev
          : 'STUDENT_LOBBY'
      );
    } else if (profile?.role === 'admin' || profile?.role === 'teacher') {
      setViewMode((prev) =>
        prev === 'ADMIN' ||
        prev === 'WHATSAPP' ||
        prev === 'ANALYTICS' ||
        prev === 'STUDENT_EXAM' ||
        prev === 'IMPORT'
          ? prev
          : 'TEACHER_LOBBY'
      );
    }
  }, [profile?.role]);

  // sessiz: "yükleniyor" ekranına dönmeden arkada yeniler. Lobi ve yönetim
  // paneli açık kalır; açık pencereleri, bildirimleri ve sekmeleri kaybolmaz
  const loadExamsAndDataset = useCallback(async (
    preferredExamId?: string,
    sessiz = false
  ) => {
    if (!sessiz) setLoading(true);
    setDbError(null);

    if (!isSupabaseConfigured) {
      const mock = rawExamData as unknown as ExamDataset;
      setExams([mock.exam]);
      setActiveExamId(mock.exam.id);
      setDataset(mock);
      setIsLiveDb(false);
      setLoading(false);
      return;
    }

    try {
      const examList = await fetchAllExams();
      setExams(examList);
      setIsLiveDb(true);

      if (examList.length === 0) {
        setDataset(null);
        setLoading(false);
        return;
      }

      const targetId =
        preferredExamId && examList.some((e) => e.id === preferredExamId)
          ? preferredExamId
          : examList[0].id;

      setActiveExamId(targetId);
      // Açılışta yalnızca liste gerekir; sınav verisi lobiden seçilince yüklenir.
      if (preferredExamId) {
        setDataset(await fetchExamDataset(targetId));
      }
    } catch (err) {
      // Örnek veriye dönülmez: öğrenci kaydedilmeyen sahte bir sınavı çözebilirdi.
      const message =
        err instanceof Error ? err.message : 'Veritabanı bağlantısı başarısız.';
      setDbError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  // Yalnızca userId değiştiğinde yükle (sekme dönüşü / token yenilemesinde sıfırlanmaz)
  useEffect(() => {
    if (isSupabaseConfigured && !userId) {
      // Ortak cihazda sonraki öğrenciye öncekinin sınavı ve ekranı kalmasın
      setDataset(null);
      setLockedParticipation(undefined);
      setSavedReportStudentId(null);
      setViewMode('TEACHER_LOBBY');
      return;
    }
    loadExamsAndDataset();
  }, [userId, loadExamsAndDataset]);

  // Sınav saatleri cihaz saatine değil sunucu saatine göre işlesin
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    return startServerClockSync();
  }, []);

  // Google ile ilk kez gelen hesabın sınıfı yoktur: önce öğrenci mi öğretmen mi
  // olduğu belirlenir (öğretmen davet koduyla), sonra KVKK doğru role göre sorulur
  if (userId && profile?.role === 'student' && profile.grade == null) {
    return (
      <ProfilTamamlaEkrani
        key={userId}
        profile={profile}
        onTamam={refreshProfile}
        onSignOut={signOut}
      />
    );
  }
  if (userId && kvkk.eksikRol) {
    return (
      <KvkkGirisEkrani
        key={`${userId}:${kvkk.eksikRol}`}
        userId={userId}
        rol={kvkk.eksikRol}
        onTamam={kvkk.tamamla}
        onSignOut={signOut}
      />
    );
  }
  if (userId && kurum.durum) {
    return (
      <KurumlarimEkrani
        key={userId}
        kurumlar={kurum.kurumlar}
        davet={kurum.davet}
        onTamam={kurum.tamamla}
        onSignOut={signOut}
      />
    );
  }
  // Soru inceleme yalnızca öğretmen ve yöneticiye: öğrenci /inceleme
  // adresinde kalmış bir cihazda giriş yaparsa normal ekranına düşer.
  if (isReviewRoute && user && isStaff) {
    return (
      <QuestionReviewPanel
        userId={user.id}
        karsilamaGulu={gulGosterilsinMi(user.email)}
        profile={profile}
        onProfileUpdated={refreshProfile}
        onExit={() => {
          window.history.pushState({}, '', '/');
          setIsReviewRoute(false);
        }}
        onSignOut={async () => {
          // Çıkıştan sonra giriş yapan kişi inceleme adresinde başlamasın
          window.history.replaceState(window.history.state, '', '/');
          setIsReviewRoute(false);
          await signOut();
        }}
      />
    );
  }
  const refreshExamListOnly = async () => {
    if (!isLiveDb) return;
    try {
      const refreshed = await fetchAllExams();
      setExams(refreshed);
    } catch {
      // Sessiz geç
    }
  };

  // Yükleme başarısızsa false döner; çağıran önceki sınavın verisiyle ekran açmaz
  const handleSelectExam = async (examId: string): Promise<boolean> => {
    setActiveExamId(examId);
    if (!isLiveDb) return true;

    setLoading(true);
    setDbError(null);
    try {
      const liveData = await fetchExamDataset(examId);
      setDataset(liveData);
      return true;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Sınav verileri yüklenemedi.';
      setDbError(message);
      return false;
    } finally {
      setLoading(false);
    }
  };

  // Öğretmen lobisinden Analiz veya Kayıtsız Direkt Önizleme açma
  const handleTeacherOpenAnalytics = async (examId: string) => {
    if (!(await handleSelectExam(examId))) return;
    navigateTo('ANALYTICS', { isPreviewMode: false });
  };

  const handleTeacherPreviewExam = async (examId: string) => {
    if (!(await handleSelectExam(examId))) return;
    navigateTo('STUDENT_EXAM', {
      isPreviewMode: true,
      lockedParticipation: undefined,
    });
  };

  // Öğrenci lobisinden gerçek sınava veya geçmiş karneye giriş
  const handleStudentStartExam = async (
    exam: Exam,
    participationType: ParticipationType
  ) => {
    if (!(await handleSelectExam(exam.id))) return;
    navigateTo('STUDENT_EXAM', {
      isPreviewMode: false,
      lockedParticipation: participationType,
      savedReportStudentId: null,
    });
  };

  const handleStudentViewReport = async (
    exam: Exam,
    attempt: StudentCompletedAttempt
  ) => {
    if (!(await handleSelectExam(exam.id))) return;
    navigateTo('SAVED_REPORT', {
      isPreviewMode: false,
      savedReportStudentId: attempt.student_id,
    });
  };

  const handleBackToStudentLobby = async () => {
    navigateTo('STUDENT_LOBBY', {
      isPreviewMode: false,
      lockedParticipation: undefined,
      savedReportStudentId: null,
    });
    await refreshExamListOnly();
  };

  const handleBackToTeacherLobby = async () => {
    navigateTo('TEACHER_LOBBY', {
      isPreviewMode: false,
      lockedParticipation: undefined,
    });
    await refreshExamListOnly();
  };

  const handleExamComplete = async (
    newStudent: Student,
    newAnswers: StudentAnswer[]
  ) => {
    // Önizleme modunda kesinlikle veritabanına ve canlı veriye yazma
    if (isPreviewMode) return;

    // Hata bilerek yakalanmaz: StudentExamView cevapları saklayıp yeniden gönderir
    if (isLiveDb) {
      await submitStudentExam(newStudent, newAnswers, user?.id);
    }

    setDataset((prev) =>
      prev
        ? {
            ...prev,
            students: [...prev.students, newStudent],
            answers: [...prev.answers, ...newAnswers],
          }
        : prev
    );
  };

  // Teslimden sonra cevap anahtarını ve sıralamayı tazeler. Sonuçlar açıldıysa
  // null, açılmadıysa beklenecek saniyeyi döndürür.
  const handleRefreshResults = async (): Promise<number | null> => {
    if (!isLiveDb || !dataset) return null;
    const examId = dataset.exam.id;
    // Öğrenciye sorular sınav açılırken değil, sunucudaki oturumla gelir;
    // karne için burada bir kez indirilir.
    const result = await refreshExamResults(examId, {
      needQuestions: dataset.questions.length === 0,
    });
    if (!result.revealed) return result.waitSeconds ?? 0;
    setDataset((prev) =>
      prev?.exam.id === examId ? result.merge(prev) : prev
    );
    return null;
  };

  // Bitmiş sınavda soruyu iptal eder; neden null ise iptali geri alır.
  // Sonuçlar soru listesinden hesaplandığı için ekran kendiliğinden yenilenir.
  const handleSoruIptali = async (soruId: string, neden: string | null) => {
    if (!dataset) return;
    const examId = dataset.exam.id;
    const kayitliNeden = await soruIptaliKaydet(examId, soruId, neden);
    setDataset((prev) =>
      prev?.exam.id === examId
        ? {
            ...prev,
            questions: prev.questions.map((q) =>
              q.id === soruId ? { ...q, iptal_nedeni: kayitliNeden } : q
            ),
          }
        : prev
    );
  };

  const handleExamCreated = async (newExamId: string) => {
    await loadExamsAndDataset(newExamId);
    navigateTo('TEACHER_LOBBY', { isPreviewMode: false });
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-100/70 flex items-center justify-center p-6">
        <div className="bg-white px-8 py-6 rounded-2xl border border-slate-200 shadow-xs text-sm font-bold text-slate-700 text-center">
          <Logo className="w-20 h-20 mx-auto mb-3" />
          Oturum kontrol ediliyor...
        </div>
      </div>
    );
  }

  // Güvenli Akıllı Tahta Modu (oturum gerektirmez, salt okunur)
  if (smartboardPayload) {
    return (
      <SmartboardModeView
        payload={smartboardPayload}
        onClose={closeSmartboard}
      />
    );
  }
  if (isSupabaseConfigured && !user) {
    return (
      <AuthScreen
        onSmartboardEnter={openSmartboard}
      />
    );
  }

  // Profil gelmeden rol bilinmez; öğrenciye yanlış ekran açılmasın
  if (isSupabaseConfigured && !profile) {
    return (
      <div className="min-h-screen bg-slate-100/70 flex items-center justify-center p-6">
        <div className="bg-white px-8 py-6 rounded-2xl border border-slate-200 shadow-xs text-center space-y-3">
          <p className="text-sm font-extrabold text-slate-900">
            Profilin yükleniyor...
          </p>
          <button
            type="button"
            onClick={signOut}
            className="text-xs font-bold text-slate-500 underline cursor-pointer"
          >
            Çıkış yap
          </button>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-100/70 flex items-center justify-center p-6">
        <div className="bg-white px-8 py-6 rounded-2xl border border-slate-200 shadow-xs text-center space-y-2">
          <Logo className="w-20 h-20 mx-auto" />
          <p className="text-sm font-extrabold text-slate-900">
            Veriler yükleniyor...
          </p>
          <p className="text-xs text-slate-500">
            Supabase veritabanı ile bağlantı kuruluyor.
          </p>
        </div>
      </div>
    );
  }

  const roleBadgeLabel =
    profile?.role === 'admin'
      ? 'Admin'
      : profile?.role === 'teacher'
        ? 'Öğretmen'
        : 'Öğrenci';

  const savedStudent =
    viewMode === 'SAVED_REPORT' && dataset && savedReportStudentId
      ? dataset.students.find((s) => s.id === savedReportStudentId) ?? null
      : null;

  const savedAnswers =
    viewMode === 'SAVED_REPORT' && dataset && savedReportStudentId
      ? dataset.answers.filter((a) => a.student_id === savedReportStudentId)
      : [];

  // Öğrenci sınav ekranını yalnızca lobiden, saat kilidiyle açar. Geri tuşu
  // onu başka bir ekranın geçmiş kaydına düşürürse kilitsiz sınav değil lobi
  // açılır (17 Aralık'ta öğrenciler bu yoldan sınava saatinden önce girdi).
  const studentExamAllowed =
    viewMode === 'STUDENT_EXAM' && !isPreviewMode && Boolean(lockedParticipation);
  const studentFallsBackToLobby =
    !isStaff &&
    !studentExamAllowed &&
    !(viewMode === 'SAVED_REPORT' && dataset && savedStudent);

  return (
    <div className="min-h-screen bg-slate-100/70">
      {/* SADELEŞMİŞ SAAS ÜST GEZİNTİ ÇUBUĞU */}
      <nav className="md:sticky md:top-0 z-30 bg-white/90 backdrop-blur-md border-b border-slate-200 px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() =>
              isStaff ? handleBackToTeacherLobby() : handleBackToStudentLobby()
            }
            className="flex items-center gap-2.5 cursor-pointer"
          >
            <Logo className="w-11 h-11" />
            <span className="text-left leading-tight">
              <span className="block font-black text-slate-900 tracking-tight">
                ARMA LİG
              </span>
              <span className="block text-[11px] font-semibold text-slate-500">
                Deneme Analiz
              </span>
            </span>
          </button>

          <div className="flex flex-wrap items-center gap-3">
            {isStaff ? (
              <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={handleBackToTeacherLobby}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    viewMode === 'TEACHER_LOBBY' ||
                    viewMode === 'ANALYTICS' ||
                    viewMode === 'IMPORT' ||
                    (viewMode === 'STUDENT_EXAM' && isPreviewMode)
                      ? 'bg-white text-indigo-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Öğretmen Lobisi
                </button>
                    <button
  type="button"
  onClick={() => {
    window.history.pushState({}, '', '/inceleme');
    setIsReviewRoute(true);
  }}
  className="px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer text-emerald-700 hover:bg-emerald-50"
>
  Soru İncele
</button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() =>
                      navigateTo('ADMIN', { isPreviewMode: false })
                    }
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      viewMode === 'ADMIN'
                        ? 'bg-slate-900 text-amber-300 shadow-xs'
                        : 'text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    Admin Paneli
                  </button>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() =>
                      navigateTo('WHATSAPP', { isPreviewMode: false })
                    }
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      viewMode === 'WHATSAPP'
                        ? 'bg-slate-900 text-emerald-300 shadow-xs'
                        : 'text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    Servis
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleBackToStudentLobby}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    viewMode === 'STUDENT_LOBBY' ||
                    viewMode === 'SAVED_REPORT' ||
                    (viewMode === 'STUDENT_EXAM' && !isPreviewMode)
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Öğrenci Gözüyle Gör
                </button>
              </div>
            ) : (
              viewMode !== 'STUDENT_LOBBY' && (
                <button
                  type="button"
                  onClick={handleBackToStudentLobby}
                  className="px-3.5 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold cursor-pointer hover:bg-indigo-100"
                >
                  ← Lobim
                </button>
              )
            )}

            {profile && (
              <div className="flex items-center gap-2.5 pl-2 border-l border-slate-200">
                <div className="text-right">
                  <p className="text-xs font-bold text-slate-900 leading-tight">
                    {profile.full_name}
                  </p>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-600">
                    {roleBadgeLabel}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={signOut}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 transition-colors cursor-pointer"
                >
                  Çıkış
                </button>
              </div>
            )}
          </div>
        </div>
      </nav>

      {dbError && (
        <div className="max-w-7xl mx-auto px-6 pt-4">
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 flex items-center justify-between gap-3">
            <span>Supabase Uyarı: {dbError}</span>
            <button
              type="button"
              onClick={() => loadExamsAndDataset(activeExamId)}
              className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer"
            >
              Tekrar Dene
            </button>
          </div>
        </div>
      )}

      {/* EKRAN YÖNLENDİRME */}
      {isAdmin && viewMode === 'ADMIN' ? (
        <AdminPanel
          currentUserId={user?.id}
          onExamsChanged={(focusId) =>
            loadExamsAndDataset(focusId ?? activeExamId, true)
          }
        />
      ) : isAdmin && viewMode === 'WHATSAPP' ? (
        <WhatsappMessages />
      ) : isStaff && viewMode === 'IMPORT' ? (
        <ExamImportView
          isLiveDb={isLiveDb}
          onExamCreated={handleExamCreated}
          onCancel={handleBackToTeacherLobby}
        />
      ) : isStaff && viewMode === 'TEACHER_LOBBY' && user ? (
        <TeacherLobby
          teacherId={user.id}
          teacherName={profile?.full_name ?? 'Öğretmen'}
          isAdmin={isAdmin}
          exams={exams}
          examsLoaded={isLiveDb}
          onExamsChanged={(focusId) =>
            loadExamsAndDataset(focusId ?? activeExamId, true)
          }
          onOpenAnalytics={handleTeacherOpenAnalytics}
          onPreviewExam={handleTeacherPreviewExam}
          onOpenJsonImport={() => navigateTo('IMPORT')}
          onOpenSmartboardLocal={openSmartboard}
        />
      ) : isStaff && viewMode === 'ANALYTICS' && dataset ? (
        <div>
          <div className="max-w-7xl mx-auto px-6 md:px-8 pt-6 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleBackToTeacherLobby}
              className="px-4 py-2 rounded-xl bg-white border border-slate-200 shadow-xs text-xs font-bold text-slate-700 hover:text-indigo-700 hover:border-indigo-300 cursor-pointer"
            >
              ← Öğretmen Lobisine Dön
            </button>
            {dataset.exam.exam_code && (
              <span className="font-mono text-xs font-extrabold px-3 py-1.5 rounded-xl bg-slate-900 text-indigo-200">
                Sınav Kodu: {dataset.exam.exam_code}
              </span>
            )}
          </div>
          <ExamAnalyticsDashboard
            key={dataset.exam.id}
            dataset={dataset}
            onSoruIptali={
              isLiveDb && (isAdmin || dataset.exam.owner_id === userId)
                ? handleSoruIptali
                : undefined
            }
          />
        </div>
      ) : (viewMode === 'STUDENT_LOBBY' || studentFallsBackToLobby) && user ? (
        <StudentLobby
          studentId={user.id}
          profile={profile}
          exams={exams}
          onStartExam={handleStudentStartExam}
          onViewCompletedReport={handleStudentViewReport}
          onProfileUpdated={refreshProfile}
          onSignOut={signOut}
        />
      ) : viewMode === 'SAVED_REPORT' && dataset && savedStudent ? (
        <div>
          <div className="max-w-5xl mx-auto px-6 md:px-8 pt-6">
            <button
              type="button"
              onClick={handleBackToStudentLobby}
              className="px-4 py-2 rounded-xl bg-white border border-slate-200 shadow-xs text-xs font-bold text-slate-700 hover:text-indigo-700 hover:border-indigo-300 cursor-pointer"
            >
              ← Öğrenci Lobisine Dön
            </button>
          </div>
          {dataset.answers_revealed === false ? (
            <ResultsPendingCard
              examTitle={dataset.exam.title}
              endsAt={dataset.exam.ends_at ?? null}
              odev={odevMi(dataset.exam)}
              onCheck={handleRefreshResults}
            />
          ) : (
            <StudentPostExamReport
              dataset={dataset}
              student={savedStudent}
              answers={savedAnswers}
              isStaff={isStaff}
              onRetake={handleBackToStudentLobby}
              onGoToDashboard={() => navigateTo('ANALYTICS')}
            />
          )}
        </div>
      ) : dataset && (isStaff || studentExamAllowed) ? (
        <StudentExamView
          key={`${dataset.exam.id}-${isPreviewMode ? 'preview' : (lockedParticipation ?? 'free')}`}
          exam={dataset.exam}
          questions={dataset.questions}
          dataset={dataset}
          profile={profile}
          isStaff={isStaff}
          isPreviewMode={isPreviewMode}
          lockedParticipationType={lockedParticipation}
          onComplete={handleExamComplete}
          onRefreshResults={handleRefreshResults}
          onViewCompletedReport={async (studentId) => {
            // Sonuçlar güncel çekilir; geri tuşu tekrar sınav ekranına dönmesin
            if (!(await handleSelectExam(dataset.exam.id))) return;
            navigateTo('SAVED_REPORT', {
              isPreviewMode: false,
              savedReportStudentId: studentId,
              replace: true,
            });
          }}
          onGoToDashboard={() => {
            navigateTo(isStaff ? 'ANALYTICS' : 'STUDENT_LOBBY', {
              isPreviewMode: false,
            });
          }}
          onBackToLobby={
            user
              ? isStaff && (isPreviewMode || !lockedParticipation)
                ? handleBackToTeacherLobby
                : handleBackToStudentLobby
              : undefined
          }
        />
      ) : (
        <div className="max-w-xl mx-auto p-10 text-center">
          <div className="bg-white p-8 rounded-2xl border border-slate-200 text-sm text-slate-600">
            {exams.length > 0
              ? 'Devam etmek için lobiye dönüp bir sınav seç.'
              : 'Henüz tanımlı sınav yok. Öğretmen Lobisi veya Admin Paneli üzerinden ilk sınavını oluşturabilirsin.'}
          </div>
        </div>
      )}
    </div>
  );
}

export default App;