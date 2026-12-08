// node docs/idol/tests/birthday-invites.cjs — 真实生日/通知/邀请模块，内存存档和假模型，不联网。
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript'),assert=require('node:assert/strict');
const ROOT=path.resolve(__dirname,'../../../lib');let now=new Date(2026,9,29,9).getTime();const HOUR=3600e3,MIN=60000;
class Clock extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
class E{constructor(type,options){this.type=type;this.detail=options?.detail;}}
const kv=new Map(),chars=[],profiles={},contacts=[],sessions=[],messages=[],calendar=new Map(),logs=[],calls=[],transforms=[],events={},listeners={};let seq=0,failSend=false;
const windowMock={dispatchEvent:e=>{for(const fn of listeners[e.type]||[])fn(e);},addEventListener:(k,f)=>(listeners[k]||=[]).push(f),localStorage:{getItem:k=>k==='idol_current_save_id'?'test-world':null}};
function push(m){let message={id:'m'+(++seq),createdAt:new Clock().toISOString(),status:'sent',...m};for(const f of transforms){const r=f({message});if(r?.message)message=r.message;}messages.push(message);logs.push('message:'+message.id);for(const f of events['message.persisted']||[])f({message});return message;}
const chat={loadChatContacts:()=>contacts,loadChatSessions:()=>sessions,loadChatMessages:id=>messages.filter(m=>m.sessionId===id),addChatContact:id=>{if(!contacts.some(c=>c.characterId===id))contacts.push({characterId:id});},createOrGetSession:id=>{let s=sessions.find(s=>!s.isGroup&&s.contactId===id);if(!s){s={id:'s_'+id,contactId:id};sessions.push(s);}return s;},pushChatMessage:push,updateChatMessage:(id,patch)=>{const m=messages.find(x=>x.id===id);if(m)Object.assign(m,patch);},isChatStorageHydrated:()=>true};
const baseProfile=id=>({charId:id,layer:'main',met:true,role:'朋友',privateLines:['自己的性格'],speech:'自然',events:[],relation:'朋友',age:'20',nationality:'中国',kinship:'none'});
const mocks={
 './kv-db':{kvGet:k=>kv.get(k)||null,kvSet:(k,v)=>{kv.set(k,v);logs.push('kv:'+k);}},
 './character-storage':{loadCharacters:()=>chars},'./chat-storage':chat,
 './idol-people':{getProfile:id=>profiles[id]||baseProfile(id),saveProfile:p=>profiles[p.charId]=p,composePersona:p=>`${p.charId}的人设与近期关系`,relationOf:p=>p.relation,kinshipOf:p=>p.kinship||'none'},
 './idol-family-data':{orderedFamilyMembers:()=>[{charId:'mom'},{charId:'dad'}],familyContext:()=>''},
 './settings-storage':{loadApiConfigs:()=>[{id:'mock'}],loadBindingConfig:()=>({}),resolveBinding:()=>({apiConfigId:'mock'}),resolveUserIdentity:()=>({name:'测试玩家'})},
 './idol-calendar':{findLunar:()=>null,nthWeekday:()=>'',},'./calendar-utils':{getWeekStartIso:()=> 'week'},
 './calendar-storage':{upsertCalendarScheduleItem:(_a,_b,_c,n)=>calendar.set(n.id,n),deleteCalendarScheduleItem:(_a,_b,_c,id)=>calendar.delete(id)},
 './idol-notes':{pushLockNote:n=>{logs.push('notice');return {...n,id:'note'+(++seq)};}},
 './idol-stage':{allScenePlaces:()=>[{key:'江南·咖啡店'}],placeLocked:()=>null},
 './idol-kakao':{afterNodeScene:async()=>{}},'./idol-debut':{debutPromptBlock:()=>''},'./idol-starroad':{starPromptBlock:()=>'',classesForTeacher:()=>'',leaveFromMarker:()=>false},
 './idol-events':{plannedStops:()=>[],fameNow:()=>0},'./idol-destiny':{destinyStops:()=>[]},'./idol-ledger':{recordAbsent:()=>{}},
 './idol-yearly':{yearlyStops:()=>[]},
 './idol-meeting-invites':{ensureMeetingCard:()=>{},freeInviteTime:(at)=>at,INVITE_NOTICE:'invite-notice',inviteNotice:()=>{},repairMeetingCards:()=>{},restoreMeetingCard:()=>{},syncMeetingCards:()=>{}},
 './idol-romance-live':{recordKkt:()=>{},recordCall:()=>{}},
 './idol-actionpoints':{apDayKey:()=> 'day'},'./idol-ap-live':{apLeft:()=>2},
 './chat-plugin-hooks':{getChatPluginHookBus:()=>({registerTransform:(_id,_k,f)=>transforms.push(f),registerEvent:(_id,k,f)=>(events[k]||=[]).push(f)})},
 './trainee-card':{loadTraineeCard:()=>JSON.parse(kv.get('idol_trainee_card_v1')),describeTrainee:()=> '测试玩家'},
 './api-helpers':{simpleLLMCall:async(_c,m)=>{calls.push({type:'plan',messages:m});return {content:JSON.stringify({friends:['f0','f1','f2','f3','f4','f5'],celebrations:[{hostIds:['f0','f1'],participantIds:['f0','f1','f2'],title:'练习后的生日聚会',at:'2026-10-29 16:00',place:'江南·咖啡店',premise:'熟悉的人一起准备蛋糕，按近期相处庆祝。'}]})};}},
 './follow-up-service':{requestBackgroundChatReply:async id=>{calls.push({type:'individual',session:id});if(failSend)return {ok:false};const msg=push({sessionId:id,role:'assistant',content:`来自${sessions.find(s=>s.id===id).contactId}的独立祝福`});return {ok:!!msg};}},
};
const cache={};function load(name){if(mocks[name])return mocks[name];if(cache[name])return cache[name].exports;const allowed=['./idol-romance','./idol-career','./idol-reminders','./idol-invitation-chat','./idol-schedule-notices','./idol-birthday','./idol-time-jump','./idol-mail','./idol-meeting-invites'];if(!allowed.includes(name))return{};const module={exports:{}};cache[name]=module;const code=ts.transpileModule(fs.readFileSync(path.join(ROOT,name.slice(2)+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;vm.runInNewContext(code,{module,exports:module.exports,require:load,Date:Clock,Event:E,CustomEvent:E,window:windowMock,console,performance,document:{querySelector:()=>null}},{filename:name});return module.exports;}
function person(id,family=false){chars.push({id,name:id});profiles[id]={...baseProfile(id),kinship:family?'blood':'none',familyMemberId:family?id:undefined,role:family?(id==='mom'?'妈妈':'爸爸'):'朋友'};chat.addChatContact(id);chat.createOrGetSession(id);}
const turn=()=>new Promise(r=>setImmediate(r));
(async()=>{
 kv.set('idol_trainee_card_v1',JSON.stringify({name:'测试玩家',birthday:'2007-10-29',start:'2026-03-01',family:'normal',talents:[]}));kv.set('idol_career_v1',JSON.stringify({stage:'pre',facts:[],offers:[],nodes:[]}));
 person('mom',true);person('dad',true);profiles.mom.location='中国 · 上海';profiles.dad.location='中国 · 上海';for(let i=0;i<7;i++)person('f'+i);
 const career=load('./idol-career'),rem=load('./idol-reminders'),birthday=load('./idol-birthday');
 assert.equal(load('./idol-invitation-chat').explicitInvitationAnswer('我要去'),'accept');assert.equal(load('./idol-invitation-chat').explicitInvitationAnswer('我只是在举个例子说我去'),null);rem.installIdolChatHooks(()=>{});
 assert.equal(birthday.birthdayCandidates().family.length,2);assert.equal(birthday.birthdayCandidates().friends.length,7);
 let done=0;birthday.birthdayTick(2026,now,()=>done++);await turn();assert.equal(done,1);assert.equal(calls.filter(c=>c.type==='plan').length,1);assert.equal(career.loadCareer().nodes.length,0,'消息没发出不能先建生日事项');
 let queue=JSON.parse(kv.get('idol_reminders_v1')).outbox;assert.equal(queue.length,8,'六位朋友加两位家人，互不占名额');assert(queue.every(o=>o.strictPersona));birthday.birthdayTick(2026,now,()=>done++);assert.equal(JSON.parse(kv.get('idol_reminders_v1')).outbox.length,8,'重复tick不重复排消息');
 now+=3*HOUR;rem.reminderTick(()=>{});await turn();let party=career.loadCareer().nodes.find(n=>n.occasion==='birthday-2026');assert(party);assert.equal(party.status,'invite');assert.equal(calendar.size,0);assert(party.notice?.refId);assert.equal(career.loadCareer().nodes.length,1);
 const beforeReply=calls.length;rem.acceptInvite(party.id);assert.equal(career.loadCareer().nodes[0].status,'pending');assert(calendar.has('idol_'+party.id));assert.equal(calls.length,beforeReply,'点接受不调用模型');assert(messages.some(m=>m.role==='system'&&m.idolScheduleId===party.id&&m.content.includes('已接受')));const records=messages.length;rem.acceptInvite(party.id);assert.equal(messages.length,records,'接受幂等');
 for(let i=0;i<9;i++){rem.reminderTick(()=>{});await turn();}
 assert.equal(career.loadCareer().nodes.length,1,'共同张罗同一场只有一个事项');assert.equal(career.loadCareer().nodes[0].status,'pending','第二位发起人的消息不能重置已接受状态');assert.equal(calls.filter(c=>c.type==='individual').length,8,'每人走自己的KKT回复');
 birthday.birthdayTick(2026,now,()=>{});assert.equal(JSON.parse(kv.get('idol_reminders_v1')).outbox.length,0,'已发送祝福重载不重发');
 // 人物发出的新邀请：修复层在下一轮提醒时排队发自然邀约，送达后补上凭据。
 const n={id:'a',kind:'date',title:'周末聚餐',dueAt:now+DAY(),place:'咖啡店',status:'invite',fromId:'f2',replyBy:now+HOUR};
 career.saveCareer({...career.loadCareer(),nodes:[...career.loadCareer().nodes,n]});
 assert(!career.loadCareer().nodes.find(x=>x.id==='a').notice,'消息送达前没有凭据');
 rem.reminderTick(()=>{});await turn();
 assert(career.loadCareer().nodes.find(x=>x.id==='a').notice,'自然邀约送达后补上凭据');
 let session=chat.createOrGetSession('f2');push({sessionId:session.id,role:'user',content:'我再看看，可能去'});push({sessionId:session.id,role:'assistant',content:'好。[邀请回复:a|accept|我再看看，可能去]'});assert.equal(career.loadCareer().nodes.find(n=>n.id==='a').status,'invite');
 push({sessionId:session.id,role:'user',content:'好呀，我去'});push({sessionId:session.id,role:'assistant',content:'那就说好了。[邀请回复:a|accept|好呀，我去]'});assert.equal(career.loadCareer().nodes.find(n=>n.id==='a').status,'pending');assert(messages.every(m=>!m.content.includes('[邀请回复:')));
 const b={...n,id:'b',title:'周末聚餐',place:'KTV',status:'invite'};career.saveCareer({...career.loadCareer(),nodes:[...career.loadCareer().nodes,b]});const wrong=chat.createOrGetSession('f3');push({sessionId:wrong.id,role:'user',content:'我去'});push({sessionId:wrong.id,role:'assistant',content:'好。[邀请回复:b|accept|我去]'});assert.equal(career.loadCareer().nodes.find(n=>n.id==='b').status,'invite','不能跨人接受');
 push({sessionId:session.id,role:'user',content:'那天去不了'});push({sessionId:session.id,role:'assistant',content:'没关系。[邀请回复:b|decline|那天去不了]'});assert.equal(career.loadCareer().nodes.find(n=>n.id==='b').status,'declined');
 const at=new Clock(now+2*DAY()).toISOString().slice(0,16);push({sessionId:session.id,role:'assistant',content:`周末一起唱歌？[新增邀约:${JSON.stringify({title:'一起唱歌',at,place:'KTV'})}]`});const fresh=career.loadCareer().nodes.find(n=>n.title==='一起唱歌');assert(fresh?.notice);assert.equal(fresh.status,'invite');
 rem.acceptInvite(fresh.id);push({sessionId:session.id,role:'assistant',content:`改个地方吧。[改期邀约:${JSON.stringify({id:fresh.id,at,place:'江南·咖啡店'})}]`});assert.equal(career.loadCareer().nodes.find(n=>n.id===fresh.id).status,'invite');assert(!calendar.has('idol_'+fresh.id));push({sessionId:session.id,role:'assistant',content:`那这次先取消。[取消邀约:${fresh.id}]`});assert.equal(career.loadCareer().nodes.find(n=>n.id===fresh.id).status,'declined');
 const mail=load('./idol-mail').addMail({from:'公司',addr:'test@local',logo:'T',color:'#aaa',subject:'试镜邀请',body:[{zh:'邀请试镜'}],at:now,action:{kind:'invite',appId:'app',companyId:'jyp',at:now+3*DAY(),place:'试镜室',prep:'自选曲',status:'new'}});let mailed=load('./idol-mail').mailById(mail.id);assert(mailed.action.nodeId);rem.acceptInvite(mailed.action.nodeId);assert.equal(load('./idol-mail').mailById(mail.id).action.status,'accepted');
 const failedNode={...n,id:'fail',title:'未送达邀请'};rem.queueMessage('f4','邀请',0,{node:failedNode,strictPersona:true});failSend=true;for(let i=0;i<3;i++){now+=20*MIN;rem.reminderTick(()=>{});await turn();}assert(!career.loadCareer().nodes.some(n=>n.id==='fail'));assert(rem.pendingNoticeFailures().length);failSend=false;rem.retryNotice(rem.pendingNoticeFailures()[0].id);rem.reminderTick(()=>{});await turn();assert(career.loadCareer().nodes.some(n=>n.id==='fail'));
 const callsBeforeLate=calls.length;rem.queueMessage('mom','今天生日',0,{node:{...n,id:'late-party',dueAt:now-HOUR},strictPersona:true,important:true,birthdayDate:'2026-10-28',dedupeKey:'birthday:late:mom'});rem.reminderTick(()=>{});await turn();assert.equal(calls.length,callsBeforeLate+1);assert(!career.loadCareer().nodes.some(n=>n.id==='late-party'),'迟到祝福不补建过期邀请');
 const beforeCompanyCalls=calls.length;const companyState=career.loadCareer();career.saveCareer({...companyState,offersMadeAt:1,offers:[{id:'company-test',companyId:'jyp',kind:'scout',at:now,status:'new',message:'试镜邀请',place:'试镜室'}]});career.careerTick(()=>{});const offer=career.loadCareer().offers[0];assert(offer.notified&&offer.notice?.channel==='mail');const audition=career.acceptOffer(offer.id);assert(audition.notice?.refId===offer.notice.refId);assert.equal(load('./idol-mail').mailById(offer.notice.refId).reply.accepted,true);assert.equal(calls.length,beforeCompanyCalls,'公司邀请确认不额外调用模型');
 // 恋情约谈沿用同一个发件箱：失败不生成事项，成功后记录实际送达并只发布一次。
 const romance=load('./idol-romance'), rid='romance-delivery-test';
 kv.set('idol_romance_v1',JSON.stringify({knowledge:[{id:rid,observerId:'f5',observerName:'f5',level:'confirmed',source:'disclosure',sourceId:'test',quote:'明确告知',at:now,outcomes:[],reaction:{action:'talk',result:'准备邀请私下谈谈',status:'queued',at:now}}],exposures:[]}));
 const romanceNode={...n,id:'romance-node',title:'私下谈谈',fromId:'f5',dueAt:now+3*HOUR};
 rem.queueMessage('f5','私下了解情况',0,{node:romanceNode,strictPersona:true,romanceId:rid,dedupeKey:'romance:'+rid});
 failSend=true;rem.reminderTick(()=>{});await turn();assert(!career.loadCareer().nodes.some(n=>n.id==='romance-node'));assert.equal(romance.loadRomance().knowledge[0].reaction.status,'queued');
 failSend=false;now+=10*MIN;rem.reminderTick(()=>{});await turn();assert(career.loadCareer().nodes.find(n=>n.id==='romance-node').notice);assert.equal(romance.loadRomance().knowledge[0].reaction.status,'done');assert(romance.loadRomance().knowledge[0].reaction.delivered.messageId);rem.reminderTick(()=>{});await turn();assert.equal(career.loadCareer().nodes.filter(n=>n.id==='romance-node').length,1);
 // 生日规划任何一步失败都不能把时钟永远卡在生日当天：done 必须被调用（同步和异步兜底都算）。
 const people=mocks['./idol-people'],characterStore=mocks['./character-storage'];
 const originalCompose=people.composePersona,originalLoadChars=characterStore.loadCharacters;
 people.composePersona=()=>{throw Error('人物卡坏了')};
 let guarded=0;birthday.birthdayTick(2027,now,()=>guarded++);await turn();assert(guarded>=1,'人设拼不出也照常排完生日');
 characterStore.loadCharacters=()=>{throw Error('人物表读不出')};guarded=0;birthday.birthdayTick(2028,now,()=>guarded++);assert.equal(guarded,1,'同步失败也标记完成，不无限拦截');
 characterStore.loadCharacters=originalLoadChars;people.composePersona=originalCompose;
 guarded=0;birthday.birthdayTick(2028,now,()=>guarded++);await turn();assert.equal(guarded,1,'失败后 planning 不卡死，能再次规划');
 console.log(JSON.stringify({ok:true,realApiCalls:0,familyIndependent:true,sixFriends:true,onePlanAndEightSeparateReplies:true,notificationBeforeTask:true,sharedPartyNotDuplicated:true,replyFromEitherSide:true,noAmbiguousAcceptance:true,noCrossPersonAcceptance:true,rescheduleAndCancel:true,mailStateShared:true,retryWithoutPhantomTask:true,birthdayPlanFailureGuarded:true},null,2));
})().catch(e=>{console.error(e);process.exitCode=1;});
function DAY(){return 864e5;}
