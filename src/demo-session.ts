export function readSession<T>(key: string, fallback: T): T {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    return value === null || (Array.isArray(fallback) && !Array.isArray(value)) ? fallback : value;
  } catch {
    return fallback;
  }
}

export function writeSession(key: string, value: unknown) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // shortcut: when storage is blocked, the demo keeps state until reload.
  }
}

export type DemoAccount = {
  email: string;
  name: string;
  lastName?: string;
  phone?: string;
  salt: number[];
  verifier: string;
};

export type ProfileDetails = Pick<DemoAccount, 'name' | 'lastName' | 'phone'>;

export function isValidPhone(value: string) {
  const digits = value.replace(/\D/g, '');
  return /^[+\d().\s-]+$/.test(value) && digits.length >= 7 && digits.length <= 15;
}

export async function demoVerifier(password: string, salt: number[]) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: Uint8Array.from(salt), iterations: 600_000, hash: 'SHA-256' }, key, 256);
  return Array.from(new Uint8Array(bits), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
