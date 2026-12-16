if (location.hostname === 'earlyvo.org') {
  location.replace(`https://partner.earlyvo.org/${location.search}${location.hash}`);
} else {
  void import('./partner/main');
}
