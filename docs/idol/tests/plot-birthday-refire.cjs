// node docs/idol/tests/plot-birthday-refire.cjs — 年度剧情新一年重新就绪的纯逻辑测试，内存存档，不联网。
// 场景：去年的「我的生日」停在 done（去年演出后跨年没重置），今年生日那天必须能重新 ready 并排日程，
// 不然 yearlyStops 的生日停点永远等不到剧情池排程，时间会永远卡在生日当天。
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript'), assert = require('node:assert/strict');
const ROOT = path.resolve(__dirname, '../../../lib');
const DAY = 864e5;
let now = new Date(2026, 11, 8, 10).getTime();
class Clock extends Date { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } }
const kv = new Map();
let career = { stage: 'trainee', companyId: null, signedAt: now - 10 * DAY, nodes: [], offers: [], facts: [] };
const mocks = {
  './kv-db': { kvGet: k => kv.get(k) || null, kvSet: (k, v) => kv.set(k, v) },
  './idol-career': { loadCareer: () => career, saveCareer: c => { career = c; }, addToCalendar: () => {} },
  './trainee-card': { loadTraineeCard: () => JSON.parse(kv.get('idol_trainee_card_v1') || 'null') },
  './idol-people': { loadProfiles: () => ({}), RELATIONS: [] },
  './character-storage': { loadCharacters: () => [] },
  './idol-roster-live': { loadRoster: () => null, settlePlayerBonus: () => {}, formatClassGain: () => '' },
  './idol-fame': { fameTotal: () => 0 },
  './idol-starroad': { loadGrades: () => [] },
  './idol-calendar': { findLunar: () => null },
  './idol-mainline': { mainlineState: () => [] },
};
const cache = {};
function load(name) {
  if (mocks[name]) return mocks[name];
  if (cache[name]) return cache[name].exports;
  if (name !== './idol-plots') return {};
  const module = { exports: {} }; cache[name] = module;
  const code = ts.transpileModule(fs.readFileSync(path.join(ROOT, name.slice(2) + '.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(code, { module, exports: module.exports, require: load, Date: Clock, console, window: {} }, { filename: name });
  return module.exports;
}
const plots = load('./idol-plots');
const rec = () => JSON.parse(kv.get('idol_plots_v1') || '{}');

kv.set('idol_trainee_card_v1', JSON.stringify({ name: '她', birthday: '2007-12-08' }));

// 1. 去年的生日停在 done（lastYear 是去年）：今年生日那天要重新就绪
kv.set('idol_plots_v1', JSON.stringify({ my_birthday: { key: 'my_birthday', state: 'done', firedCount: 1, extra: { lastYear: 2025 } } }));
let became = plots.plotTick();
assert(became.includes('my_birthday'), '去年 done 的生日今年重新 ready');
assert.equal(rec().my_birthday.state, 'ready');
const fired = plots.plotDateTick();
assert(fired.includes('my_birthday'), '重新就绪后当天排日程');
assert.equal(rec().my_birthday.state, 'done');
assert.equal(rec().my_birthday.extra.lastYear, 2026, '排完记今年');
assert.equal(rec().my_birthday.firedCount, 2);
const node = career.nodes.find(n => n.title === '我的生日');
assert(node, '生日日程进了提醒事项');
assert.equal(node.occasion, 'birthday_plot', '生日场景标成不拦跳时间的类型');
assert.equal(new Date(node.dueAt).getHours(), 18, '排在今天晚上');

// 2. 同一天不会再就绪（今年守卫生效），也不会重复排
career.nodes = career.nodes.filter(n => n.title !== '我的生日');
became = plots.plotTick();
assert(!became.includes('my_birthday'), '同一天不重复就绪');
assert.equal(rec().my_birthday.state, 'watching');
plots.plotDateTick();
assert(!career.nodes.some(n => n.title === '我的生日'), '同一天不重复排生日');

// 3. 去年 done、今年不是生日那天：回 watching 但不排日程（原行为保留）
kv.set('idol_plots_v1', JSON.stringify({ my_birthday: { key: 'my_birthday', state: 'done', firedCount: 1, extra: { lastYear: 2025 } } }));
now = new Date(2026, 11, 9, 10).getTime();
became = plots.plotTick();
assert(!became.includes('my_birthday'), '非生日不重新就绪');
assert.equal(rec().my_birthday.state, 'watching');

// 4. 记录缺失（从没演过）：生日当天照常 ready 并排日程
kv.set('idol_plots_v1', JSON.stringify({}));
now = new Date(2026, 11, 8, 10).getTime();
became = plots.plotTick();
assert(became.includes('my_birthday'), '新档生日当天就绪');
plots.plotDateTick();
assert.equal(rec().my_birthday.extra.lastYear, 2026);
assert(career.nodes.some(n => n.title === '我的生日'));

console.log(JSON.stringify({ ok: true, realApiCalls: 0, yearlyPlotRefires: true, sameDayNoRefire: true, offDayResets: true, freshSaveFires: true }, null, 2));
