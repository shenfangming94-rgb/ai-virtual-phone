/**
 * 爱豆小手机：每年一定会来的事（不靠后台排事情碰运气）。
 * - 她的生日：当天要好的人来祝福，张罗的那个人约她晚上一起过（待回复）
 * - 春节、中秋：提前一周老师在群里通知放假，「回家」进待回复（不回家就留在宿舍）
 * - 公司年末家族演唱会：提前四周定伴舞（看排名和关注度）。选上了有两次彩排 + 上台；没选上在台下看
 */

import { birthdayTick } from "./idol-birthday";
import { familyContext } from "./idol-family-data";
import { kvGet, kvSet } from "./kv-db";
import { simpleLLMCall } from "./api-helpers";
import { loadApiConfigs, loadBindingConfig, resolveBinding } from "./settings-storage";
import { addToCalendar, companyOf, loadCareer, saveCareer, type CareerNode } from "./idol-career";
import { loadTraineeCard } from "./trainee-card";
import { queueMessage, teacherOf } from "./idol-reminders";
import { fameNow, sayInGroup } from "./idol-events";
import { findLunar, nthWeekday } from "./idol-calendar";
import { idolLanguageHint } from "./idol-language";

const KEY = "idol_yearly_v1";
const MIN = 60e3;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const uid = (p: string) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const at = (iso: string, h: number, m = 0) => { const d = new Date(`${iso}T00:00:00`); d.setHours(h, m, 0, 0); return d.getTime(); };
const md = (ms: number) => `${new Date(ms).getMonth() + 1}月${new Date(ms).getDate()}日`;

function loadDone(): string[] {
  try { return (JSON.parse(kvGet(KEY) || "null") as { done?: string[] } | null)?.done ?? []; } catch { return []; }
}
function markDone(k: string) { kvSet(KEY, JSON.stringify({ done: [...loadDone(), k].slice(-60) })); }

function chatConfig() {
  const slot = resolveBinding(loadBindingConfig(), undefined, "chat");
  const config = loadApiConfigs().find(c => c.id === slot.apiConfigId) ?? loadApiConfigs()[0];
  if (!config) throw new Error("还没配置 API");
  return config;
}

function addNodes(nodes: CareerNode[]) {
  const career = loadCareer();
  saveCareer({ ...career, nodes: [...career.nodes, ...nodes].sort((a, b) => a.dueAt - b.dueAt) });
  nodes.filter(n => n.status === "pending").forEach(addToCalendar);
}

/** 老师在练习生群里说一句（AI 用老师口吻写；没 API 就用平平的说法） */
async function teacherSays(instruction: string, fallback: string): Promise<void> {
  const t = teacherOf();
  if (!t) return;
  let text = fallback;
  try {
    const res = await simpleLLMCall(chatConfig(), [
      { role: "system", content: `你是${t.name}。${t.persona}${idolLanguageHint([{ id: t.id, name: t.name }])}\n\n你在练习生 KakaoTalk 群里发通知。只输出要发的那一条消息，一到三句，用你自己的说话方式。每句先用角色应说的语言写原文（韩国日常对话默认韩语），再写「 | 」和对应的简体中文翻译；不能只写中文，也不要把两种语言混在原文里。` },
      { role: "user", content: instruction },
    ], { temperature: 0.8, label: "老师群通知" });
    const generated = res.content?.trim().replace(/^["「]|["」]$/g, "");
    text = generated?.includes("|") ? generated : fallback;
  } catch { /* 用平平的说法 */ }
  sayInGroup(t.name, text, Date.now());
}

// ── 她的生日：未签约也可触发，具体安排交给生日模块 ──
function birthday(year: number, now: number) {
  // 新档：生日走剧情池（my_birthday/mate_birthday），旧生日祝福系统停掉，不然两套并行
  try { if (kvGet("idol_roster_v1")) return; } catch { /* 旧档照旧 */ }
  const card=loadTraineeCard(), key=`bday-${year}`;
  if(!card?.birthday||!/^\d{4}-\d{2}-\d{2}$/.test(card.birthday)||loadDone().includes(key))return;
  const date=`${year}-${card.birthday.slice(5)}`;
  if(now<at(date,8))return;
  if(now>at(date,23,59)){markDone(key);return;}
  birthdayTick(year,now,()=>markDone(key));
}

// ── 春节、中秋 ──

function holiday(year: number, now: number, which: "spring" | "chuseok") {
  const career = loadCareer();
  if (career.stage === "pre" || !career.companyId) return;
  const k = `${which}-${year}`;
  if (loadDone().includes(k)) return;
  const iso = which === "spring" ? findLunar(year, "正月", "初一", [0, 15], [1, 25]) : findLunar(year, "八月", "十五", [8, 1], [9, 15]);
  if (!iso) return;
  const day1 = at(iso, 0) - DAY, day3 = at(iso, 0) + DAY;
  const notice = day1 - 7 * DAY + 10 * HOUR;
  if (now < notice) return;
  markDone(k);
  if (now > day1) return;
  const name = which === "spring" ? "春节" : "中秋";
  const range = `${md(day1)}～${md(day3)}`;
  const teacher = teacherOf();
  addNodes([{
    id: uid("node"), kind: "event", title: `${name}回家（${range}）`, place: "老家", dueAt: day1 + 10 * HOUR, status: "invite",
    premise: `${name}假期，可选择回家、见老朋友或留在当地，不要求回家；见面与返程遵循居住地、交通和玩家选择。${familyContext()}`, from: teacher?.name, fromId: teacher?.id,
    replyBy: Math.max(now + 6 * HOUR, day1 - 3 * DAY + 20 * HOUR),
  }]);
  void teacherSays(`${name}放假：${range}，三天。要回家的在 ${md(day1 - 3 * DAY)} 晚上之前跟你说，不回家的留宿舍，食堂照常开但只开午饭。`, `${name}放假 ${range}，要回家的 ${md(day1 - 3 * DAY)} 之前跟我说。`);
}

// ── 年末家族演唱会 ──

function concert(year: number, now: number) {
  const career = loadCareer();
  const c = companyOf(career.companyId);
  if (career.stage !== "trainee" || !c || !career.signedAt) return;
  // 新档：年末演唱会走主线（idol-mainline family_concert），旧年度版停掉，不然会出现两场
  try { if (kvGet("idol_roster_v1")) return; } catch { /* 旧档没有名册，照旧 */ }
  const k = `concert-${year}`;
  if (loadDone().includes(k)) return;
  const iso = nthWeekday(year, 11, 6, 3);
  const show = at(iso, 18);
  const decide = at(iso, 10) - 28 * DAY;
  if (now < decide) return;
  markDone(k);
  if (now > show || career.signedAt > decide - 14 * DAY) return; // 跳过去了，或者刚进公司轮不到
  let pct = 0.5;
  try {
    const months = (JSON.parse(kvGet("idol_ledger_v1") || "null") as { months?: { rank: number; total: number }[] } | null)?.months ?? [];
    const m = months[months.length - 1];
    if (m) pct = m.rank / Math.max(1, m.total);
  } catch { /* 没排名按中间 */ }
  const chosen = pct <= 0.45 || fameNow() >= 30 || (pct <= 0.6 && Math.random() < 0.35);
  const teacher = teacherOf();
  const place = `${c.name} 公司 大练习室`;
  const hall = "首尔 奥林匹克公园 体操竞技场";
  if (chosen) {
    addNodes([
      { id: uid("node"), kind: "event", title: "年末演唱会伴舞彩排", place, dueAt: at(nthWeekday(year, 11, 6, 1), 19), status: "pending", premise: `${c.name} 年末家族演唱会，她被选去给前辈伴舞。今天第一次跟前辈一起彩排。`, companyId: c.id, from: teacher?.name },
      { id: uid("node"), kind: "event", title: "年末演唱会走台", place: hall, dueAt: at(iso, 13) - 2 * DAY, status: "pending", premise: `${c.name} 年末家族演唱会前两天，在场馆里走台、对灯光和站位，她是前辈的伴舞。`, companyId: c.id, from: teacher?.name },
      { id: uid("node"), kind: "chance", title: `${c.name} 年末家族演唱会（伴舞）`, place: hall, dueAt: show - 3 * HOUR, status: "pending", premise: `${c.name} 年末家族演唱会当天，她作为前辈的伴舞上台。后台很乱，前辈们、经纪人、造型师都在。`, companyId: c.id, from: teacher?.name },
    ]);
    if (teacher) queueMessage(teacher.id, `公司年末家族演唱会（${md(show)}）选了她给前辈当伴舞。私聊通知她，告诉她 ${md(at(nthWeekday(year, 11, 6, 1), 19))} 晚上第一次彩排，演唱会前两天去场馆走台。`, 5 * MIN);
    void teacherSays(`年末家族演唱会（${md(show)}）的伴舞名单定了，练习生里选了几个人，名单私下通知；没被选上的当天一起去台下看。`, `年末演唱会伴舞名单定了，选上的我私下通知。没选上的 ${md(show)} 一起去台下看。`);
  } else {
    addNodes([
      { id: uid("node"), kind: "event", title: `${c.name} 年末家族演唱会（台下看）`, place: `${hall} 观众席`, dueAt: show - HOUR, status: "pending", premise: `${c.name} 年末家族演唱会。她这次没被选上伴舞，跟同期一起坐在练习生席，看前辈和被选上的同期在台上。`, companyId: c.id, from: teacher?.name },
    ]);
    void teacherSays(`年末家族演唱会（${md(show)}）的伴舞名单定了，选上的已经私下通知。没被选上的当天跟老师一起去台下看，下午五点在公司门口集合。`, `年末演唱会伴舞名单定了。没选上的 ${md(show)} 下午五点公司门口集合，一起去看。`);
  }
}

let busy = false;
export function yearlyTick(notify: (m: string) => void): void {
  if (busy || !loadTraineeCard()) return;
  const career = loadCareer();
  busy = true;
  try {
    const now = Date.now();
    const y = new Date(now).getFullYear();
    const before = loadDone().length;
    for (const year of [y - 1, y, y + 1]) {
      birthday(year, now);
      holiday(year, now, "spring");
      holiday(year, now, "chuseok");
      concert(year, now);
    }
    if (loadDone().length > before) {
      const fresh = loadCareer().nodes.filter(n => n.status === "invite" && n.replyBy && n.replyBy > now && !career.nodes.some(o => o.id === n.id));
      for (const n of fresh) notify(`📅 待回复：${n.title}`);
    }
  } finally {
    busy = false;
  }
}

/** 新档检测：跟 birthday() 用同一个标志（有名册 = 剧情池接管生日） */
function hasRoster(): boolean {
  try { return Boolean(kvGet("idol_roster_v1")); } catch { return false; }
}

/** 剧情池的「我的生日」今年已经排过了吗；排过就不再挡时钟，它排出的日程节点自己会停 */
function myBirthdayPlotFired(year: number): boolean {
  try {
    const plots = JSON.parse(kvGet("idol_plots_v1") || "{}") as Record<string, { extra?: Record<string, unknown> }>;
    return plots["my_birthday"]?.extra?.lastYear === year;
  } catch { return false; }
}

/** 跳时间遇到这些也停（提前一点） */
export function yearlyStops(): { at: number; title: string }[] {
  const card = loadTraineeCard();
  const career = loadCareer();
  if (!card) return [];
  const now = Date.now();
  const y = new Date(now).getFullYear();
  const done = loadDone();
  const out: { at: number; title: string }[] = [];
  for (const year of [y, y + 1]) {
    if (card.birthday && /^\d{4}-\d{2}-\d{2}$/.test(card.birthday)) {
      // 新档的生日由剧情池「我的生日」排日程（节点自己会挡跳时间），旧 done 名单新档永远不写，
      // 一直留着这个停点会把她永远卡在生日当天——剧情池排过了就放行。
      const handled = hasRoster() ? myBirthdayPlotFired(year) : done.includes(`bday-${year}`);
      const date = `${year}-${card.birthday.slice(5)}`;
      if (!handled && now <= at(date, 23, 59)) out.push({ at: Math.max(now, at(date, 8)), title: "你的生日" });
    }
    if (career.stage === "pre") continue;
    for (const which of ["spring", "chuseok"] as const) {
      const iso = which === "spring" ? findLunar(year, "正月", "初一", [0, 15], [1, 25]) : findLunar(year, "八月", "十五", [8, 1], [9, 15]);
      if (iso && now <= at(iso, 0) - DAY && !done.includes(`${which}-${year}`)) out.push({ at: Math.max(now, at(iso, 0) - 8 * DAY + 10 * HOUR), title: which === "spring" ? "春节放假通知" : "中秋放假通知" });
    }
    if (career.stage === "trainee" && now <= at(nthWeekday(year, 11, 6, 3), 18) && !done.includes(`concert-${year}`)) out.push({ at: Math.max(now, at(nthWeekday(year, 11, 6, 3), 10) - 28 * DAY), title: "年末演唱会伴舞名单" });
  }
  return out.filter(s => s.at >= now);
}
