import type { Question } from '../types/exam';

/** Soru bu sınavda iptal edilmiş mi? Neden, cevap anahtarıyla birlikte gelir. */
export const iptalEdildi = (q: Pick<Question, 'iptal_nedeni'>): boolean =>
  Boolean(q.iptal_nedeni);

/**
 * Değerlendirmeye giren sorular. İptal edilen soru kimsede doğru, yanlış ya da
 * boş sayılmaz; net, ortalama, sıralama, karne ve kazanım hesapları soru
 * listesini buradan alır.
 */
export const gecerliSorular = (sorular: Question[]): Question[] =>
  sorular.filter((q) => !iptalEdildi(q));
