import type { AgentQuestionInput, ValidOption } from '../types/exam';

/**
 * Soru ajanı JSON'u için mekanik kural doğrulayıcısı.
 * Anlamsal kontroller (hesap doğruluğu, müfredat sınırı) burada YOKTUR;
 * onlar yapay zekâ denetleyicisinin ve öğretmen incelemesinin işidir.
 */

export type IssueLevel = 'error' | 'warning';

export interface QuestionIssue {
  level: IssueLevel;
  message: string;
}

export interface ValidatedQuestion {
  index: number;
  label: string;
  question: AgentQuestionInput;
  issues: QuestionIssue[];
  /** Hata yoksa true (uyarılar kaydı engellemez) */
  isValid: boolean;
  /** Havuzda aynı soru varsa onun kimliği */
  existingPoolId: string | null;
  /** sinif alanı yoksa kazanım kodundan çıkarılan sınıf */
  resolvedGrade: number | null;
}

export const REQUIRED_OPTIONS: ValidOption[] = ['A', 'B', 'C', 'D'];
export const MIN_SVG_FONT_SIZE = 18;
export const MIN_SVG_ASPECT_RATIO = 2.1;
/**
 * Çember, üçgen, açı gibi doğası gereği kareye yakın geometrik şekiller için
 * gevşetilmiş oran. Kök <svg> etiketinde data-geometri="true" olmalıdır.
 * (2,1 zorlanırsa şekil ekranda küçülür ve okunurluk düşer.)
 */
export const MIN_SVG_ASPECT_RATIO_GEOMETRY = 1.5;

export function isGeometrySvg(svg: string): boolean {
  const open = svg.match(/<svg\b[^>]*>/i)?.[0] ?? '';
  return /\sdata-geometri\s*=\s*["']true["']/i.test(open);
}

/** "MAT.5.1.1" -> 5, "FB.6.1.3, FB.6.1.4" -> 6, "DYS.DO.5.8" -> 5 */
export function inferGradeFromOutcomeCode(code?: string | null): number | null {
  if (!code) return null;
  const match = code.match(/\.(\d+)\./);
  if (!match) return null;
  const grade = Number(match[1]);
  return grade >= 1 && grade <= 12 ? grade : null;
}

function normalizeForCompare(value: unknown): string {
  return String(value ?? '')
    .toLocaleLowerCase('tr')
    .replace(/<[^>]+>/g, '')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Soru metni + A–D şıklarından kopya tespiti için parmak izi üretir. */
export function questionFingerprint(
  questionText: unknown,
  options: Partial<Record<string, unknown>> | null | undefined
): string {
  const opts = REQUIRED_OPTIONS.map((k) => normalizeForCompare(options?.[k]));
  return `${normalizeForCompare(questionText)}||${opts.join('|')}`;
}

// ---------------------------------------------------------------------------
// Ünite bazlı havuz kontrolü
// Yeni soru yalnızca kendi dersi + sınıfı + ünitesindeki havuz sorularıyla
// karşılaştırılır; havuzun tamamı hiçbir zaman indirilmez.
// ---------------------------------------------------------------------------

/** Kopya kontrolü için havuzdan okunan satır */
export interface PoolCheckRow {
  id: string;
  subject: string | null;
  grade: number | null;
  unit: string | null;
  question_text: string | null;
  options: Partial<Record<string, unknown>> | null;
  archived_at?: string | null;
}

/** Bir sorunun ait olduğu ünite: ders + sınıf + ünite */
export interface PoolUnitRef {
  subject: string;
  grade: number;
  unit: string;
}

export function poolUnitKey(ref: PoolUnitRef): string {
  return `${ref.subject}|${ref.grade}|${ref.unit}`;
}

/** JSON sorusunun ünitesi; ders, sınıf ya da ünite eksikse null */
export function unitRefOfQuestion(q: AgentQuestionInput): PoolUnitRef | null {
  const subject = q.ders?.toString().trim() ?? '';
  const unit = q.unite?.toString().trim() ?? '';
  const grade =
    typeof q.sinif === 'number' ? q.sinif : inferGradeFromOutcomeCode(q.kazanimKodu);
  if (!subject || !unit || grade === null) return null;
  return { subject, grade, unit };
}

/** Benzer soru uyarısı için kelime benzerliği eşiği (Jaccard, kök + şıklar) */
export const SIMILARITY_THRESHOLD = 0.5;

function wordSet(
  questionText: unknown,
  options: Partial<Record<string, unknown>> | null | undefined
): Set<string> {
  const text = [questionText, ...REQUIRED_OPTIONS.map((k) => options?.[k])]
    .map(normalizeForCompare)
    .join(' ');
  return new Set(
    text
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .split(' ')
      .filter((w) => w.length >= 3)
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let common = 0;
  for (const w of a) if (b.has(w)) common++;
  return common / (a.size + b.size - common);
}

interface UnitPool {
  /** parmak izi -> havuz soru kimliği (arşivdekiler dahil) */
  exact: Map<string, string>;
  /** benzerlik için yalnızca arşivde olmayan sorular */
  active: { id: string; words: Set<string> }[];
}

/** Ünite anahtarı -> o ünitenin havuz soruları. Yüklenmeyen ünite = kontrol yok. */
export type PoolIndex = Map<string, UnitPool>;

export function buildPoolIndex(
  units: PoolUnitRef[],
  rows: PoolCheckRow[]
): PoolIndex {
  const index: PoolIndex = new Map();
  for (const ref of units) index.set(poolUnitKey(ref), { exact: new Map(), active: [] });
  for (const row of rows) {
    if (row.grade === null) continue;
    const pool = index.get(
      poolUnitKey({
        subject: row.subject?.trim() ?? '',
        grade: row.grade,
        unit: row.unit?.trim() ?? '',
      })
    );
    if (!pool) continue;
    const fp = questionFingerprint(row.question_text, row.options);
    if (!pool.exact.has(fp)) pool.exact.set(fp, row.id);
    if (!row.archived_at) {
      pool.active.push({ id: row.id, words: wordSet(row.question_text, row.options) });
    }
  }
  return index;
}

/**
 * Görsel şıklardaki SVG'ler küçük kutularda gösterildiği için en-boy oranı
 * kuralı uygulanmaz (Ay evresi gibi kare çizimler olabilir).
 */
function checkSvg(svg: string, issues: QuestionIssue[], { option = false } = {}) {
  const svgMatch = svg.match(/<svg[\s\S]*<\/svg>/i);
  if (!svgMatch) {
    issues.push({ level: 'error', message: 'SVG kodunda <svg>…</svg> bulunamadı.' });
    return;
  }
  const code = svgMatch[0];

  if (/<script/i.test(code) || /\son\w+\s*=/i.test(code) || /javascript:/i.test(code)) {
    issues.push({
      level: 'error',
      message: 'SVG içinde script veya olay (onload vb.) kodu var.',
    });
  }

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(code, 'image/svg+xml');
    if (doc.getElementsByTagName('parsererror').length > 0) {
      issues.push({ level: 'error', message: 'SVG geçerli bir XML değil (bozuk etiket).' });
    }
  }

  const vb = code.match(
    /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i
  );
  if (!vb) {
    issues.push({ level: 'error', message: 'SVG viewBox tanımlı değil.' });
  } else if (!option) {
    const w = Number(vb[1]);
    const h = Number(vb[2]);
    if (h > 0) {
      const ratio = w / h;
      const geometry = isGeometrySvg(code);
      const minRatio = geometry ? MIN_SVG_ASPECT_RATIO_GEOMETRY : MIN_SVG_ASPECT_RATIO;
      if (ratio < minRatio) {
        issues.push({
          level: 'error',
          message: geometry
            ? `Geometri SVG oranı ${ratio.toFixed(2)} (${w}×${h}); en az ${MIN_SVG_ASPECT_RATIO_GEOMETRY} olmalı.`
            : `SVG oranı ${ratio.toFixed(2)} (${w}×${h}); en az ${MIN_SVG_ASPECT_RATIO} olmalı (yatay çizim). Çember/üçgen/açı gibi geometrik şekillerde <svg data-geometri="true"> ile en az ${MIN_SVG_ASPECT_RATIO_GEOMETRY} yeterli.`,
        });
      }
    }
  }

  const sizes = Array.from(
    code.matchAll(/font-size\s*[:=]\s*["']?\s*([\d.]+)/gi),
    (m) => Number(m[1])
  ).filter((n) => !Number.isNaN(n));

  if (sizes.length > 0) {
    const min = Math.min(...sizes);
    if (min < MIN_SVG_FONT_SIZE) {
      issues.push({
        level: 'error',
        message: `SVG yazı boyutu ${min}; en az ${MIN_SVG_FONT_SIZE} olmalı (mobilde okunurluk).`,
      });
    }
  } else if (/<text/i.test(code)) {
    issues.push({
      level: 'warning',
      message: 'SVG yazılarında font-size belirtilmemiş (tarayıcı varsayılanı 16).',
    });
  }
}

export function validateAgentQuestions(
  rawList: unknown[],
  poolIndex: PoolIndex = new Map()
): ValidatedQuestion[] {
  const seenInBatch = new Map<string, number>();

  return rawList.map((raw, index) => {
    const issues: QuestionIssue[] = [];
    const q = (raw && typeof raw === 'object' ? raw : {}) as AgentQuestionInput;
    const label = q.id?.toString().trim() || `${index + 1}. soru`;

    if (!raw || typeof raw !== 'object') {
      issues.push({ level: 'error', message: 'Geçerli bir JSON nesnesi değil.' });
    }

    // Zorunlu alanlar
    if (!q.ders?.toString().trim()) issues.push({ level: 'error', message: '"ders" alanı boş.' });
    if (!q.kazanimKodu?.toString().trim())
      issues.push({ level: 'error', message: '"kazanimKodu" alanı boş.' });
    if (!q.soruMetni?.toString().trim())
      issues.push({ level: 'error', message: '"soruMetni" alanı boş.' });

    // Şıklar ve doğru cevap
    const options = (q.secenekler ?? {}) as Record<string, unknown>;
    const optionKeys = Object.keys(options);
    const missing = REQUIRED_OPTIONS.filter((k) => !String(options[k] ?? '').trim());
    const extra = optionKeys.filter((k) => !REQUIRED_OPTIONS.includes(k as ValidOption));
    if (missing.length > 0)
      issues.push({ level: 'error', message: `Eksik/boş şık: ${missing.join(', ')}.` });
    if (extra.length > 0)
      issues.push({ level: 'error', message: `Fazla şık: ${extra.join(', ')} (yalnızca A–D).` });

    // Görsel şıklar (SVG): güvenlik, viewBox ve yazı boyutu
    for (const k of REQUIRED_OPTIONS) {
      const value = options[k];
      if (typeof value === 'string' && /<svg[\s>]/i.test(value)) {
        const optionIssues: QuestionIssue[] = [];
        checkSvg(value, optionIssues, { option: true });
        optionIssues.forEach((i) => issues.push({ ...i, message: `${k} şıkkı: ${i.message}` }));
      }
    }

    const correct = String(q.dogruCevap ?? '').trim().toUpperCase();
    const correctValid = REQUIRED_OPTIONS.includes(correct as ValidOption);
    if (!correctValid)
      issues.push({
        level: 'error',
        message: `"dogruCevap" geçersiz: "${q.dogruCevap ?? ''}" (A, B, C veya D olmalı).`,
      });

    // Çeldirici analizi: yalnızca 3 yanlış şık
    if (!q.celdiriciAnalizi || Object.keys(q.celdiriciAnalizi).length === 0) {
      issues.push({ level: 'warning', message: 'Çeldirici analizi yok.' });
    } else if (correctValid) {
      const daKeys = Object.keys(q.celdiriciAnalizi).sort();
      const expected = REQUIRED_OPTIONS.filter((k) => k !== correct).sort();
      if (daKeys.join() !== expected.join()) {
        issues.push({
          level: 'error',
          message: `Çeldirici analizi tam olarak yanlış şıkları (${expected.join(', ')}) açıklamalı; gelen: ${daKeys.join(', ') || '—'}.`,
        });
      }
    }

    // Metin biçimi
    const text = String(q.soruMetni ?? '');
    if (text.trim()) {
      if (!text.includes('\n\n')) {
        issues.push({ level: 'warning', message: 'Soru kökü ayrı paragrafta değil (\\n\\n yok).' });
      } else {
        const lastPara = text.split('\n\n').pop()?.trim() ?? '';
        if (!/^\*\*[\s\S]*\*\*$/.test(lastPara)) {
          issues.push({ level: 'warning', message: 'Son paragraf (soru kökü) **kalın** değil.' });
        }
      }
      const capsWords = Array.from(
        text.replace(/<[^>]+>/g, ' ').matchAll(/(?:^|[^\p{L}])(\p{Lu}{4,})(?=[^\p{L}]|$)/gu),
        (m) => m[1]
      );
      if (capsWords.length > 0) {
        issues.push({
          level: 'warning',
          message: `Büyük harfle vurgu olabilir: ${Array.from(new Set(capsWords)).join(', ')} (kısaltma ise sorun yok).`,
        });
      }
    }

    // SVG
    const hasSvg = typeof q.svgKodu === 'string' && q.svgKodu.includes('<svg');
    if (q.gorselGerekliMi && !hasSvg) {
      issues.push({ level: 'error', message: 'gorselGerekliMi = true ama geçerli SVG yok.' });
    }
    if (hasSvg) checkSvg(q.svgKodu as string, issues);

    // Sınıf
    const inferred = inferGradeFromOutcomeCode(q.kazanimKodu);
    const resolvedGrade = typeof q.sinif === 'number' ? q.sinif : inferred;
    if (typeof q.sinif === 'number' && inferred !== null && inferred !== q.sinif) {
      issues.push({
        level: 'warning',
        message: `"sinif" (${q.sinif}) ile kazanım kodundaki sınıf (${inferred}) farklı.`,
      });
    }
    if (resolvedGrade === null) {
      issues.push({ level: 'warning', message: 'Sınıf belirlenemedi ("sinif" yok, kazanım kodundan da çıkmadı).' });
    }

    // Kopya kontrolü: yalnızca sorunun kendi ünitesindeki havuz soruları
    const fp = questionFingerprint(q.soruMetni, options);
    const unitRef = unitRefOfQuestion(q);
    const unitPool = unitRef ? poolIndex.get(poolUnitKey(unitRef)) : undefined;
    const existingPoolId = unitPool?.exact.get(fp) ?? null;
    if (!unitRef && q.ders?.toString().trim()) {
      issues.push({
        level: 'warning',
        message: '"unite" ya da sınıf yok; havuzda kopya kontrolü yapılamadı.',
      });
    }
    if (unitPool && !existingPoolId) {
      const words = wordSet(q.soruMetni, options);
      const similar = unitPool.active
        .map((p) => ({ id: p.id, score: jaccard(words, p.words) }))
        .filter((s) => s.score >= SIMILARITY_THRESHOLD)
        .sort((a, b) => b.score - a.score);
      if (similar.length > 0) {
        const [best] = similar;
        issues.push({
          level: 'warning',
          message:
            `Ünitede benzer soru var: ${best.id} (%${Math.round(best.score * 100)} benzer)` +
            (similar.length > 1 ? ` ve ${similar.length - 1} benzer soru daha.` : '.'),
        });
      }
    }
    const firstIndex = seenInBatch.get(fp);
    if (firstIndex !== undefined) {
      issues.push({
        level: 'error',
        message: `Bu JSON içinde kopya: ${firstIndex + 1}. soru ile aynı.`,
      });
    } else {
      seenInBatch.set(fp, index);
    }

    return {
      index,
      label,
      question: q,
      issues,
      isValid: !issues.some((i) => i.level === 'error'),
      existingPoolId,
      resolvedGrade,
    };
  });
}
