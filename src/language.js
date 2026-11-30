// The language YouTube Music shows. YouTube keeps the visitor's choice in
// the PREF cookie on .youtube.com ("f6=…&hl=uk&gl=UA&…"); its language menu
// sets hl there. Choosing a language in the app's settings sets hl the same
// way, keeping whatever else PREF holds (region, time zone and the like).
'use strict';

const PREF_URL = 'https://music.youtube.com/';
const TWO_YEARS = 2 * 365 * 24 * 60 * 60;

function parse(value) {
  const out = new URLSearchParams(String(value || ''));
  return out;
}

// withHl returns PREF's value with hl set to lang, or without hl for null.
function withHl(value, lang) {
  const p = parse(value);
  if (lang) p.set('hl', lang); else p.delete('hl');
  return p.toString();
}

async function prefCookie(session) {
  const all = await session.cookies.get({ name: 'PREF', domain: 'youtube.com' });
  return all.find(c => c.domain === '.youtube.com') || null;
}

// getHl is the language PREF holds, '' for none.
async function getHl(session) {
  const c = await prefCookie(session);
  return (c && parse(c.value).get('hl')) || '';
}

// setHl puts lang into PREF (null takes it out).
async function setHl(session, lang) {
  const c = await prefCookie(session);
  await session.cookies.set({
    url: PREF_URL, domain: '.youtube.com', path: '/', name: 'PREF', secure: true,
    value: withHl(c && c.value, lang),
    expirationDate: Math.round(Date.now() / 1000) + TWO_YEARS,
  });
}

// sync makes PREF follow the setting and says whether it changed anything
// (the page then needs a reload). Before the first override it saves the
// language YouTube Music had, and "auto" puts that back.
async function sync(settings, session) {
  const s = settings.get();
  const cur = await getHl(session);
  if (s.language === 'auto') {
    if (s.ytmLangBefore === null) return false;
    await setHl(session, s.ytmLangBefore || null);
    settings.update({ ytmLangBefore: null });
    return cur !== s.ytmLangBefore;
  }
  if (s.ytmLangBefore === null) settings.update({ ytmLangBefore: cur });
  if (cur === s.language) return false;
  await setHl(session, s.language);
  return true;
}

module.exports = { getHl, setHl, sync, withHl };
