export const SCENES = Object.freeze(['night', 'rain', 'embers', 'leaves', 'dawn', 'snow', 'storm', 'mist', 'sunset']);

const rules = [
  {
    scene: 'storm',
    title: /雷雨|暴雨|风暴|雷鸣|惊雷|电闪雷鸣/u,
    present: /(?:雷声|雷鸣)(?:阵阵|隆隆|轰鸣)|(?:雷声|炸雷|惊雷|霹雳|闪电|雷电|电光).{0,8}(?:响|劈|炸|划|闪|照|震)|(?:狂风|暴风).{0,8}(?:呼啸|怒吼|卷起|骤起)|(?:暴雨|雷雨|风暴)(?:骤起|突至|倾盆|袭来|来袭|来了)|(?:雷雨|风雨)交加|电闪雷鸣/u,
  },
  {
    scene: 'snow',
    title: /雪夜|雪中|雪原|雪落|落雪|飞雪|大雪|初雪|雪地|冬雪|^雪$/u,
    present: /(?:雪花|飞雪|大雪|小雪|细雪|白雪).{0,10}(?:飘落|落下|飘|飞舞|纷飞|纷扬|铺|覆盖)|(?:下起|下着|开始下)(?:了)?(?:大|小|鹅毛大)?雪|(?:地面|屋顶|街道|山坡|山头).{0,8}(?:积雪|覆.{0,2}雪)|(?:窗外|屋外|门外).{0,8}(?:飘雪|飞雪)/u,
  },
  {
    scene: 'rain',
    title: /雨夜|夜雨|听雨|雨中|雨幕|春雨|秋雨|细雨|落雨|雨天|雨季|大雨|^雨$/u,
    present: /(?:屋顶|屋檐|屋里|房顶|天花板|屋子|屋内|棚顶|殿|房子).{0,6}漏雨|(?:雨点|雨滴|雨丝|细雨|小雨|大雨|阵雨|冷雨|秋雨|春雨).{0,10}(?:落|敲|打|飘|洒|淋|滴|下|沾|湿|连绵)|(?:下起|下着|开始下|忽然下|突然下)(?:了)?(?:大|小|细|冷|阵)?雨|(?:窗外|门外|屋外|城外|天空|天上|空中|街上).{0,8}(?:下雨|飘雨|雨幕|雨声)|雨声(?:响起|淅沥|沙沙|渐密|不断)|(?:细雨|大雨)(?:绵绵|淅沥|倾盆)|雨幕(?:笼罩|垂落|铺开)/u,
  },
  {
    scene: 'embers',
    title: /炉火|篝火|炭火|壁炉/u,
    present: /火光(?:冲天|映红|照亮)|(?:烈火|大火|火焰)(?:熊熊|蔓延|腾起|升腾)|(?:炉火|篝火|炭火|壁炉里的火|火炉里的火).{0,10}(?:燃|跳|映|摇|亮|升|噼啪|暖|烧)|(?:火炉|壁炉).{0,8}(?:烧着|燃着|生起|点燃)|(?:点起|燃起|生起|点燃)(?:了)?(?:一[堆盆团])?(?:篝火|炉火|炭火)/u,
  },
  {
    scene: 'mist',
    title: /雾中|迷雾|晨雾|山雾|浓雾|薄雾|起雾|雾起|^雾$/u,
    present: /(?:浓雾|薄雾|晨雾|山雾|白雾|大雾).{0,10}(?:笼|弥|漫|涌|升|遮|裹|浮)|雾气.{0,8}(?:弥漫|笼罩|升腾|涌来|漫上)|(?:四周|山间|林间|江面|湖面|河面).{0,8}(?:起雾|雾蒙蒙)|(?:起了|升起|涌起)(?:一[层片团])?(?:浓雾|薄雾|白雾)/u,
  },
  {
    scene: 'leaves',
    title: /秋风|落叶|叶落|深秋/u,
    present: /(?:落叶|枯叶|黄叶|红叶).{0,8}(?:飘|飞|卷|舞|打转|翻滚)|秋风.{0,8}(?:吹|卷|拂|掠)|风.{0,6}(?:卷起|吹起|吹落).{0,6}(?:树叶|落叶|枯叶|黄叶)|树叶.{0,6}(?:飘落|纷落)/u,
  },
  {
    scene: 'dawn',
    title: /黎明|破晓|拂晓|晨光|晨曦|朝阳|清晨|天亮|日出/u,
    present: /(?:晨光|曙光|朝阳|晨曦).{0,10}(?:照|透|洒|升|染|露|亮|穿|铺)|(?:东方|东边|天边|天际).{0,8}(?:泛白|发白|鱼肚白|破晓)|(?:天色|天空|天).{0,6}(?:亮了|渐亮|放亮)|(?:拂晓|破晓|清晨)(?:时分|已至|到了)|(?:太阳|红日).{0,8}(?:升起|升出|初升)|天刚(?:擦)?亮|^(?:次日|翌日|第二天|隔天)?清晨(?:$|时分)/u,
  },
  {
    scene: 'sunset',
    title: /日落|夕阳|落日|黄昏|晚霞|傍晚/u,
    present: /(?:夕阳|落日|斜阳).{0,6}(?:西下|如血|沉下|西沉|沉入|染红|映红|落下)|晚霞.{0,6}(?:映|铺|漫|染)|(?:黄昏|傍晚)(?:时分|将至|到来|已至|$)/u,
  },
  {
    scene: 'night',
    title: /深夜|午夜|夜半|夜幕|月夜|月光|星夜|暮色/u,
    present: /(?:夜色|暮色).{0,8}(?:降|笼|深|沉|四合|漫|暗|渐浓)|(?:月光|星光).{0,8}(?:洒|照|落|铺|透|映)|(?:天色|天空|天).{0,6}(?:黑了|暗下|渐暗)|夜幕.{0,6}(?:降临|低垂|笼罩)|(?:入夜|深夜|夜半|午夜)(?:时分|已至|到了)|繁星(?:满天|闪烁)|星空(?:璀璨|闪烁)/u,
  },
];

const noncurrent = /仿佛|好似|犹如|如同|宛如|像|一般|般|心[里中头]|眼[里中]|脑海|梦[里中]|回忆|记得|想起|想象|传说|故事[里中]|画[里中]|照片|屏幕|明[天日早晚]|后[天日]|将[要会至]|快[要将]|即将|待到|等到|待会|到时|会有|预报|预告|预感|据说|听说|盼着|希望|担心|如果|假如|一旦|但愿|可能|也许|恐怕|还[要会]|(?:他说|她说|问道|说道|念道|喊道|答道)|炉火纯青|雪中送炭|风雨无阻|落叶归根|落叶松|朝阳区|风暴研究/u;
const negated = /没有|并未|尚未|未曾|不曾|不是|不会|从未|不见|不再|并无|毫无|无雨|无雪|哪有|哪来|难道|(?:不|未|没)(?:能|在|下|燃|响|落|飘|照|升|笼|闻|听)|看不到/u;
const quotation = new Map([['“', '”'], ['「', '」'], ['『', '』'], ['"', '"'], ['‘', '’'], ['《', '》']]);

function detect(text, title = false) {
  let closing = null;
  let narration = '';
  for (const character of text) {
    if (closing) {
      if (character === closing) closing = null;
    } else if (quotation.has(character)) {
      closing = quotation.get(character);
      narration += ' ';
    } else {
      narration += character;
    }
  }
  const clauses = narration.split(/[。！？；\n]/u)
    .filter(sentence => !noncurrent.test(sentence))
    .flatMap(sentence => sentence.split(/[，,]/u))
    .filter(clause => !negated.test(clause));
  const rule = rules.find(candidate => clauses.some(clause => (title ? candidate.title : candidate.present).test(clause)));
  return rule?.scene ?? null;
}

function record(value) {
  return value !== null && typeof value === 'object'
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function validScene(value) {
  return SCENES.includes(value);
}

function validate(chapter, options) {
  if (!record(chapter) || typeof chapter.heading !== 'string' || typeof chapter.title !== 'string'
    || !Array.isArray(chapter.paragraphs) || Array.from(chapter.paragraphs).some(text => typeof text !== 'string')) {
    throw new Error('章节格式无效。');
  }
  if (!record(options) || Object.keys(options).some(key => !['scene', 'fallback', 'cues'].includes(key))) {
    throw new Error('场景配置格式无效。');
  }
  for (const key of ['scene', 'fallback']) {
    if (Object.hasOwn(options, key) && !validScene(options[key])) throw new Error('场景配置含无效场景。');
  }
  if (Object.hasOwn(options, 'cues') && (!Array.isArray(options.cues) || Array.from(options.cues).some(cue =>
    !record(cue) || Object.keys(cue).some(key => !['at', 'scene'].includes(key))
    || typeof cue.at !== 'string' || !cue.at.trim() || !validScene(cue.scene)))) {
    throw new Error('段落场景配置无效。');
  }
}

function anchorCues(paragraphs, cues) {
  const used = new Set();
  return cues.map(cue => {
    let index = -1;
    for (let paragraph = 0; paragraph < paragraphs.length; paragraph += 1) {
      const first = paragraphs[paragraph].indexOf(cue.at);
      if (first === -1) continue;
      if (index !== -1 || paragraphs[paragraph].indexOf(cue.at, first + 1) !== -1) {
        throw new Error('段落场景锚点重复，请使用唯一短语。');
      }
      index = paragraph;
    }
    if (index === -1) throw new Error('段落场景锚点未命中，请检查配置。');
    if (used.has(index)) throw new Error('同一段落不能配置多个场景。');
    used.add(index);
    return { index, scene: cue.scene };
  }).sort((left, right) => left.index - right.index);
}

/** 输入章名与分段正文，返回章首场景和从零计数的段内切换。 */
export function planScenes(chapter, options = {}) {
  validate(chapter, options);
  const scene = options.scene ?? detect(chapter.paragraphs[0] ?? '') ?? detect(chapter.title, true) ?? options.fallback ?? 'night';
  if (Object.hasOwn(options, 'cues')) return { scene, cues: anchorCues(chapter.paragraphs, options.cues) };

  const cues = [];
  let current = scene;
  let lastChange = -2;
  for (let index = 1; index < chapter.paragraphs.length; index += 1) {
    if (index - lastChange < 3) continue;
    const next = detect(chapter.paragraphs[index]);
    if (next && next !== current) {
      cues.push({ index, scene: next });
      current = next;
      lastChange = index;
    }
  }
  return { scene, cues };
}
