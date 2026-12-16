import { ArrowRight } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import logo from '../../design/лого и слоган.png';
import { demoVerifier, type DemoAccount } from '../demo-session';
import { partnerApi, usesPartnerApi, type AuthIdentity } from '../auth-api';
import type { PartnerDemo } from './demo';

export type PartnerAccount = (AuthIdentity | Pick<DemoAccount, 'email' | 'name' | 'salt' | 'verifier'>) & { workspace?: PartnerDemo };

export function AccessLayout({ children }: { children: ReactNode }) {
  return <main id="partner-content" tabIndex={-1} className="partner partner-entry">
    <section className="partner-entry-card">
      <div className="wordmark"><img src={logo} alt="Earlyvo" /></div>
      {children}
    </section>
    <div className="partner-entry-photo" aria-hidden="true" />
  </main>;
}

export function PartnerAccess({ registering, accounts, onAccess }: { registering: boolean; accounts: PartnerAccount[]; onAccess: (account: PartnerAccount) => void }) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get('email')).trim().toLowerCase();
    const name = String(fields.get('name') ?? '').trim();
    const password = String(fields.get('password'));
    const existing = accounts.find((account) => account.email === email && 'verifier' in account);
    const invalid = 'Проверьте почту и пароль. Если аккаунта ещё нет, зарегистрируйтесь.';
    setError('');
    if (registering && !name) { setError('Укажите ваше имя.'); return; }
    if (!usesPartnerApi && registering && existing) { setError('На эту почту уже создан аккаунт. Войдите, чтобы продолжить.'); return; }
    if (!usesPartnerApi && !registering && !existing) { setError(invalid); return; }

    setPending(true);
    try {
      if (usesPartnerApi) {
        onAccess(await partnerApi.authenticate(registering, { email, name, password }));
      } else {
        const demoAccount = existing && 'verifier' in existing ? existing : undefined;
        const salt = demoAccount?.salt ?? Array.from(crypto.getRandomValues(new Uint8Array(16)));
        const verifier = await demoVerifier(password, salt);
        if (demoAccount && demoAccount.verifier !== verifier) { setError(invalid); return; }
        onAccess(demoAccount ?? { email, name, salt, verifier });
      }
    } catch (failure) {
      setError(usesPartnerApi && failure instanceof Error ? failure.message : 'Откройте кабинет по HTTPS или на localhost, чтобы войти или зарегистрироваться.');
    } finally {
      setPending(false);
    }
  }

  return <AccessLayout>
    <h1>{registering ? 'Регистрация партнёра' : 'Вход в кабинет'}</h1>
    <p>{registering ? 'Создайте аккаунт, чтобы добавить кафе или ресторан в Earlyvo.' : 'Для кафе и ресторанов, которые принимают брони через Earlyvo.'}</p>
    <form className="partner-form" onSubmit={submit} onChange={() => setError('')}>
      <fieldset disabled={pending} className="partner-form">
        {registering && <label className="field">Ваше имя<input name="name" autoComplete="name" maxLength={80} required /></label>}
        <label className="field">Электронная почта<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
        <div className="field"><label htmlFor="partner-password">Пароль</label><input id="partner-password" name="password" type="password" autoComplete={registering ? 'new-password' : 'current-password'} aria-describedby={registering ? 'partner-password-hint' : undefined} minLength={8} maxLength={128} required />{registering && <small id="partner-password-hint">Минимум 8 символов</small>}</div>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className="button primary" disabled={pending}>{pending ? 'Подождите…' : registering ? 'Создать аккаунт' : 'Войти'} <ArrowRight size={18} aria-hidden="true" /></button>
    </form>
    <p>{registering ? 'Уже есть аккаунт?' : 'Впервые в Earlyvo?'} <a className="partner-inline-link" href={registering ? '#/login' : '#/register'}>{registering ? 'Войти' : 'Зарегистрироваться'}</a></p>
    {!usesPartnerApi && <p className="partner-muted">Предпросмотр фронтенда. Используйте тестовую почту и пароль. Доступ действует в текущей вкладке.</p>}
  </AccessLayout>;
}
