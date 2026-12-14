import type { DrawingStroke } from '../components/QuestionDrawingArea';
import type { SmartboardPayload } from '../services/smartboardService';

/**
 * Akıllı tahta oturumunu sayfa yenilemesine karşı korur.
 *
 * Bilerek sessionStorage kullanılır: tahta okulda ortak kullanıldığı için oturum yalnızca
 * açıldığı sekmede yaşar; sekme kapanınca ya da "Tahtayı Kapat" denince silinir.
 * Tarayıcı kapanan sekmeyi geri getirirse diye ayrıca süre sınırı vardır.
 */
const OTURUM_ANAHTARI = 'arma-tahta-oturumu';
const GORUNUM_ANAHTARI = 'arma-tahta-gorunumu';
const OTURUM_OMRU_MS = 4 * 60 * 60 * 1000; // 4 saat

export interface SmartboardViewState {
  selectedClass: string;
  sortMode: 'MOST_MISSED' | 'ORDER';
  activeIndex: number;
  revealAnswer: boolean;
  drawingsByQuestion: Record<string, DrawingStroke[]>;
}

function oku<T>(anahtar: string): T | null {
  try {
    const ham = sessionStorage.getItem(anahtar);
    return ham ? (JSON.parse(ham) as T) : null;
  } catch {
    return null;
  }
}

function yaz(anahtar: string, deger: unknown): void {
  try {
    sessionStorage.setItem(anahtar, JSON.stringify(deger));
  } catch {
    // Depolama kapalı ya da dolu: tahta çalışmaya devam eder, yalnızca yenilemede korunmaz
  }
}

export function clearSmartboardSession(): void {
  try {
    sessionStorage.removeItem(OTURUM_ANAHTARI);
    sessionStorage.removeItem(GORUNUM_ANAHTARI);
  } catch {
    // Depolamaya erişilemiyorsa silinecek kayıt da yoktur
  }
}

export function saveSmartboardSession(payload: SmartboardPayload): void {
  clearSmartboardSession();
  yaz(OTURUM_ANAHTARI, { acilis: Date.now(), payload });
}

export function loadSmartboardSession(): SmartboardPayload | null {
  const kayit = oku<{ acilis?: number; payload?: SmartboardPayload }>(
    OTURUM_ANAHTARI
  );
  if (!kayit) return null;

  const gecerli =
    typeof kayit.acilis === 'number' &&
    Date.now() - kayit.acilis < OTURUM_OMRU_MS &&
    Array.isArray(kayit.payload?.questions) &&
    Array.isArray(kayit.payload?.classrooms);

  if (!gecerli) {
    clearSmartboardSession();
    return null;
  }
  return kayit.payload ?? null;
}

export function saveSmartboardView(view: SmartboardViewState): void {
  yaz(GORUNUM_ANAHTARI, view);
}

export function loadSmartboardView(): SmartboardViewState | null {
  return oku<SmartboardViewState>(GORUNUM_ANAHTARI);
}
