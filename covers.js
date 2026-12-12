/* 六幅离线像素插画。所有几何在固定画布内绘制，种子只影响景物细节。 */
function paintCover(canvas, style, seed) {
  canvas.width = 180;
  canvas.height = 270;
  const c = canvas.getContext('2d');
  c.imageSmoothingEnabled = false;
  let state = seed >>> 0;
  const rand = () => (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296;
  const { round, floor, sin, cos, sqrt, abs, PI, min, max } = Math;
  function box(x, y, w, h, color) {
    c.fillStyle = color;
    c.fillRect(round(x), round(y), max(1, round(w)), max(1, round(h)));
  }
  function line(x, y, X, Y, color, thick = 1) {
    const n = max(abs(X - x), abs(Y - y), 1);
    for (let i = 0; i <= n; i++) box(x + (X - x) * i / n, y + (Y - y) * i / n, thick, thick, color);
  }
  function disc(x, y, r, color) {
    for (let j = -round(r); j <= r; j++) {
      const d = floor(sqrt(max(0, r * r - j * j)));
      box(x - d, y + j, d * 2 + 1, 1, color);
    }
  }
  function poly(points, color) {
    const lo = max(0, floor(min(...points.map(p => p[1]))));
    const hi = min(269, round(max(...points.map(p => p[1]))));
    for (let y = lo; y <= hi; y++) {
      const xs = [];
      for (let j = 0; j < points.length; j++) {
        const a = points[j], b = points[(j + 1) % points.length];
        if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) xs.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
      }
      xs.sort((a, b) => a - b);
      for (let j = 0; j + 1 < xs.length; j += 2) box(xs[j], y, xs[j + 1] - xs[j] + 1, 1, color);
    }
  }
  function blend(a, b, t) {
    const rgb = (s, i) => parseInt(s.slice(i, i + 2), 16);
    return '#' + [1, 3, 5].map(i => round(rgb(a, i) * (1 - t) + rgb(b, i) * t).toString(16).padStart(2, '0')).join('');
  }
  function sky(stops) {
    for (let y = 0; y < 270; y++) {
      let j = 1;
      while (j < stops.length - 1 && y > stops[j][0]) j++;
      const [a, A] = stops[j - 1], [b, B] = stops[j];
      box(0, y, 180, 1, blend(A, B, min(1, max(0, round((y - a) / (b - a) * 20) / 20))));
    }
    for (let i = 0; i < 120; i++) {
      const x = floor(rand() * 180), y = floor(rand() * 114);
      box(x, y, 1, 1, y < 90 ? '#b7c9dd35' : '#f6d8b063');
      if (rand() > .96 && y > 35) { box(x - 1, y, 3, 1, '#b6c7dd50'); box(x, y - 1, 1, 3, '#b6c7dd50'); }
    }
    for (let i = 0; i < 190; i++) box(rand() * 180, rand() * 270, 1, 1, '#e9d6c00a');
  }
  function cloud(x, y, width, color, height = 9) {
    for (let j = 0; j < height; j++) {
      const taper = sqrt(max(0, 1 - (j / height) ** 2));
      box(x - width * taper / 2 + sin(j * .8) * 3, y + j, width * taper, 1, color);
    }
  }
  function pine(x, y, size, lit = false) {
    line(x, y, x - size * .06, y - size, '#081d28', 2);
    for (let j = .23; j < .92; j += .16) {
      const yy = y - size + size * j, w = size * j * .68;
      poly([[x - w, yy + 3], [x - 2, yy - 3], [x + w * .8, yy + 2]], '#0a2933');
      if (lit) line(x - w, yy + 2, x - 2, yy - 3, '#497166');
      box(x - w * .66, yy + 3, w, 2, '#071e29');
    }
  }
  function water(y, base, light, count = 230) {
    box(0, y, 180, 270 - y, base);
    for (let i = 0; i < count; i++) {
      const yy = y + rand() * (270 - y), x = rand() * 180;
      box(x, yy, 1 + rand() * (2 + (yy - y) * .09), 1, rand() > .5 ? light : '#061c3038');
    }
  }
  function mountain() {
    sky([[0, '#071a2c'], [88, '#16384b'], [135, '#c18480'], [185, '#f5bb88'], [270, '#153e4c']]);
    disc(48, 126, 24, '#db917f'); disc(48, 124, 20, '#f3bb90');
    for (let k = 0; k < 4; k++) {
      const colors = ['#738b96', '#547e89', '#396474', '#24485d'];
      const base = 156 + k * 13;
      const peaks = [[-8, base + 25], [9, base - 3 - k * 4], [23, base + 8], [39, base - 23], [47, base - 28], [56, base + 3], [70, base + 15], [92, base - 36 + k * 9], [103, base - 12], [119, base + 13], [143, base - 17], [158, base - 6], [184, base - 36], [190, 245], [-8, 245]];
      poly(peaks, colors[k]);
      // 岩壁沿山脊下落，远层保留雾化，近层呈现石脊。
      for (let j = 1; j < peaks.length - 3; j++) {
        const [x, y] = peaks[j];
        if (j % 2 === 0) continue;
        poly([[x, y + 2], [x - 3, y + 14], [x - 2, y + 23], [x - 9, base + 28], [x + 1, base + 20], [x + 3, y + 18]], ['#9ba7a2', '#74999a', '#547e85', '#376476'][k]);
        line(x + 1, y + 6, x + 5, y + 27, '#153e502d');
        for (let r = 0; r < 8; r++) {
          const yy = y + 10 + r * 3;
          box(x - r * .4, yy, 2 + rand() * 4, 1, '#bbbc9e30');
        }
      }
      for (let i = 0; i < 60; i++) {
        const x = rand() * 180, y = base + rand() * 30;
        line(x, y, x - 2, y + 8 + rand() * 12, '#b0c5b620');
      }
      for (let i = 0; i < 7; i++) {
        const x = i * 34 - 15 + rand() * 13;
        cloud(x, base + 12 + sin(i * 2 + k) * 4, 65, ['#e9b59e', '#e6c7ac', '#bdc9bc', '#8bb3b0'][k], 10);
        cloud(x - 4, base + 11 + sin(i * 2 + k) * 4, 51, ['#ffd3a3', '#f6d6ad', '#d0d3bb', '#a1c8ba'][k], 2);
      }
    }
    for (let j = 0; j < 20; j++) {
      const x = rand() * 111, y = 179 + j * 2;
      cloud(x, y, 16 + rand() * 33, j < 8 ? '#f1c7a350' : '#b8d1bc50', 2 + floor(rand() * 3));
      if (j % 3 === 0) cloud(x - 3, y, 13 + rand() * 15, '#e5dab054', 1);
    }
    poly([[91, 216], [111, 205], [121, 191], [151, 188], [171, 211], [180, 214], [180, 270], [65, 270]], '#0b2839');
    poly([[121, 193], [152, 191], [165, 207], [132, 208], [111, 218], [99, 218]], '#3f6262');
    line(111, 207, 150, 193, '#d4b482');
    for (let i = 0; i < 110; i++) {
      const x = 104 + rand() * 77, y = 214 + rand() * 55;
      line(x, y, x - 2 - rand() * 4, y + 3 + rand() * 8, rand() > .7 ? '#345052' : '#071e2e');
    }
    function hall(x, base) {
      box(x - 22, base - 3, 45, 3, '#bfa377');
      for (let f = 0; f < 3; f++) {
        const y = base - 10 - f * 20, w = 21 - f * 4;
        box(x - w + 4, y - 9, (w - 4) * 2, 15, '#6d4c3b');
        box(x - w + 6, y - 7, (w - 6) * 2, 10, '#ffc888');
        for (let j = -w + 5; j < w - 3; j += 5) box(x + j, y - 9, 2, 17, '#3b3a34');
        box(x - w + 2, y + 4, w * 2 - 4, 2, '#d7a16c');
        for (let j = -w; j <= w; j++) {
          const u = abs(j / w), top = y - 9 - round((1 - u) ** 1.7 * 10 + u ** 7 * 6);
          box(x + j, top, 1, y - 6 - top, '#132f37');
          box(x + j, top, 1, 1, '#b8b495');
          if (j % 4 === 0) box(x + j, top + 2, 1, 2, '#53706b');
        }
        line(x - w + 2, y + 8, x + w - 2, y + 8, '#18383c');
      }
      line(x, base - 72, x, base - 65, '#b0b59b');
      disc(x, base - 73, 1, '#e7b77a');
    }
    hall(132, 193);
    pine(167, 211, 53, true); pine(177, 220, 44, true); pine(94, 235, 26, true);
    pine(4, 266, 59, true); pine(20, 277, 48, true); pine(0, 226, 30);
    poly([[0, 245], [19, 240], [41, 242], [57, 247], [71, 245], [84, 258], [82, 270], [0, 270]], '#061d2c');
    line(22, 242, 49, 244, '#6b8271');
    disc(48, 230, 2, '#151e28'); box(46, 233, 4, 5, '#c54b46');
    poly([[46, 234], [50, 234], [53, 242], [44, 241]], '#df604e');
    line(49, 242, 49, 245, '#151c25'); line(46, 241, 45, 244, '#151c25');
    line(50, 235, 56, 233, '#e7906e'); box(55, 232, 4, 1, '#b8383c');
    for (let i = 0; i < 9; i++) { const x = 30 + rand() * 75, y = 172 + rand() * 58; box(x, y, 1, 2, '#ffd8a0'); box(x, y - 1, 1, 1, '#b97555'); }
  }
  function harbor() {
    sky([[0, '#091c34'], [95, '#244052'], [157, '#b87e85'], [191, '#efbc9b'], [270, '#132c45']]);
    disc(49, 124, 20, '#ccb3a2'); disc(55, 119, 20, '#3c4e62');
    for (let i = 0; i < 9; i++) cloud(i * 28, 164 + sin(i * 2) * 4, 46, '#a8788655', 4);
    poly([[0, 189], [20, 174], [37, 181], [60, 166], [83, 185], [121, 190]], '#34475c');
    water(190, '#163e52', '#81a7ab48');
    for (let i = 0; i < 65; i++) { const y = 191 + rand() * 75; box(122 + (rand() - .5) * (y - 182) * .65, y, rand() * 8 + 2, 1, '#f5cfa263'); }
    poly([[86, 234], [111, 215], [137, 218], [161, 236], [180, 236], [180, 270], [74, 270]], '#091e32');
    poly([[93, 235], [112, 220], [135, 222], [152, 235], [128, 232]], '#43616b');
    poly([[114, 217], [119, 150], [131, 150], [138, 220]], '#c3c5b1');
    poly([[125, 153], [131, 152], [138, 220], [126, 218]], '#7d989b');
    poly([[116, 180], [133, 180], [134, 188], [116, 188]], '#b75b59');
    box(122, 201, 5, 16, '#193e50'); box(123, 166, 3, 6, '#35566a');
    box(115, 148, 20, 4, '#153b50'); box(118, 136, 14, 12, '#f8dca4');
    box(119, 137, 3, 9, '#fff0c0'); box(126, 136, 2, 11, '#6f7166');
    poly([[113, 136], [125, 125], [138, 136]], '#1b3d51');
    line(125, 120, 125, 126, '#c6bfa6');
    poly([[118, 139], [0, 118], [0, 139], [118, 144]], '#ffe4aa16');
    poly([[131, 139], [180, 125], [180, 144], [131, 144]], '#ffe4aa19');
    line(113, 150, 137, 150, '#d7c9a0');
    poly([[28, 221], [62, 221], [56, 226], [35, 226]], '#101d30');
    line(47, 192, 47, 221, '#d1bfa7');
    poly([[45, 194], [30, 216], [45, 217]], '#e4b7a2');
    poly([[49, 197], [62, 215], [49, 217]], '#b57c83');
    box(34, 228, 24, 1, '#c0988d60');
    for (let i = 0; i < 5; i++) { const x = 16 + i * 15, y = 155 + sin(i) * 4; line(x - 2, y, x, y + 1, '#c3c5b5'); line(x, y + 1, x + 2, y, '#c3c5b5'); }
    pine(177, 264, 35); pine(169, 270, 24);
  }
  function city() {
    sky([[0, '#10172e'], [95, '#24223f'], [180, '#755b86'], [224, '#192d49'], [270, '#081d32']]);
    for (let k = 0; k < 3; k++) {
      for (let x = -6; x < 180;) {
        const w = 8 + floor(rand() * 15), h = 20 + rand() * 52 + k * 5, y = 225 - h;
        box(x, y, w, h + 5, ['#49506e', '#293c5b', '#122e49'][k]);
        line(x, y, x + w - 1, y, k === 2 ? '#5fb5b6' : '#9a8195');
        if (rand() > .6) line(x + w / 2, y - 9, x + w / 2, y, '#ad7a9a');
        for (let yy = y + 4; yy < 222; yy += 5) for (let xx = x + 2; xx < x + w - 1; xx += 4) {
          if (rand() > .4) box(xx, yy, 2, 2, rand() > .45 ? '#e2bd88' : '#6cbdc7');
        }
        if (k === 2 && rand() > .55) { box(x + 1, y + 7, 2, h - 13, '#d1759f'); box(x + 2, y + 7, 1, h - 13, '#f2b3bb'); }
        x += w + 3;
      }
    }
    const tx = 116;
    box(tx - 6, 147, 12, 78, '#244966');
    for (let y = 152; y < 222; y += 5) box(tx - 4, y, 8, 1, '#8cd0d0');
    box(tx - 11, 143, 22, 5, '#446a85'); box(tx - 8, 136, 16, 7, '#7c9cbd');
    box(tx - 5, 138, 10, 4, '#ffcf9b'); box(tx - 3, 130, 6, 6, '#557d97');
    line(tx, 112, tx, 130, '#aec2c3'); disc(tx, 111, 1, '#f3b2a8');
    for (const [x, y, size, col] of [[43, 121, 23, '#ffd8a1'], [153, 115, 17, '#b2dedb'], [78, 152, 11, '#efa7c0']]) {
      for (let i = 0; i < 24; i++) {
        const a = i / 24 * PI * 2, r = size * (.65 + rand() * .35);
        const X = x + cos(a) * r, Y = y + sin(a) * r + 3;
        line(x + cos(a) * r * .6, y + sin(a) * r * .6, X, Y, col + '75');
        box(X, Y, 1, 2, col); box(x + cos(a) * r * 1.13, Y + 3, 1, 1, col + '60');
      }
      disc(x, y, 1, '#fff0c1');
    }
    water(231, '#112941', '#719dad4a', 150);
    for (let i = 0; i < 140; i++) { const y = 232 + rand() * 38, x = rand() * 180; box(x, y, 2 + rand() * 6, 1, rand() > .5 ? '#d193ad55' : '#8fd2c64a'); }
    line(0, 225, 180, 225, '#cfb28f'); box(0, 227, 180, 4, '#101f36');
    line(13, 227, 13, 256, '#0b1e32', 3); line(160, 227, 160, 256, '#0b1e32', 3);
    line(15, 232, 61, 246, '#0b1e32', 2); line(161, 232, 118, 246, '#0b1e32', 2);
  }
  function train() {
    sky([[0, '#21182e'], [87, '#543044'], [137, '#c96562'], [181, '#f2b181'], [270, '#202236']]);
    disc(127, 134, 28, '#e89c7a'); disc(127, 132, 25, '#f7be8a');
    for (let i = 0; i < 13; i++) cloud(rand() * 180, 118 + rand() * 50, 23 + rand() * 54, '#743d5860', 3);
    for (let k = 0; k < 2; k++) {
      const pts = [[0, 200]];
      for (let x = 0; x <= 190; x += 10) pts.push([x, 176 + sin(x * .04 + k * 3) * 11 + rand() * 7 + k * 10]);
      pts.push([180, 221], [0, 221]); poly(pts, k ? '#43334c' : '#81536c');
    }
    poly([[0, 219], [86, 206], [150, 270], [0, 270]], '#1a2333');
    poly([[69, 209], [91, 209], [180, 270], [95, 270]], '#39303b');
    line(77, 209, 133, 270, '#d19879', 2); line(87, 209, 176, 270, '#e6b28b', 2);
    for (let i = 0; i < 14; i++) { const t = i / 14, y = 210 + t * t * 61; line(76 + (y - 209) * .9, y, 89 + (y - 209) * 1.4, y, '#151c2b', 2); }
    poly([[105, 166], [131, 166], [146, 184], [146, 219], [106, 219], [102, 204]], '#1e3343');
    poly([[131, 168], [151, 156], [180, 177], [180, 210], [146, 217], [146, 183]], '#3a454d');
    poly([[137, 173], [152, 166], [179, 184], [179, 195], [146, 189]], '#ffd69b');
    for (let i = 0; i < 5; i++) line(144 + i * 8, 170 + i * 4, 144 + i * 8, 194 + i * 2, '#304151', 2);
    poly([[108, 170], [128, 170], [136, 184], [108, 184]], '#a2c4c4');
    poly([[111, 172], [126, 172], [131, 181], [111, 181]], '#ead2ad');
    box(106, 187, 33, 11, '#993f42'); box(107, 198, 36, 11, '#c27859');
    box(109, 205, 32, 3, '#e6ad74'); box(111, 210, 27, 7, '#152739');
    disc(112, 200, 3, '#fff0bd'); disc(134, 200, 3, '#fff0bd');
    box(118, 190, 10, 2, '#eab98c'); box(117, 194, 13, 1, '#65383c');
    for (let i = 0; i < 7; i++) cloud(117 - i * 5, 162 - i * 6, 17 + i * 3, '#e6b59c55', 5);
    box(0, 218, 69, 5, '#ba8a72'); box(0, 223, 68, 3, '#534052');
    box(17, 160, 4, 59, '#342937'); box(17, 159, 4, 1, '#bd927c');
    poly([[-7, 159], [39, 159], [55, 171], [0, 169]], '#252738'); line(0, 160, 39, 160, '#c58d77');
    box(27, 174, 2, 10, '#503845'); box(25, 176, 6, 6, '#ffd193');
    line(57, 183, 57, 217, '#242d39', 2); poly([[58, 184], [72, 187], [58, 194]], '#d54c50'); line(59, 184, 70, 187, '#f49c76');
    disc(39, 204, 2, '#152231'); box(37, 207, 5, 9, '#1b2d3d'); line(38, 216, 37, 220, '#132332'); line(41, 216, 42, 220, '#132332');
  }
  function clock() {
    sky([[0, '#11162c'], [90, '#252445'], [170, '#484365'], [270, '#131e39']]);
    for (let i = 0; i < 190; i++) { const x = rand() * 180, y = 90 + rand() * 180; box(x, y, 1, 1, rand() > .8 ? '#ffe5b4' : '#9199bd80'); }
    for (let a = 0; a < PI * 2; a += .025) { const x = 89 + cos(a) * 91, y = 177 + sin(a) * 29; box(x, y, 1, 1, '#b3a0c06b'); }
    disc(93, 110, 14, '#a87b54'); disc(93, 110, 10, '#24233d'); box(88, 115, 10, 11, '#dfb97d'); box(90, 115, 2, 10, '#ffe1a2');
    disc(93, 185, 67, '#563c42'); disc(91, 181, 67, '#a67d58'); disc(90, 179, 64, '#e0b981'); disc(90, 179, 60, '#695448');
    disc(90, 179, 57, '#182b40'); disc(90, 179, 54, '#23384c');
    for (let a = 0; a < PI * 2; a += PI / 90) { const r = 62; box(90 + cos(a) * r, 179 + sin(a) * r, 1, 1, '#ffdfa2'); }
    function gear(x, y, r, teeth) {
      for (let i = 0; i < teeth; i++) { const a = i / teeth * PI * 2; disc(x + cos(a) * r, y + sin(a) * r, 2, '#c29a69'); }
      disc(x, y, r, '#c39b6b'); disc(x, y, r - 2, '#504f4c');
      for (let i = 0; i < 5; i++) { const a = i / 5 * PI * 2; line(x, y, x + cos(a) * (r - 3), y + sin(a) * (r - 3), '#c7a579', 2); }
      disc(x, y, 3, '#ead29a'); disc(x, y, 1, '#43505b');
    }
    gear(67, 195, 20, 15); gear(111, 205, 15, 12); gear(111, 158, 19, 14); gear(80, 149, 10, 10);
    for (let i = 0; i < 60; i++) {
      const a = i / 60 * PI * 2 - PI / 2, r = i % 5 === 0 ? 46 : 49;
      line(90 + cos(a) * r, 179 + sin(a) * r, 90 + cos(a) * 52, 179 + sin(a) * 52, '#e6c58e', i % 5 === 0 ? 2 : 1);
    }
    poly([[88, 180], [92, 177], [112, 141], [104, 177], [91, 183]], '#e7c78c');
    poly([[88, 180], [91, 176], [62, 158], [72, 174], [91, 183]], '#f1d6a0');
    disc(90, 179, 5, '#947245'); disc(90, 179, 3, '#ffe0a5'); disc(90, 179, 1, '#66584e');
    for (let i = 0; i < 8; i++) { disc(150 + i * 4, 228 + sin(i * .7) * 5, 4, '#bc986e'); disc(150 + i * 4, 228 + sin(i * .7) * 5, 2, '#29334b'); }
    line(28, 234, 50, 251, '#9c8fa3'); disc(25, 232, 2, '#e1d2be');
  }
  function tide() {
    sky([[0, '#081e2a'], [90, '#153b43'], [160, '#4c7d7b'], [270, '#073340']]);
    disc(132, 119, 17, '#bad8c0'); disc(138, 113, 17, '#2b555b');
    for (let i = 0; i < 11; i++) cloud(i * 22, 151 + sin(i) * 6, 40, '#6c989082', 3);
    water(177, '#245d66', '#a9c9ad55');
    poly([[0, 170], [9, 151], [29, 138], [56, 135], [79, 142], [99, 160], [112, 187], [118, 219], [148, 233], [180, 234], [180, 270], [0, 270]], '#0b4858');
    poly([[0, 172], [11, 152], [32, 141], [55, 140], [77, 149], [93, 166], [101, 186], [103, 201], [94, 195], [82, 176], [69, 165], [54, 159], [37, 161], [20, 175]], '#438e8c');
    poly([[0, 167], [16, 148], [35, 139], [57, 139], [79, 149], [94, 166], [100, 183], [97, 188], [86, 169], [70, 157], [51, 151], [34, 154], [17, 166]], '#bad8bb');
    poly([[1, 165], [19, 147], [39, 141], [57, 142], [76, 151], [86, 160], [73, 153], [56, 147], [38, 147], [22, 156]], '#eff0ce');
    // 卷起的浪尖向内反折，泡沫下方留出暗色浪穴。
    poly([[55, 142], [76, 146], [91, 158], [102, 175], [106, 190], [101, 195], [95, 184], [85, 173], [75, 171], [80, 177], [90, 190], [94, 206], [88, 196], [79, 183], [64, 173], [43, 170], [22, 176]], '#499b98');
    poly([[56, 144], [77, 150], [91, 162], [100, 178], [102, 188], [96, 181], [88, 170], [76, 166], [65, 167], [56, 165], [73, 161], [84, 165], [93, 174], [88, 161], [74, 151]], '#d1e7c6');
    line(72, 148, 83, 155, '#f1f2d0');
    for (let j = 0; j < 12; j++) {
      const x = 77 + j * 2, y = 153 + j * 2.8;
      box(x + rand() * 3, y, 1, 2 + rand() * 4, '#d8edca');
      box(x + 3 + rand() * 6, y + 2, 1, 1, '#f2f3d6');
    }
    poly([[0, 184], [21, 173], [39, 167], [56, 170], [71, 180], [79, 195], [95, 220], [122, 237], [156, 246], [180, 245], [180, 270], [0, 270]], '#126072');
    for (let i = 0; i < 105; i++) {
      const y = 180 + rand() * 85, x = rand() * 180;
      const edge = 15 + (y - 180) * 1.3;
      if (x < edge) line(x, y, x + 4 + rand() * 9, y + 3, rand() > .6 ? '#318995' : '#0a435d');
    }
    for (let i = 0; i < 100; i++) {
      const t = rand(), x = 8 + t * 87, y = 158 - sin(t * PI) * 17 + t * t * 34;
      box(x + rand() * 7, y - rand() * 14, rand() > .8 ? 2 : 1, 1, '#d9edcd');
    }
    poly([[0, 227], [21, 218], [43, 225], [67, 242], [94, 250], [120, 251], [154, 258], [180, 252], [180, 257], [151, 263], [117, 256], [92, 256], [65, 248], [40, 232], [19, 225], [0, 234]], '#c7e6ca');
    for (let i = 0; i < 100; i++) { const x = rand() * 180, y = 248 + sin(x * .045) * 13 + rand() * 7; box(x, y, 1 + rand() * 3, 1, '#ecf2d490'); }
    line(137, 182, 137, 208, '#e7d9b5'); poly([[136, 184], [122, 203], [136, 202]], '#c8554d'); poly([[140, 187], [151, 202], [140, 202]], '#f4b18a');
    poly([[119, 207], [153, 205], [147, 214], [126, 215]], '#bd4947'); line(121, 207, 151, 205, '#ffb98c'); line(127, 217, 147, 216, '#d9e3c5');
    for (let i = 0; i < 7; i++) box(119 + rand() * 42, 219 + rand() * 8, 2 + rand() * 5, 1, '#9fd8bc');
  }
  const painters = { mountain, harbor, city, train, clock, tide };
  (painters[style] || mountain)();
  // 统一暗角，保持标题区和底部标记区域的可读性。
  for (let x = 0; x < 180; x++) {
    const alpha = max(0, (abs(x - 90) - 60) / 30) * .16;
    box(x, 0, 1, 270, 'rgba(3,12,25,' + alpha + ')');
  }
  for (let y = 251; y < 270; y++) box(0, y, 180, 1, 'rgba(3,12,25,' + (y - 250) / 75 + ')');
}

// 只更新选中那本书，封面和内页共用一个时钟和一张底图。
function coverAnimator(cover, leaf, style) {
  const base = document.createElement('canvas');
  base.width = leaf.width = cover.width;
  base.height = leaf.height = cover.height;
  base.getContext('2d').drawImage(cover, 0, 0);
  const front = cover.getContext('2d');
  const inside = leaf.getContext('2d');
  const { sin, cos, floor, round, PI } = Math;
  function dot(x, y, color, size = 1) {
    front.fillStyle = color;
    front.fillRect(round(x), round(y), size, 1);
  }
  function glow(x, y, size, alpha) {
    const gradient = front.createRadialGradient(x, y, 0, x, y, size);
    gradient.addColorStop(0, '#fff4cd');
    gradient.addColorStop(.25, '#ffb458aa');
    gradient.addColorStop(1, '#ff973100');
    front.fillStyle = gradient;
    front.globalAlpha = alpha;
    front.fillRect(x - size, y - size, size * 2, size * 2);
    front.globalAlpha = 1;
  }
  const movement = {
    mountain(t) {
      for (let i = 0; i < 5; i++) {
        const x = 31 + (t * 13 % 227) - i * 11;
        const y = 112 + sin(x / 25) * 6 + sin(i * 3.8) * 7 - x / 13;
        const flap = round(sin(t * 5 + i) * 1.6);
        dot(x, y, '#1a3645', 2);
        for (const d of [-1, 1]) {
          dot(x + d, y - 1, '#1a3645', 2);
          dot(x + d * 3, y - flap, '#1a3645', 2);
        }
      }
      for (let i = 0; i < 12; i++) {
        const x = (31 * i + t * 4) % 120;
        dot(x, 184 + i * 3, '#f5f3cc65', 6 + i);
      }
    },
    train(t) {
      for (let i = 0; i < 32; i++) {
        const age = (t * .3 + i * .217) % 1;
        const x = 116 - age * 49 + sin(5 * i + age * 3) * age * 28;
        dot(x, 161 - age * 61, '#ffdfaeaa', i % 2 + 1);
      }
      for (const x of [112, 134]) glow(x, 200, 21, .68 + .25 * sin(3 * t));
    },
    clock(t) {
      const angle = (floor(t) + 20) * PI / 30;
      for (let r = 4; r < 49; r++) dot(90 + sin(angle) * r, 179 - cos(angle) * r, '#f27e59');
      glow(90 + sin(angle) * 49, 179 - cos(angle) * 49, 6, .8);
    },
    tide(t) {
      for (let i = 0; i < 40; i++) {
        const u = (i * .618 + t * .47) % 1;
        dot(59 + u * (27 + i % 13), 142 - u * (50 + i % 21) + u * u * 79, '#ebffddd9', 1 + i % 2);
        dot(111 + (i * 7 + t * 8) % 70, 177 + (i * 17) % 54, '#a4d9d89c', i % 5 + 1);
      }
    },
    harbor(t) {
      const y = 135 + sin(t * 1.1) * 31;
      for (let x = 0; x < 119; x++) {
        const k = 1 - x / 119;
        front.fillStyle = '#fff0b329';
        front.fillRect(x, 141 + round((y - 151) * k), 1, 2 + round(20 * k));
      }
      glow(123, 141, 17, .8);
    },
    city(t) {
      for (const [x, y] of [[43, 121], [153, 115], [78, 152]]) {
        const u = (t * .4 + x * .23) % 1;
        for (let i = 0; i < 17; i++) {
          const r = (1 - (1 - u) ** 3) * (i % 3 + 3) * 4;
          dot(x + sin(i * 2.4) * r, y + cos(i * 2.4) * r + 13 * u * u, 'rgba(255,230,183,' + (1 - u) + ')');
        }
      }
    },
  };
  let frame;
  return time => {
    const step = floor(time * 15);
    if (step === frame) return;
    frame = step;
    front.drawImage(base, 0, 0);
    movement[style](time);
    inside.drawImage(cover, 0, 0);
  };
}
