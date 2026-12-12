import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {zh,en} from '../dist/locales/student.js';
import {setLanguage,t,hasCopy} from '../dist/i18n.js';
import {createAccountUI} from '../dist/auth.js';
import {createRegistrationUI} from '../dist/registration.js';
import {createProfileUI} from '../dist/profile.js';
import {avatarImage,avatarChoices} from '../dist/avatar.js';
import {createAdministrationUI} from '../dist/administration.js';
import {createRepairPilot} from '../dist/repair-pilot.js';
import {createTransactionsUI} from '../dist/transactions.js';
import {campusServicesHTML} from '../dist/campus-services.js';

const root=()=>({addEventListener(){},getElementById(){return null;},querySelector(){return null;},querySelectorAll(){return [];}});
const student={account_id:'copy-student',id:'copy-student',role:'student',username:'copy-student',name:'本人原始姓名',display_name:'本人原始姓名'};
const systemText=html=>html.replace(/<span data-i18n-preserve>[^]*?<\/span>/g,'').replace(/<textarea\b[^>]*>[^]*?<\/textarea>/g,'').replace(/<[^>]*>/g,'');
const noSystemChinese=html=>assert.doesNotMatch(systemText(html),/[\u3400-\u9fff]/);
const english=async fn=>{setLanguage('en');try{await fn();}finally{setLanguage('zh');}};

test('student catalog keys and named placeholders are paired, and all static semantic calls exist',()=>{
  assert.deepEqual(Object.keys(zh).sort(),Object.keys(en).sort());
  const params=text=>typeof text==='string'?[...text.matchAll(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g)].map(m=>m[1]).sort():Object.entries(text).flatMap(([variant,value])=>params(value).map(key=>variant+':'+key)).sort();
  for(const id of Object.keys(zh))assert.deepEqual(params(zh[id]),params(en[id]),id);
  for(const file of ['auth','profile','registration','avatar','repair-pilot','administration','transactions','campus-services']){
    const source=readFileSync(new URL(`../dist/${file}.js`,import.meta.url),'utf8');
    for(const match of source.matchAll(/(?:t|copy|copyAttrs|copyBinding)\(\s*['"](student\.[^'"]+)['"]/g)){
      if(match[1]==='student.transactions.search_')continue;
      assert.ok(hasCopy(match[1]),`${file}: ${match[1]}`);
    }
  }
});

test('transaction reservation count uses English singular and plural without changing the count',()=>english(()=>{
  assert.equal(t('student.transactions.bookings_upcoming',{count:1}),'1 upcoming booking');
  assert.equal(t('student.transactions.bookings_upcoming',{count:2}),'2 upcoming bookings');
}));

test('login, registration and campus service system text render in English without business writes',()=>english(async()=>{
  let calls=0;const account=createAccountUI({root:root(),request:async()=>{calls++;throw Object.assign(Error('private detail'),{status:401});},onIdentity(){},navigate(){},notify(){}});
  await account.refresh();noSystemChinese(account.loginHTML());assert.match(account.loginHTML(),/Sign in/);assert.equal(calls,1);
  const registration=createRegistrationUI({root:root(),request:async()=>[{id:'DEMO-2026-CS-1',name:'2026 CS 1班'}]});
  await registration.load();const html=registration.html();noSystemChinese(html);assert.match(html,/2026 CS Class 1/);assert.match(html,/value="male"/);assert.match(html,/value="female"/);
  noSystemChinese(campusServicesHTML({heading:'',services:[],directory:true}));
}));

test('profile displays English labels and original private fields; original avatar asset URL and safe named alt remain',()=>english(async()=>{
  const profile={...student,student_number:'DEMO-PRIVATE',gender:'male',class_id:'DEMO-2026-CS-1',class_name:'2026 CS 1班',phone:null,email:null,dorm:'原始寝室',version:1,avatar:{type:'preset',url:'/assets/avatars/student-goblin-v2.png'}};
  const ui=createProfileUI({root:root(),request:async path=>path==='/api/avatars'?{personal:[],classes:[]}:profile});ui.setIdentity(student);await ui.load();
  const html=ui.html();noSystemChinese(html);assert.match(html,/data-i18n-preserve>本人原始姓名/);assert.match(html,/data-i18n-preserve>原始寝室/);assert.match(html,/2026 CS Class 1/);assert.match(html,/value="male" selected/);
  const avatar=avatarImage(profile.avatar,'<姓名>',32);assert.match(avatar,/student-goblin-v2\.png\?v=original-v1/);assert.match(avatar,/alt="&lt;姓名&gt;&#39;s avatar"/);assert.doesNotMatch(avatar,/alt="[^"\n]*&lt;span/);
  const choices=avatarChoices([{id:'student-goblin-v2',name:'哥布林',url:'/assets/avatars/student-goblin-v2.png'}],'student-goblin-v2');assert.match(choices,/>Goblin</);
  const renamed=avatarChoices([{id:'student-goblin-v2',name:'用户改名',url:'/assets/avatars/student-goblin-v2.png'}],'student-goblin-v2');assert.match(renamed,/data-i18n-preserve>用户改名/);
}));

test('document UI language never changes document-language enum or original purpose',()=>english(async()=>{
  let writes=0;const ui=createAdministrationUI({root:root(),request:async()=>{writes++;return [];}});ui.setIdentity(student);ui.choose('enrollment',{language:'英文',purpose:'本人原始用途'});
  const html=ui.formHTML();noSystemChinese(html);assert.match(html,/<option value="英文" selected[^>]*>English<\/option>/);assert.match(html,/<option value="在读证明" selected[^>]*>Enrolment certificate<\/option>/);assert.match(html,/<textarea[^>]*>本人原始用途<\/textarea>/);
  setLanguage('zh');assert.match(ui.formHTML(),/<option value="英文" selected[^>]*>英文<\/option>/);assert.match(ui.formHTML(),/<textarea[^>]*>本人原始用途<\/textarea>/);assert.equal(writes,0);
}));

test('repair form translates enum labels while retaining server values and original fault text',()=>english(async()=>{
  const calls=[];const ui=createRepairPilot({root:root(),render(){},notify(){},openDialog(){},closeDialog(){},student,request:async(path,options)=>{calls.push({path,options});return path==='/api/auth/session'?student:[];}});
  await ui.start();ui.setDraft({device:'空调',location:'本人寝室',description:'本人原始故障'});const html=ui.formHTML();noSystemChinese(html);assert.match(html,/<option value="空调" selected[^>]*>Air conditioner<\/option>/);assert.match(html,/<textarea[^>]*>本人原始故障<\/textarea>/);assert.match(html,/value="本人寝室"/);assert.ok(calls.every(call=>!call.options?.body));
}));

test('transaction empty/loading states and categories are English; user-record text remains original',()=>english(async()=>{
  const ui=createTransactionsUI({root:root(),request:async path=>path==='/api/assessments'?{assessments:[]} : path==='/api/repairs'?[{id:'RP-private',device:'空调',location:'本人地点',description:'本人故障',status:'working',updated_at:'2026-10-11T16:30:00Z',history:[]}]:[]});ui.setIdentity(student);
  noSystemChinese(ui.pageHTML());await ui.start();const html=ui.pageHTML();noSystemChinese(html);assert.match(html,/data-i18n-preserve>本人地点/);assert.match(html,/data-i18n-preserve>本人故障/);assert.match(html,/data-copy-date="2026-10-11T16:30:00Z"[^>]*>12\/10, 00:30/);assert.match(html,/data-action="transactions-record"/);assert.doesNotMatch(html,/&lt;button/);
}));

test('transaction repair history translates only the server-created initial event, never an identical staff note',()=>english(async()=>{
  const event={from_status:null,to_status:'pending',note:'学生确认后提交演示报修',occurred_at:'2026-10-11T16:30:00Z'};
  const records=[{id:'RP-created',device:'空调',location:'本人地点',description:'本人故障',status:'pending',history:[event]},
    {id:'RP-note',device:'空调',location:'本人地点',description:'本人故障',status:'working',history:[{...event,from_status:'pending',to_status:'working'}]}];
  const ui=createTransactionsUI({root:root(),request:async path=>path==='/api/assessments'?{assessments:[]}:path==='/api/repairs'?records:[]});
  ui.setIdentity(student);await ui.start();
  const html=ui.pageHTML();assert.match(html,/data-copy-id="student.repair_pilot.history.confirmed"/);
  assert.match(html,/data-i18n-preserve>学生确认后提交演示报修/);
}));

test('required browser feedback is controlled by current UI language and cleared on input',()=>english(async()=>{
  const handlers={};const owner={id:'account-login'};const control={validity:{valueMissing:true},closest:()=>owner,setCustomValidity(message){this.message=message;}};
  createAccountUI({root:{addEventListener:(event,fn)=>handlers[event]=fn},onIdentity(){},navigate(){},notify(){}});
  handlers.invalid({target:control});assert.equal(control.message,t('student.validation.required'));handlers.input({target:control});assert.equal(control.message,'');
}));

test('switching interface language during an unknown document write retains the exact original request and key',()=>english(async()=>{
  const writes=[];let retry=false;
  const ui=createAdministrationUI({root:root(),makeRequestId:()=> 'unchanged-copy-key',request:async(path,options)=>{
    if(path.endsWith('/precheck'))return {valid:true};
    if(options?.body){writes.push(structuredClone(options.body));if(!retry)throw Object.assign(Error('private provider detail'),{status:503});return {id:'AP-unchanged',...options.body,status:'review',version:1,updated_at:'2026-10-11T16:30:00Z'};}
    return [];
  }});
  ui.setIdentity(student);ui.choose('enrollment',{language:'英文',purpose:'不能被翻译的用途'});await ui.submit();assert.equal(ui.hasPending(),true);
  setLanguage('zh');assert.equal(ui.choose('transcript'),false);setLanguage('en');retry=true;await ui.submit();
  assert.equal(writes.length,2);assert.deepEqual(writes[0],writes[1]);assert.equal(writes[1].request_id,'unchanged-copy-key');assert.equal(writes[1].language,'英文');assert.equal(writes[1].material,'在读证明');assert.equal(writes[1].purpose,'不能被翻译的用途');assert.equal(ui.hasPending(),false);assert.doesNotMatch(ui.formHTML(),/private provider detail/);
}));

test('default identity avatar alt switches in place through its stable entity descriptor; unknown names remain original',()=>{
  const descriptor={entity:{id:'demo_account.demo_student_1',field:'name',original:'演示学生一'}};
  const avatar={url:'/assets/avatars/student-villager.png',type:'preset'};
  setLanguage('en');const html=avatarImage(avatar,descriptor,32);assert.match(html,/alt="Demo student 1&#39;s avatar"/);assert.match(html,/&quot;entity&quot;/);
  const attributes=new Map([['src','/assets/avatars/student-villager.png?v=original-v1'],['alt',"Demo student 1's avatar"],['data-copy-alt-id','student.avatar.named_alt'],['data-copy-alt-params',JSON.stringify({name:descriptor})]]);
  const image={getAttribute:key=>attributes.get(key)??null,setAttribute:(key,value)=>attributes.set(key,value)};
  const priorDocument=globalThis.document;globalThis.document={body:{querySelectorAll:selector=>selector==='[data-copy-alt-id]'?[image]:[]},documentElement:{lang:'en'}};
  try{setLanguage('zh');assert.equal(attributes.get('alt'),'演示学生一的头像');setLanguage('en');assert.equal(attributes.get('alt'),"Demo student 1's avatar");assert.equal(attributes.get('src'),'/assets/avatars/student-villager.png?v=original-v1');}
  finally{if(priorDocument===undefined)delete globalThis.document;else globalThis.document=priorDocument;setLanguage('zh');}
  setLanguage('en');try{assert.match(avatarImage(avatar,{entity:{id:'unknown-account',field:'name',original:'本人原名'}},32),/alt="本人原名&#39;s avatar"/);assert.doesNotMatch(avatarImage({},descriptor,32),/\[object Object\]/);}finally{setLanguage('zh');}
});
