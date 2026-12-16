export type AuthIdentity = { id: string; email: string; name: string };

export const usesPartnerApi = import.meta.env.MODE === 'api' || import.meta.env.VITE_PARTNER_AUTH_API === 'true';
export const usesGuestApi = import.meta.env.MODE === 'api' || import.meta.env.VITE_GUEST_AUTH_API === 'true';

const partnerMessages: Record<string, string> = {
  too_many_attempts: 'Слишком много попыток. Попробуйте через минуту.',
  email_already_registered: 'На эту почту уже создан аккаунт. Войдите, чтобы продолжить.',
  invalid_credentials: 'Проверьте почту и пароль. Если аккаунта ещё нет, зарегистрируйтесь.',
  invalid_input: 'Проверьте данные формы. Пароль должен содержать от 8 до 128 символов.',
};
const guestMessages: Record<string, string> = {
  too_many_attempts: 'Too many attempts. Try again in a minute.',
  email_already_registered: 'An account already uses this email. Sign in to continue.',
  invalid_credentials: 'The email or password is incorrect.',
  invalid_input: 'Check your details. Use a password with 8 to 128 characters.',
};

function makeAuthApi(role: 'partners' | 'guests', messages: Record<string, string>, unavailable: string) {
  async function request(action: 'register' | 'login' | 'me' | 'logout', method: 'GET' | 'POST', body?: object) {
    let response: Response;
    try {
      response = await fetch(`/api/v1/${role}/auth/${action}`, {
        method,
        credentials: 'same-origin',
        headers: method === 'POST' ? { 'Content-Type': 'application/json', 'X-Earlyvo-Request': '1' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new Error(unavailable);
    }
    if (action === 'me' && response.status === 401) return null;
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      throw new Error(messages[error?.detail] ?? unavailable);
    }
    if (response.status === 204) return null;
    const account = await response.json().catch(() => null);
    if (typeof account?.id !== 'string' || typeof account.email !== 'string' || typeof account.name !== 'string') {
      throw new Error(unavailable);
    }
    return account as AuthIdentity;
  }

  return {
    authenticate: async (registering: boolean, fields: { email: string; password: string; name: string }) => {
      const { email, password, name } = fields;
      const account = await request(registering ? 'register' : 'login', 'POST', registering ? { email, password, name } : { email, password });
      if (!account) throw new Error(unavailable);
      return account;
    },
    me: () => request('me', 'GET'),
    logout: () => request('logout', 'POST'),
  };
}

export const partnerApi = makeAuthApi('partners', partnerMessages, 'Сервис входа недоступен. Попробуйте позже.');
export const guestApi = makeAuthApi('guests', guestMessages, 'Sign-in is unavailable. Please try again.');
