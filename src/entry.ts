import { mountGuest } from './main';

if (location.hostname === 'partner.earlyvo.org') {
  document.documentElement.lang = 'ru';
  document.title = 'Earlyvo — кабинет заведения';
  document.querySelector('meta[name="description"]')?.setAttribute('content', 'Кабинет кафе и ресторанов Earlyvo.');
  void import('./partner/main');
} else {
  mountGuest();
}
