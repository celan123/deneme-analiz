/**
 * Çakışmasız öğrenci kayıt kimliği. Otomatik teslimde herkes aynı anda kimlik
 * ürettiği için zaman damgası kullanılmaz.
 */
export function createStudentRecordId(): string {
  // randomUUID eski tarayıcılarda ve https dışı adreslerde yoktur
  if (typeof crypto.randomUUID === 'function') {
    return `stu-${crypto.randomUUID()}`;
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `stu-${hex}`;
}
