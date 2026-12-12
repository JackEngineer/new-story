window.scenery = (() => {
  const button = document.querySelector('#motion');
  const modal = document.querySelector('dialog');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const key = 'new-story:motion';
  let paused = false;
  try { paused = localStorage.getItem(key) === 'off'; } catch {}
  let playing = !paused && !reduce.matches;
  let present = true;
  let active = false;
  let draw;
  let frame, last, time = 0;

  function tick(now) {
    frame = requestAnimationFrame(tick);
    if (last !== undefined && now - last < 32) return;
    const dt = last === undefined ? 0 : Math.min(.1, (now - last) / 1000);
    last = now;
    time += dt;
    draw(time, dt);
  }

  function sync() {
    active = playing && present && !document.hidden && !modal.open;
    document.documentElement.dataset.motion = playing ? 'on' : 'off';
    button.title = playing ? '暂停背景' : '播放背景';
    button.setAttribute('aria-label', button.title);
    button.querySelector('path').setAttribute('d', playing ? 'M10 9v6m4-6v6' : 'M10 8.5l5 3.5-5 3.5z');
    cancelAnimationFrame(frame);
    last = undefined;
    if (active && draw) frame = requestAnimationFrame(tick);
  }

  button.addEventListener('click', () => {
    playing = !playing;
    paused = !playing;
    try { localStorage.setItem(key, playing ? 'on' : 'off'); } catch {}
    sync();
  });
  reduce.addEventListener('change', () => {
    playing = !paused && !reduce.matches;
    sync();
  });
  new MutationObserver(sync).observe(modal, { attributes: true, attributeFilter: ['open'] });
  document.addEventListener('visibilitychange', sync);
  addEventListener('pagehide', () => { present = false; sync(); });
  addEventListener('pageshow', () => { present = true; sync(); });
  sync();

  return {
    get active() { return active; },
    animate(callback) {
      draw = callback;
      sync();
    },
  };
})();
