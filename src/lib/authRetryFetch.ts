/**
 * Supabase Auth, giriş/kayıt/oturum yenileme isteklerini IP başına sınırlar
 * (30 isteklik ani yük, sonrası yavaş dolum). Aynı okul ağından 150 öğrenci
 * girdiğinde fazlası 429 alır. Bu sarmalayıcı yalnızca o uçları rastgele
 * aralıklarla yeniden dener; diğer istekler aynen geçer.
 */

const SIGN_IN_WAITS_MS = [3000, 5000, 8000, 12000, 15000, 15000, 15000, 15000];
const REFRESH_WAITS_MS = [2000, 4000, 8000];

const BUSY_MESSAGE =
  'Şu anda aynı ağdan çok sayıda öğrenci giriş yapıyor. Lütfen bir dakika sonra tekrar dene.';

type AuthCallKind = 'SIGN_IN' | 'REFRESH' | null;

function classifyAuthCall(url: string): AuthCallKind {
  if (url.includes('/auth/v1/token')) {
    return url.includes('grant_type=refresh_token') ? 'REFRESH' : 'SIGN_IN';
  }
  if (url.includes('/auth/v1/signup')) return 'SIGN_IN';
  return null;
}

const jsonResponse = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

/** E-posta kotası gibi beklemekle çözülmeyen 429'lar yeniden denenmez. */
async function isRequestRateLimit(res: Response): Promise<boolean> {
  try {
    const body = (await res.clone().json()) as {
      code?: unknown;
      error_code?: unknown;
    };
    const code = body.error_code ?? body.code;
    return typeof code !== 'string' || code === 'over_request_rate_limit';
  } catch {
    return true;
  }
}

export const authRetryFetch: typeof fetch = async (input, init) => {
  const url =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  const kind = classifyAuthCall(url);
  if (!kind) return fetch(input, init);

  const waits = kind === 'REFRESH' ? REFRESH_WAITS_MS : SIGN_IN_WAITS_MS;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(input, init);
    if (res.status !== 429 || !(await isRequestRateLimit(res))) return res;

    if (attempt >= waits.length) {
      // supabase-js 429'u kalıcı hata sayıp süresi dolmuş oturumu siler (sınav
      // ortasında çıkış). 503 ise geçici sayılır ve oturum korunur.
      return kind === 'REFRESH'
        ? jsonResponse(503, { message: BUSY_MESSAGE })
        : jsonResponse(429, {
            code: 429,
            error_code: 'over_request_rate_limit',
            msg: BUSY_MESSAGE,
          });
    }

    const wait = waits[attempt] * (0.5 + Math.random() * 0.5);
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
};
