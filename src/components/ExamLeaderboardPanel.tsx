import React, { useMemo } from 'react';
import type { ExamDataset } from '../types/exam';
import { gecerliSorular } from '../utils/iptalSoru';
import { buildLeaderboard } from '../utils/shadowRanking';
import { seciliSubede } from '../utils/subeler';

interface ExamLeaderboardPanelProps {
  dataset: ExamDataset;
  includeGuests: boolean;
  classroomFilter?: string;
}

/** Öğretmen paneli: sınava giren bütün öğrencilerin net sıralaması. */
export const ExamLeaderboardPanel: React.FC<ExamLeaderboardPanelProps> = ({
  dataset,
  includeGuests,
  classroomFilter,
}) => {
  const rows = useMemo(() => {
    const all = buildLeaderboard(dataset, includeGuests);
    if (!classroomFilter) return all;
    // Şube süzülünce sıra numaraları şube içinde yeniden verilir
    const scoped = dataset.students.filter((s) =>
      seciliSubede(s, classroomFilter)
    );
    const ids = new Set(scoped.map((s) => s.id));
    return buildLeaderboard(
      {
        ...dataset,
        students: scoped,
        answers: dataset.answers.filter((a) => ids.has(a.student_id)),
      },
      includeGuests
    );
  }, [dataset, includeGuests, classroomFilter]);

  const totalQuestions = gecerliSorular(dataset.questions).length;
  const avgNet =
    rows.length > 0
      ? Math.round(
          (rows.reduce((s, r) => s + r.net_score, 0) / rows.length) * 100
        ) / 100
      : 0;

  return (
    <section className="bg-white p-6 md:p-8 rounded-2xl shadow-xs border border-slate-200 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900">
            Sonuç Sıralaması
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Sınava giren {rows.length} öğrencinin nete göre sıralaması. Eşit
            netler aynı sırayı paylaşır.
          </p>
        </div>
        <span className="px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-xs font-bold text-indigo-800">
          Ortalama: {avgNet} net
        </span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-xs text-left border-collapse">
          <thead>
            <tr className="bg-slate-100 text-slate-700">
              <th className="p-3 font-bold">Sıra</th>
              <th className="p-3 font-bold">Öğrenci</th>
              <th className="p-3 font-bold">Şube</th>
              <th className="p-3 text-center font-bold">Doğru</th>
              <th className="p-3 text-center font-bold">Yanlış</th>
              <th className="p-3 text-center font-bold">Boş</th>
              <th className="p-3 text-right font-bold">Net</th>
              <th className="p-3 text-right font-bold">Başarı</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {rows.map((row) => {
              const hicCevapYok =
                totalQuestions > 0 && row.blank_count >= totalQuestions;
              return (
                <tr key={row.student_id} className="hover:bg-slate-50">
                  <td className="p-3 font-black text-slate-900">
                    {row.rank}.
                  </td>
                  <td className="p-3 font-semibold text-slate-900">
                    {row.full_name}
                    {row.participation_type === 'GUEST' && (
                      <span className="ml-2 px-2 py-0.5 rounded bg-fuchsia-100 text-fuchsia-800 text-[10px] font-bold">
                        Misafir
                      </span>
                    )}
                    {hicCevapYok && (
                      <span className="ml-2 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                        Cevapsız teslim
                      </span>
                    )}
                  </td>
                  <td className="p-3 text-slate-600">
                    {row.classroom}
                    {!classroomFilter && row.sube && (
                      <span className="block text-[11px] text-slate-500">
                        {row.sube.okul}
                      </span>
                    )}
                  </td>
                  <td className="p-3 text-center font-bold text-emerald-700">
                    {row.correct_count}
                  </td>
                  <td className="p-3 text-center font-bold text-rose-700">
                    {row.wrong_count}
                  </td>
                  <td className="p-3 text-center text-slate-500">
                    {row.blank_count}
                  </td>
                  <td className="p-3 text-right font-black text-indigo-700">
                    {row.net_score}
                  </td>
                  <td className="p-3 text-right text-slate-600">
                    %{row.success_rate}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td
                  colSpan={8}
                  className="p-5 text-center text-slate-500 font-medium"
                >
                  Bu sınava henüz kimse girmedi.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};
