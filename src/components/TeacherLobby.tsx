import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { supabase } from '../lib/supabase';
import { updateExamSettings } from '../services/adminService';
import {
  createClassroom,
  decideClassroomRequest,
  deleteClassroom,
  fetchSchoolClassrooms,
  fetchTeacherClassrooms,
  leaveClassroom,
  removeClassroomTeacher,
  requestClassroomJoin,
  regenerateClassroomCode,
  removeStudentFromClassroom,
  setExamClassrooms,
} from '../services/classroomService';
import {
  addMySchool,
  fetchMySchools,
  type School,
} from '../services/schoolService';
import {
  anketGoruldu,
  anketiYanitla,
  bekleyenAnketler,
  type AnketYanitlari,
  type OgretmenAnketi,
} from '../services/anketService';
import {
  bekleyenOneriler,
  oneriyiYayinla,
  type SinavOnerisi,
} from '../services/sinavOnerisiService';
import { fetchPoolQuestionsByIds } from '../services/examWizardService';
import type { SmartboardPayload } from '../services/smartboardService';
import type {
  ClassroomTeacher,
  ClassroomWithDetails,
  SchoolClassroom,
} from '../types/classroom';
import type { Exam, ExamStatus } from '../types/exam';
import { serverNow } from '../lib/serverClock';
import {
  ilkAdimKaydiniOku,
  ilkAdimKaydiniYaz,
  ilkAdimlar,
  sonucuHazir,
  type IlkAdim,
  type IlkAdimKaydi,
} from '../utils/ilkAdimlar';
import { ogretmenDavetMesaji } from '../utils/ogretmenDaveti';
import {
  formatScheduleWindow,
  fromDatetimeLocalValue,
  getExamScheduleState,
  toDatetimeLocalValue,
} from '../utils/examSchedule';
import { gunVeSaat, odevMi } from '../utils/odev';
import { ONLY_ASSIGNED_EXAMS } from '../utils/sinavErisimi';
import { cokKurumlu, siniflariKurumlaraAyir } from '../utils/sinifBolumleri';
import { sinifDavetMesaji } from '../utils/sinifDaveti';
import { AnketEkrani } from './AnketEkrani';
import { ExamAttendanceDrawer } from './ExamAttendanceDrawer';
import { ExamWizard } from './ExamWizard';
import { IlkAdimlar } from './IlkAdimlar';
import { MesajPenceresi } from './MesajPenceresi';
import { SinavMesajiPenceresi } from './SinavMesajiPenceresi';
import { SinavOnerisiEkrani } from './SinavOnerisi';
import { KurumFormu } from './KurumFormu';
import {
  KurumYonetimi,
  KurumYoneticisiDavetleri,
  KurumYoneticisiKoduGir,
} from './KurumYonetimi';
import { SinifListesi, SinifSecimBolumleri } from './SinifBolumleri';
import { SinifOgrenciListesi } from './SinifOgrenciListesi';
import { SmartboardCodeModal } from './SmartboardCodeModal';
import { WhatsappSimgesi } from './WhatsappSimgesi';

interface TeacherLobbyProps {
  teacherId: string;
  teacherName: string;
  isAdmin: boolean;
  exams: Exam[];
  /** false: sınav listesi okunamadı, boş görünmesi sınav yok demek değildir */
  examsLoaded: boolean;
  onExamsChanged: (focusExamId?: string) => Promise<void>;
  onOpenAnalytics: (examId: string) => void;
  onPreviewExam: (examId: string) => void;
  onOpenJsonImport: () => void;
  onOpenSmartboardLocal: (payload: SmartboardPayload) => void;
}

type TeacherTab = 'EXAMS' | 'CLASSROOMS';

interface TeacherInviteRow {
  id: string;
  code: string;
  expires_at: string;
  used_at: string | null;
  created_at: string;
  /** Kod kendi kurumundaki bir öğretmen için üretildiyse kurumun adı */
  kurum: string | null;
}

interface CreateInviteRpcResponse {
  ok: boolean;
  id?: string;
  code?: string;
  expires_at?: string;
  error?: string;
}

function getAssignedClassIds(ex: Exam): string[] {
  if (ex.assigned_classroom_ids && ex.assigned_classroom_ids.length > 0) {
    return ex.assigned_classroom_ids;
  }
  return ex.classroom_id ? [ex.classroom_id] : [];
}

function getTonightPreset(): { start: string; end: string } {
  const pad = (n: number) => String(n).padStart(2, '0');
  const now = new Date();
  const ymd = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return { start: `${ymd}T20:00`, end: `${ymd}T20:40` };
}

function formatInviteDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString('tr-TR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const TeacherLobby: React.FC<TeacherLobbyProps> = ({
  teacherId,
  teacherName,
  isAdmin,
  exams,
  examsLoaded,
  onExamsChanged,
  onOpenAnalytics,
  onPreviewExam,
  onOpenJsonImport,
  onOpenSmartboardLocal,
}) => {
  const [activeTab, setActiveTab] = useState<TeacherTab>('EXAMS');
  const [classrooms, setClassrooms] = useState<ClassroomWithDetails[]>([]);
  const [loadingRooms, setLoadingRooms] = useState<boolean>(true);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Öğretmen Davet Kodu Modalı (Tek Kullanımlık + Süreli)
  const [showInviteModal, setShowInviteModal] = useState<boolean>(false);
  const [inviteHours, setInviteHours] = useState<number>(72);
  const [invites, setInvites] = useState<TeacherInviteRow[]>([]);
  const [loadingInvites, setLoadingInvites] = useState<boolean>(false);
  const [creatingInvite, setCreatingInvite] = useState<boolean>(false);
  // Her kod için sorulur: kendi kurumundaki öğretmene mi? (kurum koda bağlanır)
  const [davetHedefi, setDavetHedefi] = useState<'KENDI' | 'BASKA' | null>(null);
  const [davetKurumId, setDavetKurumId] = useState<string>('');
  // Kod üretilince ya da listeden açılan WhatsApp mesajı
  const [ogretmenDaveti, setOgretmenDaveti] = useState<
    Parameters<typeof ogretmenDavetMesaji>[0] | null
  >(null);

  // Sınav Ayarları Modalı (Durum, Misafir, Çoklu Sınıf Atama, Zamanlı Pencere)
  const [settingsExam, setSettingsExam] = useState<Exam | null>(null);
  const ayarOdev = settingsExam !== null && odevMi(settingsExam);
  const [draftTitle, setDraftTitle] = useState<string>('');
  const [draftStatus, setDraftStatus] = useState<ExamStatus>('PUBLISHED');
  const [draftAllowGuests, setDraftAllowGuests] = useState<boolean>(true);
  const [draftClassIds, setDraftClassIds] = useState<string[]>([]);
  const [draftStartsAt, setDraftStartsAt] = useState<string>('');
  const [draftEndsAt, setDraftEndsAt] = useState<string>('');
  const [savingSettings, setSavingSettings] = useState<boolean>(false);
  // Pencerenin içinde gösterilir; sayfadaki bildirim pencerenin arkasında kalır
  const [ayarHatasi, setAyarHatasi] = useState<string | null>(null);

  // Canlı Bekleme Odası / Katılım Yoklaması modalı
  const [attendanceExam, setAttendanceExam] = useState<Exam | null>(null);

  // Güvenli Akıllı Tahta Kodu modalı
  const [smartboardModalExamId, setSmartboardModalExamId] = useState<
    string | null
  >(null);
  const [showSmartboardModal, setShowSmartboardModal] =
    useState<boolean>(false);

  // Sınıflarım sekmesi: Yeni sınıf oluşturma
  // Öğrenci listesi penceresi açık olan sınıf
  const [ogrenciListesiSinif, setOgrenciListesiSinif] =
    useState<ClassroomWithDetails | null>(null);
  // WhatsApp davet mesajı penceresi açık olan sınıf
  const [davetSinifi, setDavetSinifi] = useState<ClassroomWithDetails | null>(
    null
  );

  const [newClassName, setNewClassName] = useState<string>('');
  const [newGrade, setNewGrade] = useState<string>('5');
  const [creatingRoom, setCreatingRoom] = useState<boolean>(false);
  // Sınıf bir kurumun (okul, kurs, çalışma salonu) adına açılır
  const [myKurumlar, setMyKurumlar] = useState<School[]>([]);
  const [newSchoolId, setNewSchoolId] = useState<string>('');
  const [showKurumFormu, setShowKurumFormu] = useState<boolean>(false);
  // Kurum yöneticisi kodu kullanılınca kurumlar ve yönetim bölümü yenilenir
  const [kurumSurumu, setKurumSurumu] = useState<number>(0);

  useEffect(() => {
    let iptal = false;
    fetchMySchools(teacherId)
      .then((list) => {
        if (iptal) return;
        setMyKurumlar(list);
        setNewSchoolId((onceki) =>
          list.some((k) => k.id === onceki)
            ? onceki
            : list.length === 1
              ? list[0].id
              : ''
        );
      })
      .catch(() => {
        /* kurumlar okunamazsa sınıf kurumsuz açılabilir */
      });
    return () => {
      iptal = true;
    };
  }, [teacherId, kurumSurumu]);

  // WhatsApp mesajı penceresi: karttaki düğmeyle ya da sınav oluşunca açılır
  const [mesajSinavId, setMesajSinavId] = useState<string | null>(null);

  // Yöneticinin bu öğretmen için hazırladığı sınavlar: girişte kendiliğinden
  // açılır, "Sonra bakarım" denirse üstteki şeritten yeniden açılabilir
  const [oneriler, setOneriler] = useState<SinavOnerisi[]>([]);
  const [acikOneriId, setAcikOneriId] = useState<string | null>(null);
  const acikOneri = oneriler.find((o) => o.id === acikOneriId) ?? null;
  useEffect(() => {
    let iptal = false;
    bekleyenOneriler(teacherId)
      .then((liste) => {
        if (iptal) return;
        setOneriler(liste);
        setAcikOneriId(liste[0]?.id ?? null);
      })
      .catch(() => {
        /* öneri okunamazsa lobi olduğu gibi çalışır */
      });
    return () => {
      iptal = true;
    };
  }, [teacherId]);

  const handleOneriBitti = async (examId: string | null) => {
    const biten = acikOneriId;
    const odev = Boolean(acikOneri?.son_teslim);
    setAcikOneriId(null);
    if (!examId) return; // önizleme: öneri listede kalır
    setOneriler((onceki) => onceki.filter((o) => o.id !== biten));
    setActiveTab('EXAMS');
    setFeedback({ type: 'ok', text: odev ? 'Ödeviniz yayınlandı.' : 'Sınavınız yayınlandı.' });
    await onExamsChanged(examId);
  };

  // Kısa anket: ilk girişte bir kez kendiliğinden açılır, doldurulana kadar
  // üstteki şeritten yeniden açılabilir
  const [anketler, setAnketler] = useState<OgretmenAnketi[]>([]);
  const [acikAnketId, setAcikAnketId] = useState<string | null>(null);
  const [anketTaslaklari, setAnketTaslaklari] = useState<
    Record<string, AnketYanitlari>
  >({});
  const acikAnket = anketler.find((a) => a.id === acikAnketId) ?? null;
  useEffect(() => {
    let iptal = false;
    bekleyenAnketler(teacherId)
      .then((liste) => {
        if (iptal) return;
        setAnketler(liste);
        setAcikAnketId(liste.find((a) => !a.goruldu_at)?.id ?? null);
      })
      .catch(() => {
        /* anket okunamazsa lobi olduğu gibi çalışır */
      });
    return () => {
      iptal = true;
    };
  }, [teacherId]);

  // "+ Yeni Sınav Hazırla" çekmecesi
  const [showCreator, setShowCreator] = useState<boolean>(false);

  // "İlk adımlar" kartı: sınıf, öğrenci ve sınav adımları veriden, yoklama ve
  // sonuç adımları bu cihazda açılan ekranlardan işaretlenir
  const [siniflarOkundu, setSiniflarOkundu] = useState<boolean>(false);
  const [adimKaydi, setAdimKaydi] = useState<IlkAdimKaydi>(() =>
    ilkAdimKaydiniOku(teacherId)
  );
  const sinifAdiRef = useRef<HTMLInputElement>(null);
  const digerSiniflarRef = useRef<HTMLDetailsElement>(null);
  const sinifListesiRef = useRef<HTMLDivElement>(null);

  const loadClassrooms = useCallback(async () => {
    setLoadingRooms(true);
    try {
      const data = await fetchTeacherClassrooms();
      setClassrooms(data);
      setSiniflarOkundu(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sınıflar yüklenemedi.';
      setFeedback({ type: 'err', text: msg });
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  // Kurumumdaki diğer sınıflar: öğretmen katılma isteği gönderir, sınıfın
  // onaylı öğretmenlerinden biri onaylar; onaylanan öğretmen sahip olur.
  const [schoolRooms, setSchoolRooms] = useState<SchoolClassroom[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const loadSchoolRooms = useCallback(async () => {
    try {
      setSchoolRooms(await fetchSchoolClassrooms());
    } catch {
      setSchoolRooms([]);
    }
  }, []);
  useEffect(() => {
    let iptal = false;
    fetchSchoolClassrooms()
      .then((list) => {
        if (!iptal) setSchoolRooms(list);
      })
      .catch(() => {
        /* liste okunamazsa bölüm görünmez */
      });
    return () => {
      iptal = true;
    };
  }, [teacherId]);

  const pendingCount = useMemo(
    () =>
      classrooms.reduce(
        (n, c) => n + c.teachers.filter((t) => t.durum === 'BEKLIYOR').length,
        0
      ),
    [classrooms]
  );

  const runTeacherAction = async (
    key: string,
    action: () => Promise<void>,
    okText: string
  ) => {
    setBusyKey(key);
    setFeedback(null);
    try {
      await action();
      setFeedback({ type: 'ok', text: okText });
      await Promise.all([loadClassrooms(), loadSchoolRooms()]);
    } catch (err) {
      const msg = (err as { message?: string })?.message || 'İşlem yapılamadı.';
      setFeedback({ type: 'err', text: msg });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRequestJoin = (room: SchoolClassroom) =>
    runTeacherAction(
      `join-${room.id}`,
      () => requestClassroomJoin(room.id),
      `"${room.name}" için katılma isteği gönderildi. Sınıfın öğretmeni onaylayınca sınıflarında görünecek.`
    );

  const handleCancelRequest = (room: SchoolClassroom) =>
    runTeacherAction(
      `join-${room.id}`,
      () => leaveClassroom(room.id),
      `"${room.name}" isteği geri alındı.`
    );

  const handleDecide = (
    room: ClassroomWithDetails,
    t: ClassroomTeacher,
    onay: boolean
  ) =>
    runTeacherAction(
      `karar-${room.id}-${t.teacher_id}`,
      () => decideClassroomRequest(room.id, t.teacher_id, onay),
      onay
        ? `${t.full_name} artık "${room.name}" sınıfının öğretmeni.`
        : `${t.full_name} isteği reddedildi.`
    );

  const handleLeaveClassroom = (room: ClassroomWithDetails) => {
    if (
      !window.confirm(
        `"${room.name}" sınıfından ayrılmak istiyor musun? Sınıf ve öğrencileri diğer öğretmenlerde kalır.`
      )
    ) {
      return;
    }
    void runTeacherAction(
      `ayril-${room.id}`,
      () => leaveClassroom(room.id),
      `"${room.name}" sınıfından ayrıldın.`
    );
  };

  const handleRemoveTeacher = (room: ClassroomWithDetails, t: ClassroomTeacher) => {
    if (
      !window.confirm(
        `${t.full_name} adlı öğretmeni "${room.name}" sınıfından çıkarmak istiyor musun?`
      )
    ) {
      return;
    }
    void runTeacherAction(
      `cikar-${room.id}-${t.teacher_id}`,
      () => removeClassroomTeacher(room.id, t.teacher_id),
      `${t.full_name} sınıftan çıkarıldı.`
    );
  };

  const loadTeacherInvites = useCallback(async () => {
    if (!supabase) return;
    setLoadingInvites(true);
    try {
      const { data, error } = await supabase
        .from('teacher_invites')
        .select('id, code, expires_at, used_at, created_at, school:schools(ad)')
        .eq('created_by', teacherId)
        .order('created_at', { ascending: false })
        .limit(12);

      if (error) throw error;
      setInvites(
        (data ?? []).map(({ school, ...satir }) => ({
          ...satir,
          kurum: (Array.isArray(school) ? school[0] : school)?.ad ?? null,
        })) as TeacherInviteRow[]
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Davet kodları yüklenemedi.';
      setFeedback({ type: 'err', text: msg });
    } finally {
      setLoadingInvites(false);
    }
  }, [teacherId]);

  useEffect(() => {
    loadClassrooms();
  }, [loadClassrooms]);

  useEffect(() => {
    if (showInviteModal) {
      loadTeacherInvites();
    }
  }, [showInviteModal, loadTeacherInvites]);

  const roomNameMap = useMemo(() => {
    const map = new Map<string, ClassroomWithDetails>();
    classrooms.forEach((c) => map.set(c.id, c));
    return map;
  }, [classrooms]);

  const cokKurum = useMemo(() => cokKurumlu(classrooms), [classrooms]);
  const digerCokKurum =
    new Set(schoolRooms.map((r) => r.school_name)).size > 1;

  const myClassroomIds = useMemo(
    () => new Set(classrooms.map((c) => c.id)),
    [classrooms]
  );

  // Öğretmen kendi hazırladığı ve kendi sınıflarına atanmış sınavları görür;
  // admin hepsini (veritabanı kuralı da aynı:
  // supabase/sql/2026-12-16_ogretmen_sinifina_atanan_sinav.sql)
  const visibleExams = useMemo(() => {
    if (isAdmin) return exams;
    return exams.filter(
      (ex) =>
        ex.owner_id === teacherId ||
        getAssignedClassIds(ex).some((cid) => myClassroomIds.has(cid))
    );
  }, [exams, isAdmin, teacherId, myClassroomIds]);

  // Sınıfına atanmış ama başkasının hazırladığı sınavı öğretmen değiştiremez
  // (veritabanı kuralı da aynı: supabase/sql/2026-12-14_sinav_sahipligi.sql)
  const canManageExam = (ex: Exam) => isAdmin || ex.owner_id === teacherId;

  const totalStudents = useMemo(
    () => classrooms.reduce((sum, c) => sum + c.members.length, 0),
    [classrooms]
  );

  // =========================================================================
  // ORTAK AKSİYONLAR
  // =========================================================================

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      setFeedback({ type: 'err', text: `Kopyalanamadı, kod: ${text}` });
    }
  };

  // Tek kurumu olan öğretmene hangisi diye sorulmaz
  const davetKurumu =
    davetHedefi !== 'KENDI'
      ? null
      : myKurumlar.length === 1
        ? myKurumlar[0]
        : (myKurumlar.find((k) => k.id === davetKurumId) ?? null);
  const davetHazir = davetHedefi === 'BASKA' || davetKurumu !== null;

  const handleCreateTeacherInvite = async () => {
    if (!supabase || !davetHazir) return;
    setCreatingInvite(true);
    setFeedback(null);
    try {
      const { data, error } = await supabase.rpc('create_teacher_invite', {
        p_hours: inviteHours,
        p_school_id: davetKurumu?.id ?? null,
      });
      if (error) throw error;

      const res = data as CreateInviteRpcResponse | null;
      if (!res?.ok || !res.code) {
        throw new Error(res?.error ?? 'Davet kodu üretilemedi.');
      }

      setFeedback({
        type: 'ok',
        text: `Tek kullanımlık davet kodu üretildi: ${res.code}${
          davetKurumu ? ` (${davetKurumu.ad})` : ''
        }`,
      });
      if (res.expires_at) {
        setOgretmenDaveti({
          kod: res.code,
          sonZaman: res.expires_at,
          kurum: davetKurumu?.ad ?? null,
        });
      }
      setDavetHedefi(null);
      await loadTeacherInvites();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Davet kodu üretilemedi.',
      });
    } finally {
      setCreatingInvite(false);
    }
  };

  // Sınav Ayarları Modalını aç / kaydet
  const openSettingsModal = (ex: Exam) => {
    setSettingsExam(ex);
    setAyarHatasi(null);
    setDraftTitle(ex.title);
    setDraftStatus((ex.status ?? 'PUBLISHED').toUpperCase() as ExamStatus);
    setDraftAllowGuests(ex.allow_guests ?? true);
    setDraftClassIds(getAssignedClassIds(ex));
    setDraftStartsAt(toDatetimeLocalValue(ex.starts_at));
    setDraftEndsAt(toDatetimeLocalValue(ex.ends_at));
  };

  const toggleDraftClass = (classroomId: string) => {
    setAyarHatasi(null);
    setDraftClassIds((prev) =>
      prev.includes(classroomId)
        ? prev.filter((id) => id !== classroomId)
        : [...prev, classroomId]
    );
  };

  const handleSaveAllExamSettings = async () => {
    if (!settingsExam) return;

    const ad = draftTitle.trim();
    if (!ad) {
      setAyarHatasi(ayarOdev ? 'Ödevin adını yaz.' : 'Sınavın adını yaz.');
      return;
    }

    const startsIso = fromDatetimeLocalValue(draftStartsAt);
    const endsIso = fromDatetimeLocalValue(draftEndsAt);
    // Son teslimi olmayan ödevin cevapları ilk teslimde açılırdı
    if (ayarOdev && !endsIso) {
      setAyarHatasi('Son teslim gününü ve saatini gir.');
      return;
    }
    if (ayarOdev && draftClassIds.length === 0) {
      setAyarHatasi('Ödevi vereceğin en az bir sınıf seç.');
      return;
    }
    const eskiSiniflar = getAssignedClassIds(settingsExam);
    // Sınıfsız sınavı hiçbir öğrenci göremez; taslak ve arşiv sınıfsız kalabilir.
    // Sınıfı silinmiş, bitmiş sınavın adı da sınıf seçmeden düzeltilebilir.
    const sinifsizBitmis =
      eskiSiniflar.length === 0 &&
      getExamScheduleState({ starts_at: startsIso, ends_at: endsIso }).phase ===
        'ENDED';
    if (
      ONLY_ASSIGNED_EXAMS &&
      !ayarOdev &&
      draftStatus === 'PUBLISHED' &&
      draftClassIds.length === 0 &&
      !sinifsizBitmis
    ) {
      setAyarHatasi('Sınavı vereceğin en az bir sınıf seç.');
      return;
    }
    if (startsIso && endsIso && new Date(endsIso) <= new Date(startsIso)) {
      setAyarHatasi(
        ayarOdev
          ? 'Son teslim, açılıştan sonra olmalı.'
          : 'Bitiş saati başlangıç saatinden sonra olmalıdır.'
      );
      return;
    }

    // Yalnızca değişen alanlar yazılır: adı düzeltmek, sayfa açıkken başka
    // yerden güncellenmiş saati ya da sınıf atamasını eski hâline döndürmesin
    const degisen: Parameters<typeof updateExamSettings>[1] = {};
    if (ad !== settingsExam.title) degisen.title = ad;
    if (draftStatus !== (settingsExam.status ?? 'PUBLISHED').toUpperCase()) {
      degisen.status = draftStatus;
    }
    if (draftAllowGuests !== (settingsExam.allow_guests ?? true)) {
      degisen.allow_guests = draftAllowGuests;
    }
    if (draftStartsAt !== toDatetimeLocalValue(settingsExam.starts_at)) {
      degisen.starts_at = startsIso;
    }
    if (draftEndsAt !== toDatetimeLocalValue(settingsExam.ends_at)) {
      degisen.ends_at = endsIso;
    }
    const siniflarDegisti =
      eskiSiniflar.length !== draftClassIds.length ||
      draftClassIds.some((id) => !eskiSiniflar.includes(id));

    setSavingSettings(true);
    setAyarHatasi(null);
    setFeedback(null);
    try {
      // Bağlantı arada koparsa sınav yayında ama sınıfsız kalmasın: yayına
      // alırken önce sınıflar, yayından kaldırırken önce durum yazılır
      const onceSiniflar = draftStatus === 'PUBLISHED';
      if (siniflarDegisti && onceSiniflar) {
        await setExamClassrooms(settingsExam.id, draftClassIds);
      }
      if (Object.keys(degisen).length > 0) {
        await updateExamSettings(settingsExam.id, degisen);
      }
      if (siniflarDegisti && !onceSiniflar) {
        await setExamClassrooms(settingsExam.id, draftClassIds);
      }
      setSettingsExam(null);
      setFeedback({
        type: 'ok',
        text: `"${ad}" ${ayarOdev ? 'ödev' : 'sınav'} ayarları güncellendi.`,
      });
      await onExamsChanged();
    } catch (err) {
      setAyarHatasi(
        err instanceof Error ? err.message : 'Ayarlar kaydedilemedi.'
      );
    } finally {
      setSavingSettings(false);
    }
  };

  // Sınıf işlemleri
  const handleCreateClassroom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClassName.trim()) return;
    if (myKurumlar.length > 0 && !newSchoolId) {
      setFeedback({
        type: 'err',
        text: 'Sınıfın hangi kurum adına açıldığını seçin.',
      });
      return;
    }

    setCreatingRoom(true);
    setFeedback(null);
    try {
      await createClassroom({
        teacherId,
        name: newClassName,
        grade: newGrade ? Number(newGrade) : null,
        schoolId: newSchoolId || null,
      });
      setNewClassName('');
      setFeedback({
        type: 'ok',
        text: 'Sınıf oluşturuldu ve anlamlı davet kodu üretildi.',
      });
      await loadClassrooms();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Sınıf oluşturulamadı.';
      setFeedback({ type: 'err', text: msg });
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleRegenerateCode = async (room: ClassroomWithDetails) => {
    if (
      !window.confirm(
        `"${room.name}" sınıfının davet kodunu yenilemek istiyor musun? Eski kod geçersiz olur.`
      )
    ) {
      return;
    }
    try {
      const nextCode = await regenerateClassroomCode(room.id, room.name);
      setClassrooms((prev) =>
        prev.map((c) => (c.id === room.id ? { ...c, invite_code: nextCode } : c))
      );
      setFeedback({
        type: 'ok',
        text: `"${room.name}" yeni davet kodu: ${nextCode}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Kod yenilenemedi.';
      setFeedback({ type: 'err', text: msg });
    }
  };

  const handleDeleteClassroom = async (room: ClassroomWithDetails) => {
    if (
      !window.confirm(
        `"${room.name}" sınıfını silmek istediğine emin misin? Öğrenci hesapları silinmez.`
      )
    ) {
      return;
    }
    try {
      await deleteClassroom(room.id);
      setClassrooms((prev) => prev.filter((c) => c.id !== room.id));
      setFeedback({ type: 'ok', text: `"${room.name}" sınıfı silindi.` });
      await onExamsChanged();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sınıf silinemedi.';
      setFeedback({ type: 'err', text: msg });
    }
  };

  const handleRemoveStudent = async (
    classroomId: string,
    studentId: string,
    studentName: string
  ) => {
    if (
      !window.confirm(
        `${studentName} adlı öğrenciyi bu sınıftan çıkarmak istiyor musun?`
      )
    ) {
      return;
    }
    try {
      await removeStudentFromClassroom(classroomId, studentId);
      setClassrooms((prev) =>
        prev.map((c) =>
          c.id === classroomId
            ? {
                ...c,
                members: c.members.filter((m) => m.student_id !== studentId),
              }
            : c
        )
      );
      setFeedback({ type: 'ok', text: `${studentName} sınıftan çıkarıldı.` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Öğrenci çıkarılamadı.';
      setFeedback({ type: 'err', text: msg });
    }
  };

  const handleExamCreated = async (
    examId: string,
    questionCount: number,
    odev: boolean
  ) => {
    setShowCreator(false);
    setActiveTab('EXAMS');
    setFeedback({
      type: 'ok',
      text: odev
        ? `Yeni ödev (${questionCount} soru) yayınlandı. Kimlerin yaptığını kartındaki “Yapanlar” düğmesinden görebilirsin.`
        : `Yeni sınav (${questionCount} soru) yayınlandı, sınav kodu hazır.`,
    });
    await onExamsChanged(examId);
    setMesajSinavId(examId);
  };

  const mesajSinavi = visibleExams.find((ex) => ex.id === mesajSinavId) ?? null;

  // =========================================================================
  // İLK ADIMLAR
  // =========================================================================

  const adimlar =
    isAdmin || !examsLoaded || !siniflarOkundu
      ? null
      : ilkAdimlar({
          teacherId,
          siniflar: classrooms,
          kurumdakiSiniflar: schoolRooms,
          sinavlar: exams,
          kayit: adimKaydi,
          simdiMs: serverNow(),
        });

  const adimKaydet = (degisen: IlkAdimKaydi) => {
    const yeni = { ...adimKaydi, ...degisen };
    setAdimKaydi(yeni);
    ilkAdimKaydiniYaz(teacherId, yeni);
  };

  // Kapatırken de bakılır: bekleme odası açıkken sınavın saati gelmiş olabilir
  const yoklamayiIsaretle = (ex: Exam) => {
    if (getExamScheduleState(ex).phase !== 'UPCOMING') {
      adimKaydet({ yoklama: true });
    }
  };
  const yoklamayiAc = (ex: Exam) => {
    setAttendanceExam(ex);
    yoklamayiIsaretle(ex);
  };
  const yoklamayiKapat = () => {
    if (attendanceExam) yoklamayiIsaretle(attendanceExam);
    setAttendanceExam(null);
  };

  const analiziAc = (ex: Exam) => {
    if (sonucuHazir(ex)) adimKaydet({ sonuc: true });
    onOpenAnalytics(ex.id);
  };

  const adimiAc = (adim: IlkAdim) => {
    if (adim.id === 'SINAV') setShowCreator(true);
    else if (adim.id === 'YOKLAMA' && adim.sinav) yoklamayiAc(adim.sinav);
    else if (adim.id === 'SONUC' && adim.sinav) analiziAc(adim.sinav);
    else if (adim.sinif) setDavetSinifi(adim.sinif);
    else {
      // Sekme hemen çizilir ki aşağıdaki hedef bulunabilsin
      flushSync(() => setActiveTab('CLASSROOMS'));
      const digerSiniflar = digerSiniflarRef.current;
      if (adim.id === 'OGRENCI') {
        sinifListesiRef.current?.scrollIntoView({ behavior: 'smooth' });
      } else if (digerSiniflar) {
        digerSiniflar.open = true;
        digerSiniflar.scrollIntoView({ behavior: 'smooth' });
      } else {
        sinifAdiRef.current?.focus();
      }
    }
  };

  return (
    <div className="max-w-7xl mx-auto p-5 sm:p-6 space-y-5">
      {/* KOMPAKT ÜST KARŞILAMA ŞERİDİ */}
      <header className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white px-6 py-5 rounded-2xl shadow-lg border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
            Hoş geldin, {teacherName}
          </h1>
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-300 font-semibold">
            <span>
              <strong className="text-white">{visibleExams.length}</strong> Sınav
            </span>
            <span className="text-slate-600">•</span>
            <span>
              <strong className="text-indigo-300">{classrooms.length}</strong>{' '}
              Sınıf
            </span>
            <span className="text-slate-600">•</span>
            <span>
              <strong className="text-emerald-300">{totalStudents}</strong>{' '}
              Öğrenci
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowInviteModal(true)}
            className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-200 text-xs sm:text-sm font-extrabold cursor-pointer transition-colors"
          >
            🔑 Davet Kodu
          </button>

          {visibleExams.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setSmartboardModalExamId(visibleExams[0]?.id ?? null);
                setShowSmartboardModal(true);
              }}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-indigo-200 text-xs sm:text-sm font-extrabold cursor-pointer transition-colors"
            >
              🖥 Tahta Kodu
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowCreator((prev) => !prev)}
            className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs sm:text-sm font-black shadow-md shadow-emerald-500/20 cursor-pointer transition-colors"
          >
            {showCreator ? '✕ Oluşturucuyu Kapat' : '+ Yeni Sınav Hazırla'}
          </button>
        </div>
      </header>

      {/* HAZIR SINAV ÖNERİLERİ */}
      {oneriler.map((o) => (
        <div
          key={o.id}
          className="px-4 py-3 rounded-2xl border border-rose-200 bg-rose-50 flex flex-wrap items-center justify-between gap-3"
        >
          <p className="text-sm font-bold text-rose-950">
            💐 {o.onizleme ? `Önizleme (${o.mesaj.hitap ?? 'öğretmen'}): ` : 'Sizin için hazırlandı: '}
            {o.baslik}
          </p>
          <button
            type="button"
            onClick={() => setAcikOneriId(o.id)}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer transition-colors"
          >
            Aç
          </button>
        </div>
      ))}
      {acikOneri && (
        <SinavOnerisiEkrani
          key={acikOneri.id}
          oneri={acikOneri}
          siniflar={classrooms}
          yonetici={isAdmin}
          simdi={serverNow}
          sorulariGetir={fetchPoolQuestionsByIds}
          yayinla={oneriyiYayinla}
          onKapat={() => setAcikOneriId(null)}
          onBitti={(examId) => void handleOneriBitti(examId)}
        />
      )}

      {/* KISA ANKET */}
      {anketler.map((a) => (
        <div
          key={a.id}
          className="px-4 py-3 rounded-2xl border border-indigo-200 bg-indigo-50 flex flex-wrap items-center justify-between gap-3"
        >
          <p className="text-sm font-bold text-indigo-950">
            {a.onizleme
              ? `Önizleme (${a.mesaj.hitap ?? 'öğretmen'}): `
              : 'Görüşünüzü bekliyoruz: '}
            {a.baslik}
          </p>
          <button
            type="button"
            onClick={() => setAcikAnketId(a.id)}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold cursor-pointer transition-colors"
          >
            Anketi aç
          </button>
        </div>
      ))}
      {acikAnket && !acikOneri && (
        <AnketEkrani
          key={acikAnket.id}
          anket={acikAnket}
          taslak={anketTaslaklari[acikAnket.id]}
          goruldu={anketGoruldu}
          gonder={anketiYanitla}
          onKapat={(taslak) => {
            setAnketTaslaklari((onceki) => ({ ...onceki, [acikAnket.id]: taslak }));
            setAcikAnketId(null);
          }}
          onBitti={() => {
            setAcikAnketId(null);
            // Önizleme listede kalır, yeniden bakılabilir
            if (acikAnket.onizleme) return;
            setAnketler((onceki) => onceki.filter((a) => a.id !== acikAnket.id));
          }}
        />
      )}

      {/* İLK ADIMLAR: sınav hazırlanırken yer kaplamaz */}
      {adimlar && !showCreator && (
        <IlkAdimlar
          adimlar={adimlar}
          kucuk={Boolean(adimKaydi.kucuk)}
          onKucult={(kucuk) => adimKaydet({ kucuk })}
          onAc={adimiAc}
          onKapat={() => adimKaydet({ kapandi: true })}
        />
      )}

      {mesajSinavi && (
        <SinavMesajiPenceresi
          key={mesajSinavi.id}
          sinav={mesajSinavi}
          siniflar={getAssignedClassIds(mesajSinavi)
            .map((cid) => roomNameMap.get(cid))
            .filter((c) => c !== undefined)
            .map((c) => ({ ad: c.name, kod: c.invite_code }))}
          onKapat={() => setMesajSinavId(null)}
        />
      )}

      {/* BİLDİRİM */}
      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-bold flex items-center justify-between ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline cursor-pointer"
          >
            Kapat
          </button>
        </div>
      )}

      {/* ADIM ADIM SINAV HAZIRLAMA */}
      {showCreator && (
        <ExamWizard
          teacherId={teacherId}
          classrooms={classrooms}
          isAdmin={isAdmin}
          onClose={() => setShowCreator(false)}
          onCreated={handleExamCreated}
          onOpenJsonImport={isAdmin ? onOpenJsonImport : undefined}
        />
      )}

      {/* TEMİZ SEKMELİ GEZİNTİ ÇUBUĞU */}
      <div className="flex items-center gap-6 border-b border-slate-200 px-1">
        <button
          type="button"
          onClick={() => setActiveTab('EXAMS')}
          className={`pb-3 text-sm font-extrabold border-b-2 transition-colors cursor-pointer ${
            activeTab === 'EXAMS'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Sınavlarım ({visibleExams.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('CLASSROOMS')}
          className={`pb-3 text-sm font-extrabold border-b-2 transition-colors cursor-pointer ${
            activeTab === 'CLASSROOMS'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Sınıflarım ({classrooms.length})
          {pendingCount > 0 && (
            <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-black align-middle">
              {pendingCount} istek
            </span>
          )}
        </button>
      </div>

      {/* =================================================================== */}
      {/* SEKME 1: SINAVLARIM — 3 SÜTUNLU KOMPAKT KART IZGARASI               */}
      {/* =================================================================== */}
      {activeTab === 'EXAMS' ? (
        visibleExams.length === 0 ? (
          <div className="bg-white p-10 rounded-2xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
            Henüz sınav bulunmuyor. Sağ üstten{' '}
            <strong>+ Yeni Sınav Hazırla</strong> butonuna basarak ilk sınavını
            oluşturabilirsin.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleExams.map((ex) => {
              const assignedIds = getAssignedClassIds(ex);
              // Yalnızca birden çok kurum görene: "5-A" hangi okulun?
              const atananKurumlar = cokKurum
                ? siniflariKurumlaraAyir(
                    assignedIds.flatMap((cid) => roomNameMap.get(cid) ?? [])
                  ).flatMap((b) => b.kurum?.ad ?? [])
                : [];
              const canManage = canManageExam(ex);
              const status = (ex.status ?? 'PUBLISHED').toUpperCase();
              const scheduleState = getExamScheduleState(ex);
              const odev = odevMi(ex);
              const scheduleLabel =
                odev && ex.ends_at && scheduleState.phase !== 'UPCOMING'
                  ? `Son teslim: ${gunVeSaat(ex.ends_at)}`
                  : formatScheduleWindow(ex.starts_at, ex.ends_at);
              const officialCount = ex.official_count ?? 0;
              const guestCount = ex.guest_count ?? 0;
              const totalCount = officialCount + guestCount;
              const isCopied = copiedKey === `exam-${ex.id}`;
              const mesajVar =
                status === 'PUBLISHED' && scheduleState.phase !== 'ENDED';

              return (
                <div
                  key={ex.id}
                  className="bg-white rounded-2xl border border-slate-200 hover:border-indigo-300 shadow-xs p-4 flex flex-col justify-between gap-3.5 transition-all"
                >
                  <div className="space-y-2.5">
                    {/* ÜST SATIR: KOD (TIKLA KOPYALA) + DURUM + TAHTA KODU + AYARLAR */}
                    <div className="flex items-center justify-between gap-2">
                      {ex.exam_code ? (
                        <button
                          type="button"
                          title="Sınav kodunu kopyala"
                          onClick={() =>
                            handleCopy(`exam-${ex.id}`, ex.exam_code!)
                          }
                          className={`font-mono text-[11px] font-black px-2.5 py-1 rounded-full tracking-wider cursor-pointer transition-colors ${
                            isCopied
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-900 hover:bg-indigo-900 text-indigo-100'
                          }`}
                        >
                          {isCopied ? '✓ Kopyalandı' : ex.exam_code}
                        </button>
                      ) : (
                        <span className="text-[11px] font-bold text-slate-400">
                          Kodsuz
                        </span>
                      )}

                      <div className="flex items-center gap-1">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                            status === 'PUBLISHED'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : status === 'DRAFT'
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-slate-100 text-slate-600 border border-slate-200'
                          }`}
                        >
                          <span>
                            {status === 'PUBLISHED'
                              ? 'Yayında'
                              : status === 'DRAFT'
                                ? 'Taslak'
                                : 'Arşiv'}
                          </span>
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              status === 'PUBLISHED'
                                ? 'bg-emerald-500'
                                : status === 'DRAFT'
                                  ? 'bg-amber-500'
                                  : 'bg-slate-400'
                            }`}
                          />
                        </span>

                        <button
                          type="button"
                          title="Bu sınav için 5 haneli Akıllı Tahta kodu üret"
                          onClick={() => {
                            setSmartboardModalExamId(ex.id);
                            setShowSmartboardModal(true);
                          }}
                          className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-600 hover:text-indigo-800 text-[11px] font-bold cursor-pointer transition-colors"
                        >
                          🖥
                        </button>

                        {canManage && (
                          <button
                            type="button"
                            title={
                              odev
                                ? 'Ödev ayarları (Ad, sınıf, son teslim, durum)'
                                : 'Sınav ayarları (Ad, sınıf, saat, durum)'
                            }
                            onClick={() => openSettingsModal(ex)}
                            className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 text-[11px] font-bold cursor-pointer transition-colors"
                          >
                            ⚙
                          </button>
                        )}
                      </div>
                    </div>

                    {/* BAŞLIK VE KATILIM ÖZETİ */}
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900 leading-snug line-clamp-2 min-h-[2.4rem]">
                        {ex.title}
                      </h3>
                      <p className="text-[11px] font-semibold text-slate-500 mt-1">
                        <span className="text-emerald-700 font-bold">
                          {officialCount} Resmi
                        </span>{' '}
                        •{' '}
                        <span className="text-fuchsia-700 font-bold">
                          {guestCount} Misafir
                        </span>
                        {ex.grade ? ` • ${ex.grade}. Sınıf` : ''}
                      </p>
                    </div>

                    {/* ŞUBE VE SAAT ROZETLERİ */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {odev && (
                        <span className="px-2 py-0.5 rounded-md bg-violet-600 text-white text-[10px] font-extrabold">
                          Ödev
                        </span>
                      )}
                      {atananKurumlar.length > 0 && (
                        <p className="w-full text-[11px] font-bold text-slate-600">
                          {atananKurumlar.length > 2
                            ? `${atananKurumlar.length} kurum`
                            : atananKurumlar.join(' · ')}
                        </p>
                      )}
                      {assignedIds.length === 0 ? (
                        <button
                          type="button"
                          disabled={!canManage}
                          onClick={() => openSettingsModal(ex)}
                          className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-bold enabled:cursor-pointer enabled:hover:bg-amber-100"
                        >
                          {ONLY_ASSIGNED_EXAMS
                            ? 'Sınıf seçilmedi'
                            : 'Türkiye Geneli'}
                        </button>
                      ) : (
                        assignedIds.map((cid) => (
                          <button
                            key={cid}
                            type="button"
                            disabled={!canManage}
                            onClick={() => openSettingsModal(ex)}
                            className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-100 text-indigo-800 text-[10px] font-bold enabled:cursor-pointer enabled:hover:bg-indigo-100"
                          >
                            {roomNameMap.get(cid)?.name ?? 'Sınıf'}
                          </button>
                        ))
                      )}

                      {scheduleLabel ? (
                        <button
                          type="button"
                          disabled={!canManage}
                          onClick={() => openSettingsModal(ex)}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold enabled:cursor-pointer ${
                            scheduleState.phase === 'UPCOMING'
                              ? 'bg-amber-100 text-amber-950'
                              : scheduleState.phase === 'LIVE'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          🕒 {scheduleLabel}
                        </button>
                      ) : !canManage ? null : (
                        <button
                          type="button"
                          onClick={() => openSettingsModal(ex)}
                          className="px-2 py-0.5 rounded-md bg-slate-100 enabled:hover:bg-slate-200 text-slate-500 text-[10px] font-semibold enabled:cursor-pointer"
                        >
                          + Saat
                        </button>
                      )}
                    </div>
                  </div>

                  {/* ALT KOMPAKT BUTON SATIRI */}
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => onPreviewExam(ex.id)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-bold cursor-pointer transition-colors"
                    >
                      Önizle
                    </button>

                    {assignedIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => yoklamayiAc(ex)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                          scheduleState.phase === 'UPCOMING' && !odev
                            ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-900'
                            : 'bg-white hover:bg-amber-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        {odev
                          ? 'Yapanlar'
                          : scheduleState.phase === 'UPCOMING'
                            ? 'Bekleme'
                            : 'Yoklama'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => analiziAc(ex)}
                      className="flex-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold shadow-xs cursor-pointer transition-colors text-center"
                    >
                      Analizi Aç{totalCount > 0 ? ` (${totalCount})` : ''}
                    </button>
                  </div>

                  {mesajVar && (
                    <button
                      type="button"
                      onClick={() => setMesajSinavId(ex.id)}
                      className="w-full px-3 py-2 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-[11px] font-bold cursor-pointer transition-colors"
                    >
                      WhatsApp mesajını gör
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : (
        /* ================================================================= */
        /* SEKME 2: SINIFLARIM — YENİ SINIF SATIRI + 3 SÜTUNLU KARTLAR       */
        /* ================================================================= */
        <section className="space-y-4">
          <form
            onSubmit={handleCreateClassroom}
            className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center gap-3"
          >
            <input
              ref={sinifAdiRef}
              type="text"
              required
              placeholder="Yeni sınıf adı (Örn: 5-D Matematik veya 8-A LGS)"
              value={newClassName}
              onChange={(e) => setNewClassName(e.target.value)}
              className="flex-1 rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
            <select
              aria-label="Sınıfın kurumu"
              value={newSchoolId}
              onChange={(e) => {
                if (e.target.value === '__yeni') {
                  setShowKurumFormu(true);
                  return;
                }
                setNewSchoolId(e.target.value);
              }}
              className="w-full sm:w-56 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-800"
            >
              <option value="">
                {myKurumlar.length > 0 ? 'Kurum seçin' : 'Kurum yok'}
              </option>
              {myKurumlar.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.ad}
                </option>
              ))}
              <option value="__yeni">+ Yeni kurum ekle</option>
            </select>
            <select
              value={newGrade}
              onChange={(e) => setNewGrade(e.target.value)}
              className="w-full sm:w-40 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-800"
            >
              <option value="5">5. Sınıf</option>
              <option value="6">6. Sınıf</option>
              <option value="7">7. Sınıf</option>
              <option value="8">8. Sınıf (LGS)</option>
            </select>
            <button
              type="submit"
              disabled={creatingRoom || !newClassName.trim()}
              className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs sm:text-sm font-bold cursor-pointer shrink-0"
            >
              {creatingRoom ? 'Ekleniyor...' : '+ Sınıf Oluştur'}
            </button>
          </form>

          {showKurumFormu && (
            <div className="bg-white p-4 rounded-2xl border border-indigo-200 shadow-xs max-w-md space-y-2">
              <h3 className="text-sm font-extrabold text-slate-900">
                Yeni kurum ekle
              </h3>
              <p className="text-[11px] text-slate-500">
                Çalıştığınız başka bir okul, kurs ya da çalışma salonu.
              </p>
              <KurumFormu
                onKaydet={async (g) => {
                  const yeni = await addMySchool(g);
                  setMyKurumlar((onceki) =>
                    [...onceki.filter((k) => k.id !== yeni.id), yeni].sort(
                      (a, b) => a.ad.localeCompare(b.ad, 'tr')
                    )
                  );
                  setNewSchoolId(yeni.id);
                  setShowKurumFormu(false);
                }}
                onVazgec={() => setShowKurumFormu(false)}
              />
            </div>
          )}

          <KurumYonetimi
            key={kurumSurumu}
            teacherId={teacherId}
            kurumlar={myKurumlar}
            onDegisti={() => {
              void loadClassrooms();
            }}
          />

          {schoolRooms.length > 0 && (
            <details
              ref={digerSiniflarRef}
              className="scroll-mt-24 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs"
            >
              <summary className="text-sm font-extrabold text-slate-900 cursor-pointer select-none">
                Kurumumdaki diğer sınıflar ({schoolRooms.length})
              </summary>
              <p className="mt-1 text-[11px] text-slate-500">
                Aynı kurumdaki bir sınıfa öğretmen olarak katılabilirsin;
                öğrencilere yeni kod gerekmez. Sınıfın öğretmenlerinden biri
                onaylayınca sınıf senin de olur.
              </p>
              <ul className="mt-3 space-y-2">
                {schoolRooms.map((r, i) => (
                  <React.Fragment key={r.id}>
                    {/* Liste kurum adına göre sıralı gelir */}
                    {digerCokKurum &&
                      r.school_name !== schoolRooms[i - 1]?.school_name && (
                        <li className="pt-1 text-xs font-extrabold text-slate-700">
                          {r.school_name}
                        </li>
                      )}
                    <li className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900">
                          {r.name}
                          {r.grade ? ` • ${r.grade}. Sınıf` : ''}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {digerCokKurum ? '' : `${r.school_name} • `}
                          {r.teachers ?? 'Öğretmen'} • {r.member_count} öğrenci
                        </p>
                      </div>
                      {r.my_status === 'BEKLIYOR' ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[11px] font-bold text-amber-700">
                            Onay bekliyor
                          </span>
                          <button
                            type="button"
                            disabled={busyKey === `join-${r.id}`}
                            onClick={() => handleCancelRequest(r)}
                            className="px-2 py-1 rounded-lg bg-white border border-slate-300 text-slate-600 text-[11px] font-bold cursor-pointer disabled:opacity-40"
                          >
                            Geri al
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={busyKey === `join-${r.id}`}
                          onClick={() => handleRequestJoin(r)}
                          className="shrink-0 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-40"
                        >
                          Katılma isteği gönder
                        </button>
                      )}
                    </li>
                  </React.Fragment>
                ))}
              </ul>
            </details>
          )}

          {/* "Sınıflarıma git" buraya kaydırır; mb-0: listenin üstüne ikinci boşluk girmesin */}
          <div ref={sinifListesiRef} className="mb-0 scroll-mt-24" />
          {/* Yenilenirken liste yerinde kalır: açık bölümler kapanmasın */}
          {loadingRooms && classrooms.length === 0 ? (
            <div className="bg-white p-6 rounded-2xl border border-slate-200 text-center text-xs font-bold text-slate-500">
              Sınıflar yükleniyor...
            </div>
          ) : classrooms.length === 0 ? (
            <div className="bg-white/80 p-8 rounded-2xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
              Henüz kayıtlı bir sınıfın yok. Yukarıdan ilk sınıfını oluşturup
              anlamlı davet kodunu öğrencilerle paylaşabilirsin.
            </div>
          ) : (
            <SinifListesi
              siniflar={classrooms}
              yonetici={isAdmin}
              kurumlar={myKurumlar}
              sinifKarti={(room) => (
                <div
                  key={room.id}
                  className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4 flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-base font-extrabold text-slate-900">
                            {room.name}
                          </h3>
                          {room.grade && (
                            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-100 text-[10px] font-bold">
                              {room.grade}. Sınıf
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {room.teacher_name} •{' '}
                          {isAdmin ||
                          room.teachers.some(
                            (t) =>
                              t.teacher_id === teacherId && t.durum === 'ONAYLI'
                          ) ? (
                            <button
                              type="button"
                              onClick={() => setOgrenciListesiSinif(room)}
                              title="Öğrenci listesini aç"
                              className="px-1.5 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 font-bold cursor-pointer"
                            >
                              {room.members.length} öğrenci
                            </button>
                          ) : (
                            <strong>{room.members.length} öğrenci</strong>
                          )}
                        </p>
                        <p className="text-[11px] font-semibold text-indigo-700 mt-0.5">
                          {room.kurum?.ad ?? 'Kurum seçilmemiş'}
                        </p>
                      </div>

                      {!isAdmin &&
                      !room.teachers.some(
                        (t) => t.teacher_id === teacherId && t.durum === 'ONAYLI'
                      ) ? (
                        // Kurum yöneticisi: sınıfın öğretmeni değil, silemez
                        <span className="px-2 py-1 rounded-lg bg-violet-50 text-violet-700 border border-violet-200 text-[10px] font-bold shrink-0">
                          Kurum yöneticisi
                        </span>
                      ) : room.teachers.filter((t) => t.durum === 'ONAYLI').length > 1 &&
                      room.teachers.some((t) => t.teacher_id === teacherId) ? (
                        <button
                          type="button"
                          disabled={busyKey === `ayril-${room.id}`}
                          onClick={() => handleLeaveClassroom(room)}
                          className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer shrink-0"
                        >
                          Ayrıl
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleDeleteClassroom(room)}
                          className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold cursor-pointer"
                        >
                          Sil
                        </button>
                      )}
                    </div>

                    {(room.teachers.filter((t) => t.durum === 'ONAYLI').length > 1 ||
                      !room.teachers.some((t) => t.teacher_id === teacherId)) && (
                      <div className="flex flex-wrap gap-1.5">
                        {room.teachers
                          .filter((t) => t.durum === 'ONAYLI')
                          .map((t) => (
                            <span
                              key={t.teacher_id}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold"
                            >
                              {t.full_name}
                              {t.teacher_id === teacherId ? ' (sen)' : ''}
                              {t.teacher_id !== teacherId && (
                                <button
                                  type="button"
                                  aria-label={`${t.full_name} sınıftan çıkar`}
                                  disabled={busyKey === `cikar-${room.id}-${t.teacher_id}`}
                                  onClick={() => handleRemoveTeacher(room, t)}
                                  className="text-slate-400 hover:text-rose-600 font-black cursor-pointer"
                                >
                                  ×
                                </button>
                              )}
                            </span>
                          ))}
                      </div>
                    )}

                    {room.teachers
                      .filter((t) => t.durum === 'BEKLIYOR')
                      .map((t) => (
                        <div
                          key={t.teacher_id}
                          className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs space-y-2"
                        >
                          <p className="font-bold text-amber-900">
                            {t.full_name} bu sınıfa öğretmen olarak katılmak
                            istiyor.
                          </p>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={busyKey === `karar-${room.id}-${t.teacher_id}`}
                              onClick={() => handleDecide(room, t, true)}
                              className="flex-1 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-40"
                            >
                              Onayla
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === `karar-${room.id}-${t.teacher_id}`}
                              onClick={() => handleDecide(room, t, false)}
                              className="flex-1 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-[11px] font-bold cursor-pointer disabled:opacity-40"
                            >
                              Reddet
                            </button>
                          </div>
                        </div>
                      ))}

                    <div className="p-3 rounded-xl bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[9px] font-bold uppercase tracking-widest text-indigo-300 block">
                          Sınıf Kodu
                        </span>
                        <span className="font-mono text-lg font-black tracking-wider whitespace-nowrap">
                          {room.invite_code}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDavetSinifi(room)}
                          title="WhatsApp davet mesajı"
                          aria-label={`${room.name} için WhatsApp davet mesajı`}
                          className="w-8 h-8 shrink-0 rounded-lg bg-[#25D366] hover:bg-[#1ebe5a] text-white flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <WhatsappSimgesi className="w-5 h-5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopy(`room-${room.id}`, room.invite_code)
                          }
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                            copiedKey === `room-${room.id}`
                              ? 'bg-emerald-500 text-white'
                              : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                          }`}
                        >
                          {copiedKey === `room-${room.id}` ? '✓' : 'Kopyala'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRegenerateCode(room)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-bold cursor-pointer"
                        >
                          Yenile
                        </button>
                      </div>
                    </div>
                  </div>

                  <details className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
                    <summary className="font-bold text-slate-700 cursor-pointer select-none">
                      Kayıtlı Öğrenciler ({room.members.length})
                    </summary>
                    <div className="mt-2.5 pt-2.5 border-t border-slate-200 space-y-2">
                      {room.members.length === 0 ? (
                        <p className="text-[11px] text-slate-400">
                          Henüz katılan öğrenci yok.
                        </p>
                      ) : (
                        room.members.map((m) => (
                          <div
                            key={m.student_id}
                            className="flex items-center justify-between gap-2 bg-white p-2 rounded-lg border border-slate-200/80"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-slate-900 truncate">
                                {m.full_name}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                handleRemoveStudent(
                                  room.id,
                                  m.student_id,
                                  m.full_name
                                )
                              }
                              className="px-2 py-1 rounded bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 text-[10px] font-bold cursor-pointer shrink-0"
                            >
                              Çıkar
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </details>
                </div>
              )}
            />
          )}
        </section>
      )}

      {/* =================================================================== */}
      {/* ÖĞRETMEN DAVET KODU MODALI (TEK KULLANIMLIK + SÜRELİ)               */}
      {/* =================================================================== */}
      {showInviteModal && (
        <div className="fixed inset-0 z-50 m-0! bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-amber-300 block">
                  Meslektaş Daveti
                </span>
                <h2 className="text-base font-extrabold mt-0.5">
                  Öğretmen Davet Kodu
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowInviteModal(false)}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              <p className="text-xs text-slate-600 leading-relaxed">
                Ürettiğin her kod <strong>tek kullanımlıktır</strong> ve seçilen
                süre dolduğunda otomatik geçersiz olur. Kodu paylaştığın öğretmen
                kayıt olurken doğrudan onaylanır.
              </p>

              <fieldset className="space-y-2">
                <legend className="text-xs font-extrabold text-slate-800 mb-2">
                  Kodu kendi kurumundaki bir öğretmenle mi paylaşacaksın?
                </legend>
                {[
                  {
                    deger: 'KENDI' as const,
                    ad: 'Evet, kendi kurumumda çalışıyor',
                    aciklama:
                      myKurumlar.length === 0
                        ? 'Önce Sınıflarım sekmesinden kurumunu ekle.'
                        : myKurumlar.length === 1
                          ? `${myKurumlar[0].ad} koda eklenir; öğretmen yalnızca onaylar.`
                          : 'Kurum koda eklenir; öğretmen yalnızca onaylar.',
                  },
                  {
                    deger: 'BASKA' as const,
                    ad: 'Hayır, başka bir kurumda',
                    aciklama: 'Öğretmen kurumunu ilk girişte kendisi seçer.',
                  },
                ].map((s) => {
                  const kapali = s.deger === 'KENDI' && myKurumlar.length === 0;
                  return (
                    <React.Fragment key={s.deger}>
                    <label
                      className={`flex items-start gap-2.5 p-3 rounded-xl border ${
                        kapali
                          ? 'opacity-55 border-slate-200'
                          : davetHedefi === s.deger
                            ? 'border-amber-500 bg-amber-50 cursor-pointer'
                            : 'border-slate-200 hover:border-slate-300 cursor-pointer'
                      }`}
                    >
                      <input
                        type="radio"
                        name="davet-hedefi"
                        disabled={kapali}
                        checked={davetHedefi === s.deger}
                        onChange={() => setDavetHedefi(s.deger)}
                        className="mt-0.5 accent-amber-600"
                      />
                      <span>
                        <span className="block text-xs font-bold text-slate-900">
                          {s.ad}
                        </span>
                        <span className="block text-[11px] text-slate-600 mt-0.5">
                          {s.aciklama}
                        </span>
                      </span>
                    </label>
                    {s.deger === 'KENDI' && davetHedefi === 'KENDI' && myKurumlar.length > 1 && (
                      <select
                        aria-label="Öğretmenin çalıştığı kurum"
                        value={davetKurumId}
                        onChange={(e) => setDavetKurumId(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800"
                      >
                        <option value="">Hangi kurumun?</option>
                        {myKurumlar.map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.ad}
                          </option>
                        ))}
                      </select>
                    )}
                    </React.Fragment>
                  );
                })}
              </fieldset>

              <div className="flex items-center gap-2">
                <select
                  value={inviteHours}
                  onChange={(e) => setInviteHours(Number(e.target.value))}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800"
                >
                  <option value={24}>24 Saat Geçerli</option>
                  <option value={48}>48 Saat Geçerli</option>
                  <option value={72}>72 Saat Geçerli</option>
                </select>
                <button
                  type="button"
                  disabled={creatingInvite || !davetHazir}
                  onClick={handleCreateTeacherInvite}
                  className="flex-1 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-black cursor-pointer transition-colors"
                >
                  {creatingInvite ? 'Üretiliyor...' : '+ Yeni Davet Kodu Üret'}
                </button>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100">
                <h3 className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider">
                  Son Ürettiğin Kodlar ({invites.length})
                </h3>

                {loadingInvites ? (
                  <p className="text-xs text-slate-400 py-4 text-center">
                    Yükleniyor...
                  </p>
                ) : invites.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">
                    Henüz öğretmen davet kodu üretmedin.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {invites.map((inv) => {
                      const isUsed = Boolean(inv.used_at);
                      const isExpired =
                        !isUsed &&
                        new Date(inv.expires_at).getTime() <= Date.now();
                      const isActive = !isUsed && !isExpired;
                      const isCopied = copiedKey === `invite-${inv.id}`;

                      return (
                        <div
                          key={inv.id}
                          className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                            isActive
                              ? 'bg-amber-50/60 border-amber-200'
                              : 'bg-slate-50 border-slate-200 opacity-75'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-sm font-black tracking-wider text-slate-900">
                                {inv.code}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                  isActive
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : isUsed
                                      ? 'bg-indigo-100 text-indigo-800'
                                      : 'bg-slate-200 text-slate-600'
                                }`}
                              >
                                {isActive
                                  ? 'Aktif'
                                  : isUsed
                                    ? 'Kullanıldı'
                                    : 'Süresi Doldu'}
                              </span>
                            </div>
                            <p className="text-[10px] text-slate-500 mt-0.5">
                              {isUsed && inv.used_at
                                ? `Kullanım: ${formatInviteDate(inv.used_at)}`
                                : `Son geçerlilik: ${formatInviteDate(inv.expires_at)}`}
                            </p>
                            {inv.kurum && (
                              <p className="text-[10px] font-semibold text-indigo-700 mt-0.5">
                                {inv.kurum}
                              </p>
                            )}
                          </div>

                          {isActive && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setOgretmenDaveti({
                                    kod: inv.code,
                                    sonZaman: inv.expires_at,
                                    kurum: inv.kurum,
                                  })
                                }
                                title="WhatsApp davet mesajı"
                                aria-label={`${inv.code} için WhatsApp davet mesajı`}
                                className="w-8 h-8 shrink-0 rounded-lg bg-[#25D366] hover:bg-[#1ebe5a] text-white flex items-center justify-center cursor-pointer transition-colors"
                              >
                                <WhatsappSimgesi className="w-5 h-5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleCopy(`invite-${inv.id}`, inv.code)
                                }
                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer shrink-0 transition-colors ${
                                  isCopied
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-slate-900 hover:bg-slate-800 text-white'
                                }`}
                              >
                                {isCopied ? '✓ Kopyalandı' : 'Kopyala'}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {isAdmin ? (
                <KurumYoneticisiDavetleri
                  onKopyala={(anahtar, metin) => {
                    void handleCopy(anahtar, metin);
                  }}
                  kopyalanan={copiedKey}
                />
              ) : (
                <KurumYoneticisiKoduGir
                  onTamam={() => {
                    setKurumSurumu((s) => s + 1);
                    void loadClassrooms();
                  }}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SINAV AYARLARI MODALI (AD + SINIF ATAMA + SAAT + DURUM + MİSAFİR)   */}
      {/* =================================================================== */}
      {settingsExam && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-widest text-indigo-300 block">
                  {ayarOdev ? 'Ödev' : 'Sınav'} Ayarları{' '}
                  {settingsExam.exam_code ? `• ${settingsExam.exam_code}` : ''}
                </span>
                <h2 className="text-base font-extrabold truncate mt-0.5">
                  {settingsExam.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSettingsExam(null)}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>

            <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
              {/* SINAV ADI */}
              <div>
                <label
                  htmlFor="ayar-sinav-adi"
                  className="block text-[11px] font-bold text-slate-600 uppercase mb-1"
                >
                  {ayarOdev ? 'Ödev' : 'Sınav'} Adı
                </label>
                {/* Ad tek satırdır; telefonda sonu (çoğunlukla tarihi)
                    kesilmesin diye alan iki satır yüksekliğinde */}
                <textarea
                  id="ayar-sinav-adi"
                  rows={2}
                  maxLength={120}
                  value={draftTitle}
                  onChange={(e) => {
                    setDraftTitle(e.target.value.replace(/\s*\n\s*/g, ' '));
                    setAyarHatasi(null);
                  }}
                  className="block w-full resize-none rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold leading-snug text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Öğrenciler {ayarOdev ? 'ödevi' : 'sınavı'} bu adla görür.
                </p>
              </div>

              {/* DURUM VE MİSAFİR (ödev yalnızca sınıfa verilir) */}
              <div
                className={`grid grid-cols-1 gap-3 ${ayarOdev ? '' : 'sm:grid-cols-2'}`}
              >
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Yayın Durumu
                  </label>
                  <select
                    value={draftStatus}
                    onChange={(e) => {
                      setDraftStatus(e.target.value as ExamStatus);
                      setAyarHatasi(null);
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800"
                  >
                    <option value="DRAFT">Taslak (Gizli)</option>
                    <option value="PUBLISHED">Yayında (Açık)</option>
                    <option value="CLOSED">Kapalı (Arşiv)</option>
                  </select>
                </div>

                {!ayarOdev && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Misafir (Gölge) Katılım
                    </label>
                    <button
                      type="button"
                      onClick={() => setDraftAllowGuests((v) => !v)}
                      className={`w-full rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer transition-colors ${
                        draftAllowGuests
                          ? 'bg-fuchsia-50 border-fuchsia-300 text-fuchsia-800'
                          : 'bg-slate-100 border-slate-300 text-slate-600'
                      }`}
                    >
                      {draftAllowGuests
                        ? '✓ Misafir Katılıma Açık'
                        : '✕ Misafir Katılım Kapalı'}
                    </button>
                  </div>
                )}
              </div>

              {/* ÇOKLU SINIF ATAMASI */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-800">
                    Atanan Sınıflar
                  </span>
                  <span className="text-[10px] text-slate-500 font-semibold">
                    {ayarOdev || ONLY_ASSIGNED_EXAMS
                      ? 'En az bir sınıf seç'
                      : 'Seçilmezse Türkiye Geneli olur'}
                  </span>
                </div>

                {classrooms.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Henüz sınıfın yok. &quot;Sınıflarım&quot; sekmesinden yeni
                    sınıf ekleyebilirsin.
                  </p>
                ) : (
                  <SinifSecimBolumleri
                    siniflar={classrooms}
                    yonetici={isAdmin}
                    cokKurum={cokKurum}
                    secili={draftClassIds}
                  >
                    {(liste) => (
                      <div className="flex flex-wrap gap-1.5">
                        {liste.map((c) => {
                          const checked = draftClassIds.includes(c.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => toggleDraftClass(c.id)}
                              className={`px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition-all ${
                                checked
                                  ? 'bg-indigo-600 border-indigo-600 text-white'
                                  : 'bg-white border-slate-300 text-slate-700 hover:border-indigo-400'
                              }`}
                            >
                              {checked ? '✓ ' : '+ '}
                              {c.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </SinifSecimBolumleri>
                )}
              </div>

              {/* ZAMANLI OTURUM SAATİ */}
              <div className="p-4 rounded-xl bg-indigo-50/60 border border-indigo-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-indigo-950">
                    {ayarOdev ? 'Ödevin Zamanı' : 'Zamanlı Sınav Penceresi'}
                  </span>
                  {!ayarOdev && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const p = getTonightPreset();
                          setDraftStartsAt(p.start);
                          setDraftEndsAt(p.end);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold cursor-pointer"
                      >
                        ⚡ Bu Akşam 20:00–20:40
                      </button>
                      {(draftStartsAt || draftEndsAt) && (
                        <button
                          type="button"
                          onClick={() => {
                            setDraftStartsAt('');
                            setDraftEndsAt('');
                          }}
                          className="px-2 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 text-[10px] font-bold cursor-pointer"
                        >
                          Temizle
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                      {ayarOdev ? 'Açılış' : 'Başlangıç'}
                    </label>
                    <input
                      type="datetime-local"
                      value={draftStartsAt}
                      onChange={(e) => setDraftStartsAt(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                      {ayarOdev ? 'Son Teslim' : 'Bitiş (Otomatik Kapanış)'}
                    </label>
                    <input
                      type="datetime-local"
                      value={draftEndsAt}
                      onChange={(e) => setDraftEndsAt(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                    />
                  </div>
                </div>
                {ayarOdev && (
                  <p className="text-[11px] font-semibold text-indigo-950 leading-relaxed">
                    Son teslimi uzatırsan, ödevi bitirmeyenler kaldığı yerden
                    devam edebilir.
                  </p>
                )}
              </div>
            </div>

            {ayarHatasi && (
              <p
                role="alert"
                className="mx-5 mb-3 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700"
              >
                {ayarHatasi}
              </p>
            )}

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSettingsExam(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={savingSettings}
                onClick={handleSaveAllExamSettings}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-extrabold cursor-pointer"
              >
                {savingSettings ? 'Kaydediliyor...' : 'Ayarları Kaydet'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CANLI BEKLEME ODASI VE YOKLAMA ÇEKMECESİ */}
      {attendanceExam && (
        <ExamAttendanceDrawer
          exam={attendanceExam}
          assignedClassrooms={classrooms.filter((c) =>
            getAssignedClassIds(attendanceExam).includes(c.id)
          )}
          canStart={canManageExam(attendanceExam)}
          onClose={yoklamayiKapat}
          onExamStartedEarly={() => {
            adimKaydet({ yoklama: true });
            return onExamsChanged();
          }}
        />
      )}

      {/* ÖĞRETMEN DAVET MESAJI: davet kodu penceresinin üstünde açılır */}
      {ogretmenDaveti && (
        <MesajPenceresi
          baslik="Öğretmen davet mesajı"
          aciklama="Davet ettiğiniz öğretmene özelden gönderin. Kod bir kez kullanılır; her öğretmen için ayrı kod üretin."
          metin={ogretmenDavetMesaji(ogretmenDaveti)}
          onKapat={() => setOgretmenDaveti(null)}
        />
      )}

      {davetSinifi && (
        <MesajPenceresi
          baslik={`${davetSinifi.name} için sınıf daveti`}
          aciklama="Sınıfın WhatsApp grubunda paylaşabilirsiniz. Öğrenciler mesajdaki kodla bu sınıfa katılır."
          metin={sinifDavetMesaji({
            ad: davetSinifi.name,
            kod: davetSinifi.invite_code,
          })}
          onKapat={() => setDavetSinifi(null)}
        />
      )}

      {/* SINIF ÖĞRENCİ LİSTESİ (ad, e-posta, şifre düzeltme) */}
      {ogrenciListesiSinif && (
        <SinifOgrenciListesi
          classroomId={ogrenciListesiSinif.id}
          classroomName={ogrenciListesiSinif.name}
          onClose={() => setOgrenciListesiSinif(null)}
          onStudentRenamed={(studentId, fullName) =>
            setClassrooms((prev) =>
              prev.map((c) =>
                c.id === ogrenciListesiSinif.id
                  ? {
                      ...c,
                      members: c.members.map((mb) =>
                        mb.student_id === studentId
                          ? { ...mb, full_name: fullName }
                          : mb
                      ),
                    }
                  : c
              )
            )
          }
        />
      )}

      {/* GÜVENLİ AKILLI TAHTA KODU MODALI */}
      {showSmartboardModal && (
        <SmartboardCodeModal
          teacherId={teacherId}
          teacherName={teacherName}
          exams={visibleExams}
          initialExamId={smartboardModalExamId}
          onClose={() => setShowSmartboardModal(false)}
          onOpenLocalSmartboard={onOpenSmartboardLocal}
        />
      )}
    </div>
  );
};