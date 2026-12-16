import { useEffect, useMemo, useState } from 'react';
import { fetchUnitPoolRows } from '../services/adminService';
import {
  buildPoolIndex,
  poolUnitKey,
  unitRefOfQuestion,
  type PoolIndex,
  type PoolUnitRef,
} from '../utils/questionValidator';
import type { AgentQuestionInput } from '../types/exam';

interface PoolIndexState {
  signature: string;
  index: PoolIndex;
  error: string | null;
}

/**
 * Yapıştırılan JSON'daki soruların ünitelerini (ders + sınıf + ünite) bulur ve
 * yalnızca o ünitelerin havuz sorularını okuyarak kopya/benzerlik dizinini kurar.
 *
 * index: hazır değilse null (okuma sürüyor). error: okuma başarısızsa mesaj;
 * bu durumda index boş döner (kontrolsüz). version artınca (örneğin havuza
 * ekleme sonrası) aynı üniteler yeniden okunur.
 */
export function useUnitPoolIndex(
  list: unknown[] | null,
  enabled: boolean,
  version = 0
): { index: PoolIndex | null; error: string | null } {
  const units = useMemo(() => {
    const byKey = new Map<string, PoolUnitRef>();
    for (const raw of list ?? []) {
      if (!raw || typeof raw !== 'object') continue;
      const ref = unitRefOfQuestion(raw as AgentQuestionInput);
      if (ref) byKey.set(poolUnitKey(ref), ref);
    }
    return Array.from(byKey.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, ref]) => ref);
  }, [list]);

  const signature = `${version}\n${units.map(poolUnitKey).join('\n')}`;
  const [state, setState] = useState<PoolIndexState | null>(null);

  useEffect(() => {
    if (!enabled || units.length === 0) return;
    let cancelled = false;
    fetchUnitPoolRows(units)
      .then((rows) => {
        if (!cancelled)
          setState({ signature, index: buildPoolIndex(units, rows), error: null });
      })
      .catch((err: unknown) => {
        if (!cancelled)
          setState({
            signature,
            index: new Map(),
            error: err instanceof Error ? err.message : String(err),
          });
      });
    return () => {
      cancelled = true;
    };
    // signature, units'in içeriğini temsil eder
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, signature]);

  if (!enabled || units.length === 0) return { index: new Map(), error: null };
  if (!state || state.signature !== signature) return { index: null, error: null };
  return { index: state.index, error: state.error };
}
