import { ArrowRight, CalendarDays, CircleUserRound, CreditCard, LogOut } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { demoVerifier, isValidPhone, type DemoAccount, type ProfileDetails } from './demo-session';
import { guestApi, usesGuestApi, type AuthIdentity } from './auth-api';

export type GuestAccount = (DemoAccount | AuthIdentity) & Pick<DemoAccount, 'lastName' | 'phone'>;

export function AccountForm({ accounts, onSignIn, initialMode, context }: {
  accounts: GuestAccount[];
  onSignIn: (account: GuestAccount) => void;
  initialMode: 'login' | 'register';
  context?: string;
}) {
  const [mode, setMode] = useState(initialMode);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const registering = mode === 'register';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email')).trim().toLowerCase();
    const password = String(data.get('password'));
    const name = String(data.get('name') ?? '').trim();
    const existing = accounts.find((account): account is DemoAccount => account.email === email && 'verifier' in account);

    if (registering && !name) {
      setError('Enter your name.');
      return;
    }
    if (!usesGuestApi && registering && existing) {
      setError('That email already has a demo account in this tab. Sign in to continue.');
      return;
    }
    if (!usesGuestApi && !registering && !existing) {
      setError('The email or password is incorrect for this demo tab.');
      return;
    }

    setPending(true);
    setError('');
    try {
      if (usesGuestApi) {
        onSignIn(await guestApi.authenticate(registering, { email, name, password }));
        return;
      }
      const salt = existing?.salt ?? Array.from(crypto.getRandomValues(new Uint8Array(16)));
      const verifier = await demoVerifier(password, salt);
      if (existing && existing.verifier !== verifier) {
        setError('The email or password is incorrect for this demo tab.');
        return;
      }
      onSignIn(existing ?? { email, name, salt, verifier });
    } catch (failure) {
      setError(usesGuestApi && failure instanceof Error ? failure.message : 'Demo sign-in needs a secure browser page. Open Earlyvo on localhost or over HTTPS.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="account-panel">
      <span className="account-icon"><CircleUserRound size={28} /></span>
      <h1>{registering ? 'Create an account' : 'Sign in'}</h1>
      {context && <p className="account-context">{context}</p>}
      {!usesGuestApi && <p className="terms">Demo account for this browser tab. Use a test email and password.</p>}
      <form className="account-form" onSubmit={submit} onChange={() => setError('')}>
        <fieldset disabled={pending}>
          {registering && <label className="field">Your name<input name="name" autoComplete="name" maxLength={80} required /></label>}
          <label className="field">Email address<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
          <div className="field"><label htmlFor="account-password">Password</label><input key={mode} id="account-password" name="password" type="password" autoComplete={registering ? 'new-password' : 'current-password'} aria-describedby={registering ? 'password-hint' : undefined} minLength={8} maxLength={128} required />{registering && <small id="password-hint">At least 8 characters</small>}</div>
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="button primary" disabled={pending}>{pending ? 'Please wait…' : registering ? 'Create account' : 'Sign in'} <ArrowRight size={18} /></button>
      </form>
      <p className="account-switch">{registering ? 'Already have an account?' : 'New to Earlyvo?'} <button type="button" disabled={pending} className="text-button" onClick={() => { setMode(registering ? 'login' : 'register'); setError(''); }}>{registering ? 'Sign in' : 'Create an account'}</button></p>
    </section>
  );
}

function ProfileEditor({ account, onSave, onSignOut }: { account: GuestAccount; onSave: (details: ProfileDetails) => void; onSignOut: () => void | Promise<void> }) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [signOutError, setSignOutError] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [first, ...rest] = account.name.split(/\s+/);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get('firstName')).trim();
    const lastName = String(data.get('lastName')).trim();
    const phone = String(data.get('phone')).trim();
    if (!name || (phone && !isValidPhone(phone))) {
      setError(!name ? 'Enter your first name.' : 'Enter a phone number with 7 to 15 digits.');
      return;
    }
    onSave({ name, lastName, phone });
    setMessage('Profile saved.');
  }

  async function signOut() {
    setSignOutError('');
    setSigningOut(true);
    try { await onSignOut(); }
    catch (error) { setSignOutError(error instanceof Error ? error.message : 'Sign-out failed. Please try again.'); }
    finally { setSigningOut(false); }
  }

  return (
    <section className="inner profile" aria-labelledby="profile-title">
      <h1 id="profile-title">Profile</h1>
      <div className="profile-layout">
        <section className="profile-panel" aria-labelledby="personal-title">
          <h2 id="personal-title">Personal information</h2>
          <form className="account-form" onSubmit={save} onChange={() => { setError(''); setMessage(''); }}>
            <div className="contact-fields">
              <label className="field">First name<input name="firstName" autoComplete="given-name" maxLength={80} defaultValue={account.lastName === undefined ? first : account.name} required /></label>
              <label className="field">Last name<input name="lastName" autoComplete="family-name" maxLength={80} defaultValue={account.lastName ?? rest.join(' ')} /></label>
            </div>
            <label className="field">Email address<input name="email" type="email" autoComplete="email" value={account.email} readOnly /></label>
            <label className="field">Phone number<input name="phone" type="tel" autoComplete="tel" maxLength={30} defaultValue={account.phone} placeholder="+996" /></label>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="profile-actions"><button className="button primary" type="submit">Save changes</button><span className="terms" role="status">{message}</span></div>
          </form>
        </section>
        <div className="profile-aside">
          <section className="profile-panel" aria-labelledby="payments-title">
            <h2 id="payments-title"><CreditCard size={21} aria-hidden="true" />Payment methods</h2>
            <p className="terms">No saved payment methods. Pay at the venue for Earlyvo bookings.</p>
          </section>
          <div className="profile-actions">
            <a className="button secondary" href="#/bookings"><CalendarDays size={18} aria-hidden="true" />My bookings</a>
            <button type="button" className="button secondary" onClick={signOut} disabled={signingOut}><LogOut size={18} aria-hidden="true" />Sign out</button>
          </div>
          {signOutError && <p className="error" role="alert">{signOutError}</p>}
        </div>
      </div>
    </section>
  );
}

export function Profile({ account, onSave, onSignOut }: { account: GuestAccount | undefined; onSave: (details: ProfileDetails) => void; onSignOut: () => void | Promise<void> }) {
  if (account) return <ProfileEditor key={account.email} account={account} onSave={onSave} onSignOut={onSignOut} />;

  return (
    <section className="account-panel">
      <span className="account-icon"><CircleUserRound size={28} /></span>
      <h1>Profile</h1>
      <p className="terms">Sign in to book a table and see your bookings.</p>
      <a className="button primary" href="#/login">Sign in <ArrowRight size={18} /></a>
      <a className="button secondary" href="#/register">Create an account</a>
    </section>
  );
}
