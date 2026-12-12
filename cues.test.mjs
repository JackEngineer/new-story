import assert from 'node:assert/strict';
import test from 'node:test';
import { planScenes, SCENES } from './cues.mjs';

const chapter = (paragraphs, title = '远行', heading = '第一章') => ({ heading, title, paragraphs });

test('无环境证据时使用回退场景，章序不参与判断', () => {
  assert.deepEqual(SCENES, ['night', 'rain', 'embers', 'leaves', 'dawn', 'snow', 'storm', 'mist', 'sunset']);
  for (const heading of ['第一章', '第二章', '第九十九章']) {
    assert.deepEqual(planScenes(chapter(['他把钥匙放在桌上。'], '远行', heading)), { scene: 'night', cues: [] });
  }
  assert.deepEqual(planScenes(chapter(['他走进房间。']), { fallback: 'mist' }), { scene: 'mist', cues: [] });
});

test('场景来自章名或开头的具体环境', () => {
  const examples = {
    sunset: '夕阳西下，最后一班船离开了码头。',
    night: '夜幕降临，月光洒在台阶上。',
    rain: '窗外下起了小雨。',
    embers: '屋里的炉火静静燃烧。',
    leaves: '秋风卷起路边的落叶。',
    dawn: '晨光透过窗帘照进来。',
    snow: '雪花从灰白的天空飘落。',
    storm: '雷声隆隆，闪电划破天空。',
    mist: '浓雾笼罩着山谷。',
  };
  for (const [sentence, kind] of [['屋顶又漏雨了。', 'rain'], ['天刚擦亮。', 'dawn'], ['次日清晨，村口来了客人。', 'dawn'], ['山后火光冲天。', 'embers']]) {
    assert.equal(planScenes(chapter([sentence])).scene, kind);
  }
  for (const [scene, paragraph] of Object.entries(examples)) {
    assert.equal(planScenes(chapter([paragraph])).scene, scene);
  }
  for (const [title, scene] of Object.entries({ 雨夜: 'rain', 雪: 'snow', 清晨: 'dawn', 薄雾: 'mist' })) {
    assert.equal(planScenes(chapter(['船已靠岸。'], title)).scene, scene);
  }
  assert.equal(planScenes(chapter(['晨光照进屋里。'], '雨夜')).scene, 'dawn');
});

test('章首不读取后文，段内仅在明确环境变化时稀疏切换', () => {
  const result = planScenes(chapter([
    '他沿着石阶往上走。',
    '窗外下起了小雨。',
    '雨点敲打着窗沿。',
    '他把行李搬进了屋。',
    '入夜后，炉火在屋里燃烧。',
    '雪花飘落，地面渐渐发白。',
    '他拆开一封信。',
    '屋外的雪花还在缓缓飘落。',
  ]));
  assert.deepEqual(result, {
    scene: 'night',
    cues: [{ index: 1, scene: 'rain' }, { index: 4, scene: 'embers' }, { index: 7, scene: 'snow' }],
  });
});

test('否定、比喻、回忆、预告和对话不当作当前环境', () => {
  const misleading = [
    '没有下雨。', '屋外并未下雪。', '炉火没有燃烧。', '雷声不再响起。',
    '他的心里像有一团炉火在燃烧。', '她的眼中仿佛雪花飘落。',
    '他想起那年大雪纷飞。', '明天晨光照进屋里时再出发。',
    '如果窗外下起小雨，我们就留下。', '天气预报说雪花将会飘落。',
    '“雷声隆隆，暴雨倾盆。”他念出信里的句子。',
    '「浓雾笼罩着山谷。」她说。',
    '他说：“先检查炉火。”', '他收好雨伞，翻开风暴研究笔记。',
    '他点亮屏幕，画中晨光洒在门前。',
    '如果下雨，炉火就燃烧起来。', '他想起，浓雾笼罩着山谷。',
    '他说晨光照进屋里。', '她说雪花正在飘落。',
    '“浓雾笼罩着山谷。', '他翻开《晨光照进屋里》。',
    '窗外不下雨。', '炉火并不燃烧。', '看不到雪花飘落。',
  ];
  for (const text of misleading) {
    assert.deepEqual(planScenes(chapter([text], '启程')), { scene: 'night', cues: [] });
    assert.deepEqual(planScenes(chapter(['他回到家。', text])), { scene: 'night', cues: [] });
  }
  assert.equal(planScenes(chapter(['“明天有雨。”她说。窗外的雪花正在飘落。'])).scene, 'snow');
  assert.equal(planScenes(chapter(['夜幕降临，雨点敲打着窗沿。'])).scene, 'rain');
  for (const title of ['炉火纯青', '雪中送炭', '心中的风暴', '落叶归根', '落叶松', '朝阳区往事', '风暴研究笔记']) {
    assert.equal(planScenes(chapter(['他回到家。'], title)).scene, 'night');
  }
});

test('显式章首与段落配置覆盖自动判断，空 cues 禁用段内切换', () => {
  const input = chapter(['晨光照进屋里。', '窗外下起小雨。', '他写下停泊记号。']);
  assert.deepEqual(planScenes(input, { scene: 'mist', cues: [] }), { scene: 'mist', cues: [] });
  assert.deepEqual(planScenes(input, { scene: 'snow', cues: [{ at: '停泊记号', scene: 'embers' }] }), {
    scene: 'snow', cues: [{ index: 2, scene: 'embers' }],
  });
  assert.deepEqual(planScenes(input, { cues: [] }), { scene: 'dawn', cues: [] });
});

test('短语锚点随增段移动，返回索引排序且不包含原文', () => {
  const options = { cues: [{ at: '红漆木门', scene: 'embers' }, { at: '石桥', scene: 'mist' }] };
  const input = chapter(['她背上行囊。', '她走过石桥。', '她推开红漆木门。']);
  assert.deepEqual(planScenes(input, options), { scene: 'night', cues: [{ index: 1, scene: 'mist' }, { index: 2, scene: 'embers' }] });
  const revised = { ...input, paragraphs: ['钟敲了三下。', ...input.paragraphs] };
  assert.deepEqual(planScenes(revised, options), { scene: 'night', cues: [{ index: 2, scene: 'mist' }, { index: 3, scene: 'embers' }] });
  assert.deepEqual(input.paragraphs, ['她背上行囊。', '她走过石桥。', '她推开红漆木门。']);
  assert.deepEqual(options.cues, [{ at: '红漆木门', scene: 'embers' }, { at: '石桥', scene: 'mist' }]);
});

test('锚点不存在、重复、同段重复与空锚点均拒绝且不泄露内容', () => {
  const input = chapter(['私密标记/secret/path 在这里出现。', '相同短语重复，相同短语重复。'], '不能公开的标题');
  const invalid = [
    [{ at: '没有这句话', scene: 'rain' }],
    [{ at: '相同短语', scene: 'rain' }],
    [{ at: '私密标记', scene: 'rain' }, { at: '/secret/path', scene: 'snow' }],
    [{ at: '私密标记', scene: 'rain' }, { at: '私密标记', scene: 'snow' }],
    [{ at: '', scene: 'rain' }], [{ at: '  ', scene: 'rain' }],
  ];
  for (const cues of invalid) {
    assert.throws(() => planScenes(input, { cues }), error => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /[\u4e00-\u9fff]/u);
      assert.doesNotMatch(error.message, /私密|secret|相同短语|没有这句话|不能公开/u);
      return true;
    });
  }
  assert.throws(() => planScenes(chapter(['短语', '短语']), { cues: [{ at: '短语', scene: 'rain' }] }));
});

test('拒绝非法形状和场景名，不悄悄忽略拼错的配置', () => {
  const input = chapter(['她关上门。']);
  for (const options of [null, [], new Date(), 'rain', { scene: 'RAIN' }, { scene: undefined }, { fallback: 'cloud' }, { cue: [] },
    { cues: null }, { cues: [null] }, { cues: Array(1) }, { cues: [{ at: 2, scene: 'rain' }] },
    { cues: [{ at: '门', scene: 'rain', extra: true }] }, { cues: [{ at: '门', scene: 'cloud' }] }]) {
    assert.throws(() => planScenes(input, options), /配置/u);
  }
  for (const invalid of [null, {}, { ...input, title: 2 }, { ...input, paragraphs: '正文' }, { ...input, paragraphs: [null] }, { ...input, paragraphs: Array(1) }]) {
    assert.throws(() => planScenes(invalid), /章节/u);
  }
});
