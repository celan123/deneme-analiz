import { supabase } from '../lib/supabase';
import type { PoolQuestion } from '../types/exam';
import { pickWizardQuestionIds } from './adminService';

/** Soruların seçilebileceği kapsam: tek ders, tek sınıf, hafta aralığı. */
export interface WizardScope {
  grade: number;
  subject: string;
  startWeek: number;
  endWeek: number;
  excludedOutcomeCodes: string[];
}

export type ReplacementMode = 'SAME_OUTCOME' | 'SAME_UNIT' | 'OTHER_UNIT';

const QUERY_CHUNK = 60;

function client() {
  if (!supabase) throw new Error('Supabase bağlantısı hazır değil.');
  return supabase;
}

const inList = (values: string[]) =>
  `(${values.map((v) => `"${v.replace(/["\\]/g, '')}"`).join(',')})`;

/** Kapsamdaki kullanılabilir sorular: arşivlenmiş ve iki öğretmenin "Olmaz" dediği sorular hariç. */
function scopedQuery(
  scope: WizardScope,
  columns: string,
  options?: { count: 'exact'; head: true }
) {
  const query = client()
    .from('question_pool')
    .select(columns, options)
    .eq('subject', scope.subject)
    .eq('grade', scope.grade)
    .is('archived_at', null)
    .gte('curriculum_week', scope.startWeek)
    .lte('curriculum_week', scope.endWeek)
    .or('review_status.is.null,review_status.neq.REJECTED');
  return scope.excludedOutcomeCodes.length > 0
    ? query.not('outcome_code', 'in', inList(scope.excludedOutcomeCodes))
    : query;
}

export async function countAvailableQuestions(
  scope: WizardScope
): Promise<number> {
  const { count, error } = await scopedQuery(scope, 'id', {
    count: 'exact',
    head: true,
  });
  if (error) throw error;
  return count ?? 0;
}

/**
 * Kapsamdan rastgele soru seçer. Aynı kazanım ancak bütün kazanımlardan birer
 * soru alındıktan sonra tekrarlanır; böylece sınav konulara yayılır.
 */
export async function pickQuestionsForScope(
  scope: WizardScope,
  count: number
): Promise<string[]> {
  const candidateIds = await pickWizardQuestionIds({
    subject: scope.subject,
    // Pay: elenen (Olmaz) sorular ve kazanım çeşitliliği için
    count: count * 3 + 20,
    grades: [scope.grade],
    startWeek: scope.startWeek,
    endWeek: scope.endWeek,
    allTopics: false,
    excludedOutcomeCodes: scope.excludedOutcomeCodes,
  });

  const rows = new Map<string, { outcome: string; rejected: boolean }>();
  for (let i = 0; i < candidateIds.length; i += QUERY_CHUNK) {
    const { data, error } = await client()
      .from('question_pool')
      .select('id, outcome_code, review_status')
      .in('id', candidateIds.slice(i, i + QUERY_CHUNK));
    if (error) throw error;
    for (const row of data ?? []) {
      rows.set(row.id, {
        outcome: row.outcome_code,
        rejected: row.review_status === 'REJECTED',
      });
    }
  }

  const seenPerOutcome = new Map<string, number>();
  return candidateIds
    .filter((id) => rows.has(id) && !rows.get(id)!.rejected)
    .map((id) => {
      const outcome = rows.get(id)!.outcome;
      const round = seenPerOutcome.get(outcome) ?? 0;
      seenPerOutcome.set(outcome, round + 1);
      return { id, round };
    })
    .sort((a, b) => a.round - b.round)
    .slice(0, count)
    .map((item) => item.id);
}

export async function fetchPoolQuestionsByIds(
  ids: string[]
): Promise<Map<string, PoolQuestion>> {
  const map = new Map<string, PoolQuestion>();
  for (let i = 0; i < ids.length; i += QUERY_CHUNK) {
    const { data, error } = await client()
      .from('question_pool')
      .select('*')
      .in('id', ids.slice(i, i + QUERY_CHUNK));
    if (error) throw error;
    for (const row of (data ?? []) as PoolQuestion[]) map.set(row.id, row);
  }
  return map;
}

function replacementQuery(
  scope: WizardScope,
  question: PoolQuestion,
  mode: ReplacementMode,
  usedIds: string[],
  columns: string,
  options?: { count: 'exact'; head: true }
) {
  let query = scopedQuery(scope, columns, options);
  if (mode === 'SAME_OUTCOME') {
    query = query.eq('outcome_code', question.outcome_code);
  } else if (mode === 'SAME_UNIT') {
    query = query
      .eq('unit', question.unit ?? '')
      .neq('outcome_code', question.outcome_code);
  } else {
    query = query.neq('unit', question.unit ?? '');
  }
  return usedIds.length > 0
    ? query.not('id', 'in', inList(usedIds))
    : query;
}

async function countReplacement(
  scope: WizardScope,
  question: PoolQuestion,
  mode: ReplacementMode,
  usedIds: string[]
): Promise<number> {
  const { count, error } = await replacementQuery(
    scope,
    question,
    mode,
    usedIds,
    'id',
    { count: 'exact', head: true }
  );
  if (error) throw error;
  return count ?? 0;
}

/** Reddedilen sorunun yerine her seçenekte kaç soru bulunduğunu sayar. */
export async function countReplacements(
  scope: WizardScope,
  question: PoolQuestion,
  usedIds: string[]
): Promise<Record<ReplacementMode, number>> {
  const [sameOutcome, sameUnit, otherUnit] = await Promise.all([
    countReplacement(scope, question, 'SAME_OUTCOME', usedIds),
    countReplacement(scope, question, 'SAME_UNIT', usedIds),
    countReplacement(scope, question, 'OTHER_UNIT', usedIds),
  ]);
  return {
    SAME_OUTCOME: sameOutcome,
    SAME_UNIT: sameUnit,
    OTHER_UNIT: otherUnit,
  };
}

/** Reddedilen sorunun yerine rastgele bir soru getirir; kalmadıysa null. */
export async function pickReplacement(
  scope: WizardScope,
  question: PoolQuestion,
  mode: ReplacementMode,
  usedIds: string[]
): Promise<PoolQuestion | null> {
  const total = await countReplacement(scope, question, mode, usedIds);
  if (total === 0) return null;
  const index = Math.floor(Math.random() * total);
  const { data, error } = await replacementQuery(
    scope,
    question,
    mode,
    usedIds,
    '*'
  )
    .order('id', { ascending: true })
    .range(index, index);
  if (error) throw error;
  return ((data ?? []) as unknown as PoolQuestion[])[0] ?? null;
}
