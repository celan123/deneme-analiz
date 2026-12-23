import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { serverNow } from '../lib/serverClock';
import {
  fetchExamAttendance,
  startExamNow,
  type AttendanceEntry,
  type AttendanceStatus,
  type ExamAttendance,
} from '../services/examSessionService';
import type { ClassroomWithDetails } from '../types/classroom';
import type { Exam } from '../types/exam';
import {
  formatCountdown,
  getExamScheduleState,
} from '../utils/examSchedule';
import {
  ayirtEdiciAdlar,
  cokKurumlu,
  siniflariKurumlaraAyir,
} from '../utils/sinifBolumleri';

interface ExamAttendanceDrawerProps {
  exam: Exam;
  assignedClassrooms: ClassroomWithDetails[];
  /** Sınavı yalnızca hazırlayan öğretmen ve yönetici erken başlatabilir */
  canStart: boolean;
  onClose: () => void;
  onExamStartedEarly?: () => Promise<void>;
}

/** Yoklama yenileme aralığı. Durumları sunucu kendi saatiyle hesaplar. */
const REFRESH_MS = 8_000;

type Phase = 'BEFORE' | 'LIVE' | 'AFTER';

interface StatusView {
  label: string;
  /** Sağdaki "eksik" sütununda mı gösterilir */
  missing: boolean;
  badge: string;
}

/**
 * Sunucunun durumunu sınavın evresine göre öğretmenin okuyacağı etikete
 * çevirir. Aynı durum (ör. BEKLIYOR) sınavdan önce "hazır", sınav
 * sürerken "ekranda ama başlamadı" demektir.
 */
function viewOf(status: AttendanceStatus, phase: Phase): StatusView {
  switch (status) {
    case 'TESLIM_ETTI':
      return { label: 'Teslim etti', missing: false, badge: 'bg-emerald-100 text-emerald-800' };
    case 'COZUYOR':
      return { label: 'Çözüyor', missing: false, badge: 'bg-indigo-100 text-indigo-800' };
    case 'BAGLANTI_YOK':
      return { label: 'Çözüyor · bağlantı yok', missing: true, badge: 'bg-amber-100 text-amber-900' };
    case 'SURE_DOLDU':
      return { label: 'Süre doldu · teslim bekleniyor', missing: true, badge: 'bg-amber-100 text-amber-900' };
    case 'TESLIM_ETMEDI':
      return { label: 'Başladı, teslim etmedi', missing: true, badge: 'bg-rose-100 text-rose-700' };
    case 'BEKLIYOR':
      return phase === 'BEFORE'
        ? { label: 'Bekleme odasında', missing: false, badge: 'bg-emerald-100 text-emerald-800' }
        : { label: 'Ekranda, başlamadı', missing: true, badge: 'bg-amber-100 text-amber-900' };
    case 'AYRILDI':
      return phase === 'BEFORE'
        ? { label: 'Girdi, ayrıldı', missing: true, badge: 'bg-amber-100 text-amber-900' }
        : { label: 'Girdi, başlamadı', missing: true, badge: 'bg-amber-100 text-amber-900' };
    case 'KATILMADI':
      return { label: 'Katılmadı', missing: true, badge: 'bg-rose-100 text-rose-700' };
    case 'GIRMEDI':
    default:
      return { label: 'Girmedi', missing: true, badge: 'bg-rose-100 text-rose-700' };
  }
}

/** Listede önce dikkat isteyenler, sonra tamamlananlar */
const ORDER: AttendanceStatus[] = [
  'BAGLANTI_YOK',
  'SURE_DOLDU',
  'TESLIM_ETMEDI',
  'BEKLIYOR',
  'AYRILDI',
  'GIRMEDI',
  'KATILMADI',
  'COZUYOR',
  'TESLIM_ETTI',
];

function fmtTime(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fmtAgo(iso: string | null, nowMs: number): string {
  if (!iso) return '';
  const sec = Math.max(0, Math.round((nowMs - new Date(iso).getTime()) / 1000));
  if (sec < 60) return `${sec} sn önce`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} dk önce`;
  return fmtTime(iso);
}

export const ExamAttendanceDrawer: React.FC<ExamAttendanceDrawerProps> = ({
  exam,
  assignedClassrooms,
  canStart,
  onClose,
  onExamStartedEarly,
}) => {
  const [attendance, setAttendance] = useState<ExamAttendance | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [startingNow, setStartingNow] = useState<boolean>(false);
  const [startedEarly, setStartedEarly] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => serverNow());
  const [selectedClassId, setSelectedClassId] = useState<string>(
    assignedClassrooms.length === 1 ? assignedClassrooms[0].id : 'ALL'
  );
  const [copiedReminder, setCopiedReminder] = useState<boolean>(false);

  // İlk yüklemede "alınıyor" yazısı görünür (loading başta true); sonraki
  // yenilemeler listeyi silmeden yerinde günceller.
  const load = useCallback(async () => {
    try {
      const data = await fetchExamAttendance(exam.id);
      setAttendance(data);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Yoklama verisi yüklenemedi.'
      );
    } finally {
      setLoading(false);
    }
  }, [exam.id]);

  useEffect(() => {
    const firstId = window.setTimeout(() => void load(), 0);
    const clockId = window.setInterval(() => setNowMs(serverNow()), 1000);
    const pollId = window.setInterval(() => void load(), REFRESH_MS);
    return () => {
      window.clearTimeout(firstId);
      window.clearInterval(clockId);
      window.clearInterval(pollId);
    };
  }, [load]);

  // Sınav saati sunucudan gelen en güncel değerdir (öğretmen değiştirdiyse)
  const startsAt = attendance ? attendance.startsAt : (exam.starts_at ?? null);
  const endsAt = attendance ? attendance.endsAt : (exam.ends_at ?? null);

  const scheduleState = useMemo(() => {
    const durum = getExamScheduleState(
      { starts_at: startsAt, ends_at: endsAt },
      nowMs
    );
    // Erken başlatılınca yeni saat gelene kadar "başlamadı" görünmesin
    return startedEarly && durum.phase === 'UPCOMING'
      ? { phase: 'LIVE' as const, msUntilStart: 0, msUntilEnd: null }
      : durum;
  }, [startsAt, endsAt, nowMs, startedEarly]);

  const phase: Phase =
    scheduleState.phase === 'UPCOMING'
      ? 'BEFORE'
      : scheduleState.phase === 'ENDED'
        ? 'AFTER'
        : 'LIVE';

  const students = useMemo(() => attendance?.students ?? [], [attendance]);

  // Şube sekmeleri: yoklamada görünen sınıflar (sunucu öğretmenin
  // göremediği sınıfları listeye almaz)
  const classTabs = useMemo(() => {
    const byId = new Map<string, { id: string; name: string; total: number; done: number }>();
    for (const s of students) {
      const tab = byId.get(s.classroomId) ?? {
        id: s.classroomId,
        name: s.classroomName,
        total: 0,
        done: 0,
      };
      tab.total += 1;
      const isDone =
        phase === 'BEFORE' ? s.status === 'BEKLIYOR' : s.status === 'TESLIM_ETTI';
      if (isDone) tab.done += 1;
      byId.set(s.classroomId, tab);
    }
    return Array.from(byId.values()).sort((a, b) =>
      a.name.localeCompare(b.name, 'tr')
    );
  }, [students, phase]);

  // Sınav birden çok okula atandıysa şubeler okul okul durur ve okuluyla
  // yazılır: iki okulun 5-A'sı karışmasın. Okulu, öğretmenin sınıf listesinden
  // gelir; listesinde olmayan sınıfın okulu yazılmaz.
  const { okulBolumleri, okulAdlari } = useMemo(() => {
    const sekmeler = classTabs.map((t) => ({
      ...t,
      kurum: assignedClassrooms.find((c) => c.id === t.id)?.kurum ?? null,
    }));
    const okulAdlari = new Map<string, string>();
    if (!cokKurumlu(sekmeler)) return { okulBolumleri: null, okulAdlari };
    const adlar = ayirtEdiciAdlar(sekmeler.flatMap((t) => t.kurum ?? []));
    for (const { id, kurum } of sekmeler) {
      const ad = adlar.get(kurum?.id ?? '');
      if (ad) okulAdlari.set(id, ad);
    }
    return { okulBolumleri: siniflariKurumlaraAyir(sekmeler), okulAdlari };
  }, [classTabs, assignedClassrooms]);

  const okulluAd = (sinifId: string, ad: string): string => {
    const okul = okulAdlari.get(sinifId);
    return okul ? `${ad} · ${okul}` : ad;
  };

  const visible = useMemo(
    () =>
      selectedClassId === 'ALL'
        ? students
        : students.filter((s) => s.classroomId === selectedClassId),
    [students, selectedClassId]
  );

  const sorted = useMemo(
    () =>
      [...visible].sort(
        (a, b) =>
          ORDER.indexOf(a.status) - ORDER.indexOf(b.status) ||
          a.fullName.localeCompare(b.fullName, 'tr')
      ),
    [visible]
  );

  const present = sorted.filter((s) => !viewOf(s.status, phase).missing);
  const missing = sorted.filter((s) => viewOf(s.status, phase).missing);

  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const s of visible) {
      const label = viewOf(s.status, phase).label;
      c.set(label, (c.get(label) ?? 0) + 1);
    }
    return Array.from(c.entries());
  }, [visible, phase]);

  const total = visible.length;
  const doneCount = visible.filter((s) =>
    phase === 'BEFORE' ? s.status === 'BEKLIYOR' : s.status === 'TESLIM_ETTI'
  ).length;
  const completionPct = total > 0 ? Math.round((doneCount / total) * 100) : 0;
  const allReady = phase === 'BEFORE' && total > 0 && doneCount === total;

  const selectedLabel =
    selectedClassId === 'ALL'
      ? 'Tüm Atanan Sınıflar'
      : okulluAd(
          selectedClassId,
          classTabs.find((t) => t.id === selectedClassId)?.name ?? ''
        );

  // Hatırlatma yalnızca sınava henüz hiç girmeyenler için
  const notEntered = visible.filter(
    (s) => s.status === 'GIRMEDI' || s.status === 'AYRILDI'
  );

  const handleStartExamEarly = async () => {
    const confirmMsg = allReady
      ? `Tüm öğrenciler hazır! "${exam.title}" sınavını şimdi başlatmak istiyor musun?`
      : `"${exam.title}" sınavını planlanan saatten önce başlatmak istiyor musun? Bekleme odasındaki öğrencilerin soruları anında açılacaktır.`;

    if (!window.confirm(confirmMsg)) return;

    setStartingNow(true);
    setError(null);
    try {
      await startExamNow(exam.id);
      setStartedEarly(true);
      await load();
      await onExamStartedEarly?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Sınav başlatılırken hata oluştu.'
      );
    } finally {
      setStartingNow(false);
    }
  };

  const handleCopyWhatsAppReminder = async () => {
    if (notEntered.length === 0) return;
    const names = notEntered
      .map((m, idx) => `${idx + 1}. ${m.fullName}`)
      .join('\n');

    const text =
      phase === 'BEFORE'
        ? `Merhaba değerli velilerimiz,\n"${exam.title}" (${selectedLabel}) sınavı birazdan başlıyor. Henüz bekleme odasına katılmayan öğrencilerimiz:\n\n${names}\n\nGiriş yapıp bekleme odasına geçmelerini rica ederim.`
        : `Merhaba değerli velilerimiz,\n"${exam.title}" (${selectedLabel}) sınavı başladı. Henüz sınava başlamayan öğrencilerimiz:\n\n${names}\n\n${exam.exam_code ? `Sınav Kodu: ${exam.exam_code}\n` : ''}Hemen giriş yapmalarını rica ederim.`;

    try {
      await navigator.clipboard.writeText(text);
      setCopiedReminder(true);
      window.setTimeout(() => setCopiedReminder(false), 2000);
    } catch {
      setError('Metin panoya kopyalanamadı.');
    }
  };

  const detailOf = (s: AttendanceEntry): string => {
    switch (s.status) {
      case 'TESLIM_ETTI':
        return `${fmtTime(s.submittedAt)}${s.participationType === 'GUEST' ? ' · gölge' : ''}`;
      case 'COZUYOR':
        return s.answeredCount !== null
          ? `${s.answeredCount} cevap`
          : `başladı ${fmtTime(s.startedAt)}`;
      case 'BAGLANTI_YOK':
        return `son sinyal ${fmtAgo(s.lastSeenAt, nowMs)}`;
      case 'SURE_DOLDU':
      case 'TESLIM_ETMEDI':
        return s.answeredCount !== null ? `${s.answeredCount} cevap` : '';
      case 'BEKLIYOR':
        return fmtTime(s.joinedAt);
      case 'AYRILDI':
        return `son görülme ${fmtAgo(s.lastSeenAt, nowMs)}`;
      default:
        return '';
    }
  };

  const renderRow = (s: AttendanceEntry) => {
    const v = viewOf(s.status, phase);
    const detail = detailOf(s);
    return (
      <div
        key={s.userId}
        className="px-3.5 py-2.5 bg-white flex items-center justify-between gap-2 text-xs"
      >
        <div className="min-w-0">
          <span className="font-bold text-slate-900">{s.fullName}</span>
          {selectedClassId === 'ALL' && (
            <span className="ml-1.5 text-[10px] text-slate-500 font-semibold">
              ({okulluAd(s.classroomId, s.classroomName)})
            </span>
          )}
          {detail && (
            <span className="block text-[10px] font-semibold text-slate-500">
              {detail}
            </span>
          )}
        </div>
        <span
          className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded ${v.badge}`}
        >
          {v.label}
        </span>
      </div>
    );
  };

  const renderTab = (t: (typeof classTabs)[number]) => {
    const active =
      selectedClassId === t.id ||
      (classTabs.length === 1 && selectedClassId === 'ALL');
    return (
      <button
        key={t.id}
        type="button"
        onClick={() => setSelectedClassId(t.id)}
        className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all flex items-center gap-1.5 ${
          active
            ? 'bg-indigo-600 text-white shadow-xs'
            : 'bg-white border border-slate-300 text-slate-700 hover:border-indigo-400'
        }`}
      >
        <span>{t.name}</span>
        <span
          className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
            active ? 'bg-indigo-500 text-white' : 'bg-slate-100 text-slate-600'
          }`}
        >
          {t.done}/{t.total}
        </span>
      </button>
    );
  };

  const presentTitle =
    phase === 'BEFORE' ? 'Bekleme Odasında' : phase === 'LIVE' ? 'Sınavda' : 'Teslim Edenler';
  const missingTitle = phase === 'AFTER' ? 'Teslim Etmeyenler' : 'Eksikler';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-3xl max-h-[88vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        {/* ÜST BAŞLIK */}
        <div className="bg-slate-900 text-white px-6 py-4 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span
                className={`w-2 h-2 rounded-full ${phase === 'AFTER' ? 'bg-slate-400' : 'bg-emerald-400 animate-pulse'}`}
              />
              <span className="text-[10px] font-bold uppercase tracking-widest text-indigo-300">
                {phase === 'BEFORE'
                  ? `Bekleme Odası • Başlamasına ${formatCountdown(scheduleState.msUntilStart)}`
                  : phase === 'LIVE'
                    ? scheduleState.msUntilEnd !== null
                      ? `Sınav Sürüyor • Bitişe ${formatCountdown(scheduleState.msUntilEnd)}`
                      : 'Sınav Sürüyor'
                    : 'Sınav Bitti • Katılım Özeti'}
              </span>
            </div>
            <h2 className="text-lg font-extrabold leading-snug">{exam.title}</h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {phase === 'BEFORE' && canStart && (
              <button
                type="button"
                disabled={startingNow}
                onClick={handleStartExamEarly}
                className={`px-4 py-1.5 rounded-lg text-xs font-black cursor-pointer transition-colors shadow-md ${
                  allReady
                    ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 animate-pulse'
                    : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                }`}
              >
                {startingNow
                  ? 'Başlatılıyor...'
                  : allReady
                    ? '🚀 Sınıf Tamam — Şimdi Başlat'
                    : '🚀 Sınavı Şimdi Başlat'}
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white cursor-pointer"
            >
              Kapat
            </button>
          </div>
        </div>

        {/* ŞUBE SEKMELERİ */}
        {classTabs.length > 0 && (
          <div
            className={`px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap ${
              okulBolumleri
                ? 'items-end gap-x-5 gap-y-3 max-h-[30vh] overflow-y-auto shrink-0'
                : 'items-center gap-2'
            }`}
          >
            {classTabs.length > 1 && (
              <button
                type="button"
                onClick={() => setSelectedClassId('ALL')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                  selectedClassId === 'ALL'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-white border border-slate-300 text-slate-700 hover:border-indigo-400'
                }`}
              >
                Tümü
              </button>
            )}

            {okulBolumleri
              ? okulBolumleri.map((b) => (
                  <div key={b.kurum?.id ?? 'okulsuz'} className="space-y-1.5">
                    <p className="text-xs font-bold text-slate-600">
                      {okulAdlari.get(b.siniflar[0].id) ?? 'Diğer sınıflar'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {b.siniflar.map(renderTab)}
                    </div>
                  </div>
                ))
              : classTabs.map(renderTab)}
          </div>
        )}

        {/* İLERLEME VE DURUM ÖZETİ */}
        <div className="px-6 py-4 border-b border-slate-100 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex-1 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="text-slate-700">
                  {selectedLabel}: {doneCount} / {total}{' '}
                  {phase === 'BEFORE'
                    ? 'öğrenci bekleme odasında'
                    : 'öğrenci teslim etti'}
                </span>
                <span className="text-indigo-700">%{completionPct}</span>
              </div>
              <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${completionPct}%` }}
                />
              </div>
            </div>

            {phase !== 'AFTER' && notEntered.length > 0 && (
              <button
                type="button"
                onClick={handleCopyWhatsAppReminder}
                className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer shrink-0 transition-colors ${
                  copiedReminder
                    ? 'bg-emerald-600 text-white'
                    : 'bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300'
                }`}
              >
                {copiedReminder
                  ? '✓ Hatırlatma Metni Kopyalandı'
                  : `WhatsApp Hatırlatma Kopyala (${notEntered.length})`}
              </button>
            )}
          </div>

          {counts.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {counts.map(([label, n]) => (
                <span
                  key={label}
                  className="px-2 py-0.5 rounded-full bg-slate-100 text-[10px] font-bold text-slate-700"
                >
                  {label}: {n}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* LİSTE İÇERİĞİ */}
        <div className="p-6 overflow-y-auto flex-1">
          {startedEarly && (
            <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800">
              ✓ Sınav erken başlatıldı! Bekleme odasındaki öğrencilerin soruları
              birkaç saniye içinde açılır.
            </div>
          )}

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700">
              {error}
            </div>
          )}

          {loading && !attendance ? (
            <p className="text-center text-xs font-bold text-slate-500 py-8">
              Yoklama alınıyor...
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-2.5">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-700 flex items-center justify-between">
                  <span>{presentTitle}</span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                    {present.length}
                  </span>
                </h3>
                {present.length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-500 text-center">
                    {phase === 'BEFORE'
                      ? 'Henüz bekleme odasında öğrenci yok.'
                      : 'Henüz teslim eden ya da çözen öğrenci yok.'}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-xl border border-emerald-200 overflow-hidden">
                    {present.map(renderRow)}
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-rose-700 flex items-center justify-between">
                  <span>{missingTitle}</span>
                  <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">
                    {missing.length}
                  </span>
                </h3>
                {missing.length === 0 ? (
                  <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 text-center">
                    {phase === 'BEFORE'
                      ? '✓ Sınıf eksiksiz hazır! İstersen sınavı hemen başlatabilirsin.'
                      : '✓ Eksik öğrenci yok.'}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-xl border border-rose-200 overflow-hidden">
                    {missing.map(renderRow)}
                  </div>
                )}
              </div>
            </div>
          )}

          <p className="mt-4 text-[10px] text-slate-500 leading-relaxed">
            Durumlar sunucu saatine göre {REFRESH_MS / 1000} saniyede bir
            yenilenir. Öğrencinin ekranından 75 saniyedir sinyal gelmiyorsa
            bağlantısı yok sayılır. Öğretmen ve yönetici hesapları listede
            yer almaz.
          </p>
        </div>
      </div>
    </div>
  );
};
