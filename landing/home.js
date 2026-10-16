const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function reelVideo() {
  return document.querySelector('[data-reel]');
}

function handleSoundClick(event) {
  const button = event.currentTarget;
  const video = reelVideo();
  const audible = button.getAttribute('aria-pressed') !== 'true';
  video.muted = !audible;
  if (audible) video.play().catch(() => undefined);
  button.setAttribute('aria-pressed', String(audible));
}

function initReel() {
  const video = reelVideo();
  const button = document.querySelector('[data-reel-sound]');
  if (!video || !button) return;
  if (matchMedia(REDUCED_MOTION).matches) video.pause();
  button.addEventListener('click', handleSoundClick);
}

initReel();
