function drawMountain(canvas, chapter) {
  const compact = canvas.clientWidth < 740;
  const pixel = compact ? 1.55 : 2;
  const w = canvas.width = Math.round(canvas.clientWidth / pixel);
  const h = canvas.height = Math.round(canvas.clientHeight / pixel);
  if (!w || !h) return;
  const ctx = canvas.getContext('2d');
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
  sky.addColorStop(.44, ['#223957', '#383758', '#263f50', '#403147'][chapter % 4]);
  sky.addColorStop(.79, ['#bd8784', '#b76d63', '#6a9196', '#d2825e'][chapter % 4]);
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
  disc(mx, my, radius, '#ffebbe');
  for (let i = 0; i < 60; i++) {
    const x = random() * w, y = h * (.49 + random() * .26);
    box(x, y, random() * 41, 1, random() > .5 ? '#f1a58752' : '#fbd09838');
  }

  const colors = ['#5e5b78', '#3b4c68', '#243853', '#12243b'];
  const ledge = round(w * (compact ? .919 : .865));
  const ground = round(h * (compact ? .68 : .666));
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
  for (let i = 0; i < 6; i++) {
    const x = mx + radius + 4 + i * 5, y = my - radius * .2 - sin(i * .9) * 4 + random() * 5;
    box(x, y, 1, 1, '#192a43');
    box(x + 1, y + 1, 1, 1, '#192a43');
    box(x + 2, y, 1, 1, '#192a43');
  }
}
