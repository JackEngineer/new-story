function drawWorld(world, { ctx, w, h, compact, mx, my, radius, ledge, ground, box, glow, disc, random }) {
  const { sin, cos, abs, min, max, round, PI } = Math;
  const harbor = world === 'harbor';
  const water = round(h * .77), lamp = round(h * (compact ? .57 : .53));
  const size = compact ? 1 : 1.35;
  const lights = [];
  ctx.save();
  if (harbor) {
    const sea = ctx.createLinearGradient(0, water, 0, h);
    sea.addColorStop(0, '#24475b');
    sea.addColorStop(1, '#081b30');
    box(0, water, w, h - water, sea);
    box(0, water, w, 1, '#6b8d9566');
    for (let i = 0; i < w / 3; i++) {
      const x = random() * w, y = water + random() * (h - water);
      box(x, y, 2 + random() * 11, 1, '#69929a25');
    }
    for (let i = 0; i < (compact ? 5 : 10); i++) {
      const x = i * w * .026, roof = water - 4 - random() * 9;
      box(x, roof, w * .03, water - roof, '#172c3d');
      box(x - 1, roof - 1, w * .032 + 2, 2, '#365165');
      box(x + 2, roof + 3, 2, 2, '#d8ac73');
    }
    box(0, water + 1, w * .22, 3, '#0b1b2c');
    for (let x = 4; x < w * .22; x += 9) box(x, water + 3, 2, 8, '#0b1b2c');
    const quay = ledge - (compact ? 15 : 28);
    for (let y = ground; y < h; y++) {
      const edge = quay - (y - ground) * .8;
      box(edge, y, w - edge, 1, y < ground + 3 ? '#455968' : '#112638');
      if (y % 5 === 0) box(edge + 2, y, 4 + (y % 3) * 3, 1, '#66808744');
    }
    box(quay - 16 * size, water - 3, 22 * size, 3, '#101e30');
    for (let i = 0; i < 3; i++) box(quay - i * 7 * size, water, 2, 8, '#0b1a2c');
    const tower = round(4 * size), base = ground + 1;
    box(ledge - tower, lamp + 4, tower * 2, base - lamp - 4, '#d1c0a3');
    box(ledge + 1, lamp + 4, tower - 1, base - lamp - 4, '#667d87');
    box(ledge - tower, base - 7, tower * 2, 3, '#995e50');
    box(ledge - 1, base - 5, 2, 5, '#15263a');
    box(ledge - tower - 2, lamp + 3, tower * 2 + 4, 2, '#26354a');
    box(ledge - tower, lamp - 3, tower * 2, 6, '#ffdc9d');
    box(ledge - 1, lamp - 3, 1, 6, '#6c5f52');
    box(ledge - tower - 1, lamp - 5, tower * 2 + 2, 2, '#173047');
    box(ledge - 2, lamp - 7, 4, 2, '#435568');
    glow(ledge, lamp, 12 * size, '#ffd08755');
    for (let i = 0; i < 4; i++) {
      const x = w * (.1 + i * .055), y = water + 6 + i % 2 * 6;
      box(x - 5, y, 12, 2, '#0b1a2b');
      box(x - 3, y + 2, 8, 1, '#395365');
      box(x, y - 10, 1, 10, '#8e9695');
      for (let r = 0; r < 7; r++) box(x + 1, y - 9 + r, r * .65 + 1, 1, '#9ca8a65c');
    }
  } else {
    box(0, h * .84, w, h * .16, '#0b172a');
    for (let layer = 0; layer < 3; layer++) {
      for (let x = -4; x < w;) {
        const width = 5 + round(random() * (compact ? 8 : 14));
        const edge = abs((x + width / 2) / w - .5) * 2;
        const base = round(h * (.83 + layer * .035));
        const rise = round(h * (.04 + edge ** 2 * (.14 + random() * .18)) + layer * 2);
        const top = base - rise;
        box(x, top, width, rise, ['#364258', '#222f46', '#101e33'][layer]);
        box(x, top, width, 1, '#77939736');
        if (edge > .55 && random() > .55) box(x + width / 2, top - 4, 1, 4, '#485269');
        for (let y = top + 3; y < base - 2; y += 4) {
          for (let xx = x + 2; xx < x + width - 1; xx += 3) {
            if (random() < .4) continue;
            const color = random() < .2 ? '#88c4cc' : '#e9bd79';
            box(xx, y, 1, 2, color + (layer === 0 ? '66' : 'b3'));
            if (layer === 2 && lights.length < 45) lights.push([xx, y, color]);
          }
        }
        x += width + 1 + round(random() * 3);
      }
    }
    const foot = round(h * .89), shoulder = lamp + 8;
    box(ledge - 4 * size, shoulder, 8 * size, foot - shoulder, '#16314a');
    box(ledge - 2 * size, shoulder, 2 * size, foot - shoulder, '#6f889357');
    for (let y = shoulder + 4; y < foot; y += 5) {
      box(ledge - 3 * size, y, 6 * size, 1, '#b6d9d190');
    }
    box(ledge - 7 * size, shoulder - 3, 14 * size, 3, '#547684');
    box(ledge - 5 * size, lamp, 10 * size, 5, '#8ec8ce');
    box(ledge - 3 * size, lamp + 1, 6 * size, 3, '#ffe2a0');
    box(ledge - 3 * size, lamp - 3, 6 * size, 3, '#3d637d');
    box(ledge, lamp - 14, 1, 12, '#a9b5b4');
    box(ledge, lamp - 14, 1, 1, '#f7a991');
    glow(ledge, lamp + 2, 13 * size, '#8bcecd35');
    box(0, foot + 4, w, 2, '#64818c55');
    box(0, foot + 7, w, 4, '#14283d');
    for (let x = 0; x < w; x += 18) box(x, foot + 12, 7, 1, '#dfc18a55');
  }
  ctx.restore();
  return function paint(time, launch) {
    ctx.save();
    if (harbor) {
      for (let i = 0; i < 25; i++) {
        const y = water + 2 + i * (h - water) / 26;
        const x = ledge - 5 + sin(time * 1.6 + i * 2) * (3 + i * .23);
        ctx.globalAlpha = .18 + .13 * sin(time * 2 + i);
        box(x, y, 3 + i * .27, 1, '#ffdb98');
        box((i * 37 + time * 1.3) % w, y, 3 + i % 5, 1, '#73aeb9');
      }
      ctx.globalAlpha = 1;
      const ship = w * .4 + sin(time * .06) * w * .16, y = water + 11 + sin(time * .8) * .6;
      box(ship - 8, y, 18, 2, '#0b192b');
      box(ship - 6, y + 2, 13, 1, '#75969e');
      box(ship - 3, y - 4, 6, 4, '#344c62');
      box(ship - 2, y - 3, 4, 2, '#e8c588');
      box(ship + 2, y - 8, 1, 4, '#294359');
      if (launch >= 0 && launch < 4) {
        const angle = PI * (.94 + launch * .26), reach = w * .8;
        ctx.globalAlpha = min(1, launch * 4, (4 - launch) * 2) * .17;
        ctx.fillStyle = '#ffe5ac';
        ctx.beginPath();
        ctx.moveTo(ledge, lamp);
        ctx.lineTo(ledge + cos(angle - .035) * reach, lamp + sin(angle - .035) * reach);
        ctx.lineTo(ledge + cos(angle + .035) * reach, lamp + sin(angle + .035) * reach);
        ctx.fill();
        ctx.globalAlpha = min(1, launch * 3, 4 - launch);
        glow(ledge, lamp, 16 * size, '#ffe0a477');
      }
    } else {
      for (let i = 0; i < lights.length; i++) {
        const [x, y, color] = lights[i];
        ctx.globalAlpha = .25 + .2 * sin(time * .45 + i * 4);
        box(x, y, 1, 2, color);
      }
      ctx.globalAlpha = .8;
      for (let i = 0; i < 8; i++) {
        const x = ((i * w / 8 + time * (i % 2 ? 7 : -5)) % w + w) % w;
        box(x, h * .89 + (i % 2 ? 8 : 10), 2, 1, i % 2 ? '#ffe4a1' : '#dc8e79');
      }
      for (let i = 0; i < 3; i++) {
        const age = launch - i * .6;
        if (age < 0 || age > 2.6) continue;
        const x = ledge - (compact ? 10 : 25) - i * 13, y = lamp - 13 - (i % 2) * 9;
        const burst = max(0, age - .45), spread = min(1, burst * 1.8) * (11 + i * 3);
        ctx.globalAlpha = min(1, age * 5, (2.6 - age) * .8);
        if (age < .45) box(x, lamp - age * 29, 1, 3, '#ffe2a0');
        else for (let ray = 0; ray < 16; ray++) {
          const a = ray * PI / 8 + i;
          const px = x + cos(a) * spread, py = y + sin(a) * spread + burst * burst * 3;
          box(px, py, 1, 1, ['#ffdd9d', '#a3d8d6', '#f3aca0'][i]);
          ctx.globalAlpha *= .7;
          box(px - cos(a) * 2, py - sin(a) * 2, 1, 1, '#ffdaa1');
          ctx.globalAlpha /= .7;
        }
      }
    }
    ctx.restore();
  };
}
