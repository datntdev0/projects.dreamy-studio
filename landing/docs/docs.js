const FLOW = '[data-flow]';
const TAB = '[role="tab"]';
const PANEL = '[role="tabpanel"]';
const VIDEO = '[data-video]';
const VIDEO_ALLOW =
  'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';

function tabsOf(flow) {
  return [...flow.querySelectorAll(TAB)];
}

function activate(flow, index) {
  const tabs = tabsOf(flow);
  const panels = [...flow.querySelectorAll(PANEL)];
  const target = Math.max(0, Math.min(index, tabs.length - 1));
  tabs.forEach((tab, position) => {
    const selected = position === target;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    tab.classList.toggle('is-done', position < target);
  });
  panels.forEach((panel, position) => {
    panel.hidden = position !== target;
  });
  flow.style.setProperty('--progress', String(target / Math.max(tabs.length - 1, 1)));
  return tabs[target];
}

function selectedIndex(flow) {
  return tabsOf(flow).findIndex((tab) => tab.getAttribute('aria-selected') === 'true');
}

function handleTabClick(event) {
  const tab = event.currentTarget;
  const flow = tab.closest(FLOW);
  activate(flow, tabsOf(flow).indexOf(tab));
}

function handleStepNav(event) {
  const button = event.currentTarget;
  const flow = button.closest(FLOW);
  const offset = button.dataset.stepNav === 'next' ? 1 : -1;
  activate(flow, selectedIndex(flow) + offset).focus();
}

function handleTabKeys(event) {
  const keys = { ArrowRight: 1, ArrowLeft: -1 };
  const offset = keys[event.key];
  if (!offset) return;
  event.preventDefault();
  const flow = event.currentTarget.closest(FLOW);
  activate(flow, selectedIndex(flow) + offset).focus();
}

function initFlow(flow) {
  for (const tab of tabsOf(flow)) {
    tab.addEventListener('click', handleTabClick);
    tab.addEventListener('keydown', handleTabKeys);
  }
  for (const button of flow.querySelectorAll('[data-step-nav]')) {
    button.addEventListener('click', handleStepNav);
  }
  activate(flow, 0);
}

function initFlows() {
  document.documentElement.classList.add('has-flows');
  document.querySelectorAll(FLOW).forEach(initFlow);
}

function createPlayer(frame, start) {
  const player = document.createElement('iframe');
  player.src = `https://www.youtube-nocookie.com/embed/${frame.dataset.video}?autoplay=1&rel=0&start=${start}`;
  player.title = frame.dataset.videoTitle;
  player.allow = VIDEO_ALLOW;
  player.allowFullscreen = true;
  player.referrerPolicy = 'strict-origin-when-cross-origin';
  return player;
}

function playVideo(frame, start) {
  const player = createPlayer(frame, start);
  frame.replaceChildren(player);
  return player;
}

function handlePosterClick(event) {
  event.preventDefault();
  playVideo(event.currentTarget.closest(VIDEO), 0).focus();
}

function handleSeekClick(event) {
  event.preventDefault();
  const frame = event.currentTarget.closest('section').querySelector(VIDEO);
  playVideo(frame, Number(event.currentTarget.dataset.videoSeek));
  frame.scrollIntoView({ block: 'center' });
}

function canEmbed() {
  return location.protocol === 'http:' || location.protocol === 'https:';
}

function initVideos() {
  if (!canEmbed()) return;
  for (const poster of document.querySelectorAll(`${VIDEO} .video-poster`)) {
    poster.addEventListener('click', handlePosterClick);
  }
  for (const link of document.querySelectorAll('[data-video-seek]')) {
    link.addEventListener('click', handleSeekClick);
  }
}

initFlows();
initVideos();
