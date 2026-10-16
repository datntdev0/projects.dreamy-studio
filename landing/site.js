const LANG_KEY = 'dreamy-studio-lang';
const LANG_PARAM = 'lang';
const DEFAULT_LANG = 'vi';
const SUPPORTED_LANGS = ['vi', 'en'];
const I18N_ATTRS = ['alt', 'title', 'aria-label', 'content', 'data-video-title'];

let i18nEntries = [];

const COMMON_EN = {
  'nav.aria': 'Main navigation',
  'nav.showcase': 'Showcase',
  'nav.workflow': 'Workflow',
  'nav.ai': 'AI collaboration',
  'nav.docs': 'Docs',
  'nav.install': 'Installation guide',
  'nav.github': 'Source code on GitHub',
  'nav.lang': 'Language',
  'footer.aria': 'Footer links',
  'footer.disclaimer':
    'You are responsible for making sure you have the rights to the resources you bring into the app, and for deciding what content is sent to external services.',
  'footer.home': 'Home',
  'footer.docs': 'Docs',
};

function dictionaryFor(lang) {
  if (lang === DEFAULT_LANG) return {};
  const page = window.DREAMY_I18N?.[lang] ?? {};
  return { ...COMMON_EN, ...page };
}

function readStoredLang() {
  try {
    return localStorage.getItem(LANG_KEY);
  } catch {
    return null;
  }
}

function storeLang(lang) {
  try {
    localStorage.setItem(LANG_KEY, lang);
    return true;
  } catch {
    return false;
  }
}

function initialLang() {
  const requested = new URLSearchParams(location.search).get(LANG_PARAM) ?? readStoredLang();
  return SUPPORTED_LANGS.includes(requested) ? requested : DEFAULT_LANG;
}

function textEntry(node) {
  return { node, attr: null, key: node.dataset.i18n, original: node.innerHTML };
}

function attrEntry(node, attr) {
  return {
    node,
    attr,
    key: node.getAttribute(`data-i18n-${attr}`),
    original: node.getAttribute(attr),
  };
}

function collectEntries() {
  const entries = [...document.querySelectorAll('[data-i18n]')].map(textEntry);
  for (const attr of I18N_ATTRS) {
    for (const node of document.querySelectorAll(`[data-i18n-${attr}]`)) {
      entries.push(attrEntry(node, attr));
    }
  }
  return entries;
}

function writeEntry(entry, value) {
  if (entry.attr) entry.node.setAttribute(entry.attr, value);
  else entry.node.innerHTML = value;
}

function markLangOptions(lang) {
  for (const option of document.querySelectorAll('[data-lang-option]')) {
    option.setAttribute('aria-pressed', String(option.dataset.langOption === lang));
  }
}

function applyLang(entries, lang) {
  const dictionary = dictionaryFor(lang);
  for (const entry of entries) {
    writeEntry(entry, dictionary[entry.key] ?? entry.original);
  }
  document.documentElement.lang = lang;
  markLangOptions(lang);
}

function syncLangParam(lang) {
  const url = new URL(location.href);
  if (lang === DEFAULT_LANG) url.searchParams.delete(LANG_PARAM);
  else url.searchParams.set(LANG_PARAM, lang);
  history.replaceState(null, '', url);
}

function handleLangClick(event) {
  const lang = event.currentTarget.dataset.langOption;
  applyLang(i18nEntries, lang);
  storeLang(lang);
  syncLangParam(lang);
}

function initI18n() {
  i18nEntries = collectEntries();
  for (const option of document.querySelectorAll('[data-lang-option]')) {
    option.addEventListener('click', handleLangClick);
  }
  applyLang(i18nEntries, initialLang());
}

function setMenuOpen(nav, open) {
  nav.classList.toggle('is-open', open);
  nav.querySelector('[data-nav-toggle]').setAttribute('aria-expanded', String(open));
}

function handleMenuToggle(event) {
  const nav = event.currentTarget.closest('.nav');
  setMenuOpen(nav, !nav.classList.contains('is-open'));
}

function handleMenuLinkClick(event) {
  setMenuOpen(event.currentTarget.closest('.nav'), false);
}

function initMenu() {
  const nav = document.querySelector('.nav');
  const toggle = nav?.querySelector('[data-nav-toggle]');
  if (!toggle) return;
  toggle.addEventListener('click', handleMenuToggle);
  for (const link of nav.querySelectorAll('.nav-links a')) {
    link.addEventListener('click', handleMenuLinkClick);
  }
}

document.documentElement.classList.add('js');
initI18n();
initMenu();
