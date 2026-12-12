const weather = [
  { kind: 'sunset', sky: '#77374b', horizon: '#ff8059', light: '#ff9160', ink: '#b64622' },
  { kind: 'night', sky: '#183251', horizon: '#6b729e', light: '#809be6', ink: '#506490' },
  { kind: 'snow', sky: '#49627e', horizon: '#c1d4db', light: '#ebfaff', ink: '#53769e' },
  { kind: 'storm', sky: '#2e2d52', horizon: '#7974a8', light: '#b8a0fa', ink: '#574679' },
  { kind: 'mist', sky: '#345261', horizon: '#a2c0bc', light: '#b8e4d5', ink: '#427d74' },
  { kind: 'rain', sky: '#223957', horizon: '#bd8784', light: '#bfdfff', ink: '#4c7192' },
  { kind: 'embers', sky: '#503754', horizon: '#ea7950', light: '#ff9e4b', ink: '#c05b1c' },
  { kind: 'leaves', sky: '#234852', horizon: '#6a9196', light: '#c8cf8d', ink: '#536d49' },
  { kind: 'dawn', sky: '#b16c61', horizon: '#ffd483', light: '#ffe9a4', ink: '#b97a28' },
];

const palette = new Map(weather.map(entry => [entry.kind, entry]));
const landmarks = { mountain: '放飞天灯', harbor: '点亮灯塔', city: '绽放烟花' };

function drawLandscape(canvas, climate, world) {
  const compact = canvas.clientWidth <= 740;
  const pixel = compact ? 1.55 : 2;
  const w = canvas.width = Math.round(canvas.clientWidth / pixel);
  const h = canvas.height = Math.round(canvas.clientHeight / pixel);
  if (!w || !h) return;
  const ctx = canvas.getContext('2d');
  const { chapter, sky: zenith, horizon, kind } = climate;
  let seed = 632 + chapter;
  const random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  const { round, sin, abs, min, max, sqrt, pow } = Math;
  function box(x, y, width, height, color) {
    ctx.fillStyle = color;
    ctx.fillRect(round(x), round(y), round(width), round(height));
  }
  function glow(x, y, r, color) {
    const light = ctx.createRadialGradient(x, y, 0, x, y, r);
    light.addColorStop(0, color);
    light.addColorStop(1, 'transparent');
    box(x - r, y - r, r * 2, r * 2, light);
  }
  function disc(x, y, r, color) {
    for (let i = -r; i <= r; i++) {
      const d = round(sqrt(r * r - i * i));
      box(x - d, y + i, d * 2 + 1, 1, color);
    }
  }

  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#0a1730');
  sky.addColorStop(.44, zenith);
  sky.addColorStop(.79, horizon);
  sky.addColorStop(1, '#112034');
  box(0, 0, w, h, sky);
  for (let i = 0; i < w / 2; i++) {
    const x = random() * w, y = random() * h * .62;
    box(x, y, 1, 1, random() < .75 ? '#e2ecff45' : '#fff6c9a3');
    if (random() < .035) glow(x, y, 5, '#ffdfa855');
  }
  const mx = round(w * (compact ? .125 : .166));
  const my = round(h * (compact ? .445 : .462));
  const radius = round(min(h * .128, w * .055));
  glow(mx, my, radius * 3.5, '#ffc88c80');
  glow(mx, my, radius * 1.65, '#ffdca69e');
  disc(mx, my, radius, kind === 'sunset' ? '#ffb27f' : '#ffebbe');
  for (let i = 0; i < 60; i++) {
    const x = random() * w, y = h * (.49 + random() * .26);
    box(x, y, random() * 41, 1, random() > .5 ? '#f1a58752' : '#fbd09838');
  }

  const clouds = document.createElement('canvas');
  clouds.width = w;
  clouds.height = h;
  clouds.getContext('2d').drawImage(canvas, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const ledge = round(w * (compact ? .919 : .865));
  const ground = round(h * (compact ? .68 : .666));
  const paintWorld = world === 'mountain' ? drawMountain() : drawWorld(world, {
    ctx, w, h, compact, mx, my, radius, ledge, ground, box, glow, disc, random,
  });

  function drawMountain() {
    const colors = ['#5e5b78', '#3b4c68', '#243853', '#12243b'];
    for (let layer = 0; layer < colors.length; layer++) {
      const peaks = [];
      const width = compact ? 32 : 61;
      for (let i = 0; i <= w / width + 1; i++) peaks.push(random());
      for (let x = 0; x < w; x++) {
        const u = x / width, j = Math.floor(u), offset = u - j;
        const ridge = peaks[j] * (1 - offset) + peaks[j + 1] * offset;
        const wave = sin(.08 * x + layer) * 3 + sin(.22 * x) * 1.5 + random() * 2;
        const edge = pow(abs(x / w - .5) * 2, 1.6);
        const hill = (.73 + layer * .088 - ridge * .21 - edge * .16) * h + wave;
        const valley = h * max(.48, 1 - abs(x / w - .5) * 1.61);
        const cliff = ground + max(0, abs(x - ledge) - (compact ? 12 : 25)) * .78 + random() * 3;
        const y = layer === 3 ? min(cliff, hill) : max(hill, valley);
        box(x, y, 1, h - y, colors[layer]);
        if (layer > 0 && random() < .14) box(x, y, 1, random() * 18, '#0919373b');
        if (layer === 2 && random() < .068) box(x, y + 2, 1, 1, '#ffe3a1');
      }
    }

    function pine(x, base, size) {
      const ink = '#0b1a2d';
      box(x, base - size, 1, size, ink);
      for (let i = 1; i < size; i++) {
        const radius = (i * .18 + 1) * (.4 + .6 * random());
        box(x - radius, base - size + i, radius * 2, 1, ink);
      }
    }
    function hall(x, base, size, floors) {
      const ink = '#09182d';
      let y = base;
      for (let f = 0; f < floors; f++) {
        const a = round(size * (1 - f * .17));
        const rise = max(4, round(a * .42));
        y -= rise;
        box(x - a * .61, y, a * 1.22, rise + 1, ink);
        for (let i = -round(a * .45); i <= a * .45; i += 3) {
          box(x + i, y + 1, 2, rise - 2, random() > .25 ? '#ffca7e' : '#895440');
        }
        glow(x, y + rise * .55, a * 1.4, '#ffaf5447');
        const roof = round(a * .39);
        for (let i = -a; i <= a; i++) {
          const u = abs(i / a);
          const eave = round(pow(u, 5) * a * .17);
          const slope = round(roof * pow(1 - u, 1.65));
          box(x + i, y - slope - eave - 1, 1, slope + 3, ink);
          box(x + i, y - slope - eave - 2, 1, 1, i < 0 ? '#96828a' : '#364057');
        }
        y -= roof;
      }
      box(x, y - 6, 1, 7, ink);
      box(x - 1, y - 4, 3, 1, ink);
    }
    hall(ledge, ground, compact ? 12 : 17, compact ? 2 : 3);
    if (!compact) {
      hall(ledge - 23, ground + 3, 12, 1);
      hall(ledge + 22, ground + 3, 11, 1);
    }
    for (let i = 0; i < w * .15; i++) {
      const edge = random();
      const x = (random() > .5 ? edge : 5 - edge) * w / 5;
      const y = h * (.76 + .17 * edge + random() * .18);
      pine(x, y, (1 - edge * .72) * (12 + random() * 33));
    }
  }

  const ridge = document.createElement('canvas');
  ridge.width = w;
  ridge.height = h;
  ridge.getContext('2d').drawImage(canvas, 0, 0);

  function flock(time, flight) {
    const startled = flight < 4;
    const age = startled ? flight : time % 16;
    const distance = startled ? age * 46 : age * 6;
    ctx.globalAlpha = startled ? min(1, 4 - age) : min(1, age + .35, 16 - age);
    for (let i = 0; i < (startled ? 12 : 6); i++) {
      const x = mx - radius * .7 + i * 5 + distance * (.8 + i % 4 * .13);
      const y = my - sin(i * 2.4) * 5 + sin(time * 2 + i) * 2 - distance * (.16 + (i % 3) * .08);
      const wing = round(sin(time * 9 + i * 3) * 1.4);
      const ink = y < my - radius ? '#ffe3ac' : '#192538';
      box(x, y, 1, 1, ink);
      for (const d of [-1, 1]) {
        box(x + d, y + wing, 1, 1, ink);
        if (startled) box(x + d * 2, y + wing * 2, 1, 1, ink);
      }
    }
    ctx.globalAlpha = 1;
  }

  function lanterns(age) {
    for (let i = 0; i < 9; i++) {
      const t = age - i * .24;
      if (t < 0 || t > 6) continue;
      const x = ledge - 6 + sin(2 * t + i * 9) * 5 - t * (6 + i % 5 * 4);
      const y = ground - 10 - t * (13 + i % 3 * 4);
      ctx.globalAlpha = min(1, t * 6, 6 - t);
      glow(x, y, 12, '#ff87369c');
      box(x - 2, y - 3, 5, 5, '#ff9751');
      box(x - 1, y - 2, 3, 4, '#fff5a2');
      box(x - 1, y + 2, 3, 1, '#df572b');
      box(x, y + 3, 1, 2, '#ffb43f');
    }
    ctx.globalAlpha = 1;
  }

  function sparkle(x, y, phase) {
    const size = Math.max(0, sin(phase)) ** 5;
    if (size < .05) return;
    ctx.globalAlpha = size;
    glow(x, y, 7, '#ffbf65');
    box(x - 2, y, 5, 1, '#fff6bf');
    box(x, y - 3, 1, 7, '#fff6bf');
    ctx.globalAlpha = 1;
  }

  return function paint(time, wind, events) {
    const flight = time - events.birds;
    const launch = time - events.lights;
    ctx.drawImage(clouds, 0, 0);
    if (flight < 2) glow(mx, my, radius * 3, '#fff4c581');
    for (let i = 0; i < 24; i++) {
      const x = (i * 71 + time * (3 + i % 8) + wind * 4) % (w + 90) - 60;
      const y = h * (.41 + .16 * sin(i * 5)) + sin(time + i);
      box(x, y, 12 + i % 7 * 6, 1 + i % 2, '#ffd4bc24');
      box(x + 8, y - 1, 10 + i % 8 * 3, 1, '#ffeece21');
    }
    flock(time, flight);
    ctx.drawImage(ridge, 0, 0);
    if (paintWorld) paintWorld(time, launch);
    else illuminateHall(time, launch);
    if (flight > 4) sparkle(mx + radius * .81, my - radius * .58, time * 1.6);
    if (launch > 8) sparkle(ledge, paintWorld ? h * .49 : ground - (compact ? 23 : 41), time * 1.6 - 1.8);
    drawWeather(ctx, climate, time, wind, w, h, false);
  };

  function illuminateHall(time, launch) {
    const pulse = .65 + .18 * sin(time * 2.8) + .1 * sin(time * 5);
    ctx.globalAlpha = launch < 2 ? 1 : pulse;
    glow(ledge, ground - 10, compact ? 21 : 32, kind === 'embers' ? '#ff7c2acd' : '#ffbb625e');
    if (kind === 'embers') {
      for (let i = 0; i < 15; i++) {
        const v = (time * .19 + i / 15) % 1;
        ctx.globalAlpha = (1 - v) * .38;
        glow(ledge - 11 - v * 26 + sin(v * 11 + time) * 5, ground - 11 - v * 65, 9 + v * 19, '#f2beaf');
      }
    }
    ctx.globalAlpha = 1;
    if (launch < 8) lanterns(launch);
  }
}

function drawWeather(ctx, climate, time, wind, width, height, margin, opacity = 1) {
  const { sin, cos, round } = Math;
  const { kind, ink, light } = climate;
  const wrap = n => n - Math.floor(n);
  const storm = kind === 'storm';
  const rain = kind === 'rain' || storm;
  const falling = kind === 'leaves';
  const count = Math.ceil(width / (storm ? 1.4 : rain ? 2 : kind === 'night' || kind === 'sunset' ? 10 : 5));
  const paper = margin && document.documentElement.dataset.theme !== 'night';
  if (margin) time *= .21;
  ctx.fillStyle = paper ? ink : light;
  if (kind === 'mist') {
    for (let i = 0; i < 16; i++) {
      const x = width * wrap(i * .716 + time * .04);
      const y = height * (.43 + .31 * sin(i * 2 + time * .15));
      ctx.globalAlpha = opacity * (.04 + .02 * sin(time + i));
      ctx.beginPath();
      ctx.ellipse(x, y, width * .23, height * .045, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    return;
  }
  for (let i = 1; i <= count; i++) {
    const depth = wrap(i * .618);
    const speed = .6 + depth;
    const age = wrap(i * .731 + time * speed * (storm ? 1.15 : rain ? .8 : kind === 'night' ? .043 : .12));
    const y = round((rain || falling || kind === 'snow' ? age : 1 - age) * height);
    const sway = sin(i * 4 + time * speed);
    let x = i * .477 + (sway * 7 + wind * age * 26) / width;
    if (falling) x += time * .07 * speed;
    if (rain) x -= age * (storm ? .32 : .08);
    x = round(wrap(x) * width);
    const fade = Math.min(1, age * 6, (1 - age) * 6);
    ctx.globalAlpha = Math.min(1, opacity * fade * (margin ? .65 : rain ? .36 : .88) * speed * .72);
    if (rain) {
      const length = (storm ? 3 : 1) + round(depth * 3);
      ctx.fillRect(x, y, 1, length);
      ctx.fillRect(x + (storm ? -2 : wind > .45 ? 1 : -1), y + length, 1, length);
    } else if (kind === 'snow') {
      const size = depth > .72 ? 2 : 1;
      ctx.fillRect(x, y, size, size);
    } else if (falling) {
      ctx.fillRect(x, y, 2, 1);
      ctx.fillRect(x + 2, y + round(cos(time * 4 + i)), 1, 1);
    } else if (margin && kind === 'embers') {
      ctx.fillRect(x, y, 1, depth > .75 ? 3 : 1);
      ctx.globalAlpha *= .45;
      ctx.fillRect(x - 1, y - 1, 3, 4);
      ctx.globalAlpha *= .22;
      ctx.fillRect(x - 3, y - 3, 7, 8);
    } else {
      ctx.fillRect(x, y, 1, depth > .8 ? 2 : 1);
      ctx.globalAlpha *= .24;
      ctx.fillRect(x - 1, y - 1, 3, 3);
    }
  }
  ctx.globalAlpha = 1;
}

function mountLandscape(articles, { world = 'mountain', chapters }) {
  const visible = new Set();
  let time = 0, wind = 0, breeze = 0;
  const margins = document.querySelector('#margins');
  const ctx = margins.getContext('2d');
  const text = articles[0].querySelector('.text');
  let edge = 0, current, previous, changedAt;
  const scenes = articles.map((article, chapter) => {
    const canvas = article.querySelector('canvas');
    canvas.width = 0;
    const climate = { ...palette.get(chapters[chapter].scene || 'night'), chapter };
    const cues = (chapters[chapter].cues ?? []).map(({ index, scene }) => ({
      target: article.lastChild.children[index], climate: palette.get(scene),
    }));
    const events = { birds: -10, lights: -10 };
    for (const [name, label, action] of [['moon', '惊起飞鸟', 'birds'], ['hall', landmarks[world], 'lights']]) {
      const button = document.createElement('button');
      button.className = name;
      button.title = label;
      button.setAttribute('aria-label', label);
      button.onclick = () => { if (window.scenery.active) events[action] = time; };
      canvas.after(button);
    }
    return { canvas, climate, events, cues };
  });

  const byCanvas = new Map(scenes.map(scene => [scene.canvas, scene]));
  const resize = new ResizeObserver(entries => {
    for (const { target } of entries) {
      if (target === margins || target === text) {
        margins.width = Math.round(margins.clientWidth / 2);
        margins.height = Math.round(margins.clientHeight / 2);
        edge = Math.max(0, Math.floor((text.getBoundingClientRect().left - 4) / 2));
        margins.style.setProperty('--edge', edge * 2 + 'px');
      } else {
        const scene = byCanvas.get(target);
        if (!visible.has(scene)) continue;
        scene.paint = drawLandscape(target, scene.climate, world);
        scene.paint?.(time, wind, scene.events);
      }
    }
  });
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      const scene = byCanvas.get(target);
      if (isIntersecting) {
        visible.add(scene);
        resize.observe(target);
      } else {
        visible.delete(scene);
        resize.unobserve(target);
        scene.paint = null;
        target.width = 0;
      }
    }
  }, { rootMargin: '96px 0px' });
  resize.observe(margins);
  resize.observe(text);
  for (const { canvas } of scenes) observer.observe(canvas);

  addEventListener('pointermove', event => {
    if (window.scenery.active) breeze = event.clientX / innerWidth * 2 - 1;
  }, { passive: true });
  document.addEventListener('pointerleave', () => { breeze = 0; });
  window.scenery.animate((now, dt) => {
    time = now;
    wind += (breeze - wind) * Math.min(1, dt * 3);
    for (const scene of visible) scene.paint?.(time, wind, scene.events);
    if (!current || edge < 14) return;
    const mix = previous ? Math.min(1, (time - changedAt) / 1.2) : 1;
    const { width, height } = margins;
    for (const x of [0, width - edge]) {
      ctx.setTransform(1, 0, 0, 1, x, 0);
      ctx.clearRect(-3, 0, edge + 6, height);
      const sideTime = time + (x ? 2 : 0);
      if (mix < 1) drawWeather(ctx, previous, sideTime, wind, edge, height, true, 1 - mix);
      drawWeather(ctx, current, sideTime, wind, edge, height, true, mix);
    }
  });
  return (index, y) => {
    const { climate, cues } = scenes[index];
    const next = cues.findLast(cue => cue.target.offsetTop <= y)?.climate ?? climate;
    if (next.kind === current?.kind) return;
    previous = current;
    current = next;
    changedAt = time;
    document.documentElement.dataset.scene = next.kind;
    document.documentElement.style.setProperty('--accent', 'light-dark(' + next.ink + ', ' + next.light + ')');
    margins.style.setProperty('--tint', next.light);
    margins.style.setProperty('--tint-ink', next.ink);
    if (!window.scenery.active) {
      ctx.resetTransform();
      ctx.clearRect(0, 0, margins.width, margins.height);
    }
  };
}
