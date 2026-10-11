import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {academicAdminBody,createAcademicAdminUI} from '../dist/academic-admin.js';
const nativeFormData=globalThis.FormData;
globalThis.FormData=class{constructor(form){this.entries=Object.entries(form.values);}*[Symbol.iterator](){yield* this.entries;}getAll(key){return this.entries.filter(([name])=>name===key).map(([,value])=>value);}};
after(()=>{globalThis.FormData=nativeFormData;});
test('admin edit bodies preserve version, archive references and never grant roles',()=>{
  const body=academicAdminBody('classes',{name:' 演示班 ',tutorial_group:'2',avatar_id:'class-book',active:''},{id:'existing',version:4});assert.deepEqual(body,{id:'existing',name:'演示班',tutorial_group:2,avatar_id:'class-book',active:false,expected_version:4});assert.deepEqual(academicAdminBody('students',{class_id:'class-one'},{account_id:'student-one',version:2}),{account_id:'student-one',class_id:'class-one',expected_version:2});assert.equal(academicAdminBody('courses',{title:'Ethics',official_code:'ETH',credits:'',active:'on'},null,()=> 'synthetic').credits,null);
});
test('calendar sends twelve explicit paired periods and patterns preserve class/group selections',()=>{
  const values={first_monday:'2026-09-07',teaching_weeks:'18'};for(let i=1;i<=12;i++){values[`start_${i}`]='08:00';values[`end_${i}`]='08:45';}const calendar=academicAdminBody('calendar',values,{version:2});assert.equal(calendar.periods.length,12);assert.equal(calendar.expected_version,2);const pattern=academicAdminBody('patterns',{course_id:'course-one',weekday:'2',period_start:'3',period_end:'4',weeks_start:'7',weeks_end:'17',odd_weeks_only:'on',tutorial_group:'1',location:'N201',teacher:'Teacher',active:'on',class_ids:['ai-class']},null,()=> 'same');assert.deepEqual(pattern.class_ids,['ai-class']);assert.equal(pattern.tutorial_group,1);assert.equal(pattern.odd_weeks_only,true);
});
test('server denial is rendered as no permission, not a frontend role override',async()=>{
  const root={addEventListener(){},querySelector:()=>null};const ui=createAcademicAdminUI({root,request:async(path)=>{if(path==='/api/avatars')return {classes:[]};throw Object.assign(new Error('private'),{status:403});}});ui.setIdentity({account_id:'staff',role:'staff'});await ui.load();assert.match(ui.html(),/没有教学管理权限/);assert.doesNotMatch(ui.html(),/private|academic-edit/);
});
test('late admin reads are dropped after switching account',async()=>{
  let release;const pending=new Promise(resolve=>release=resolve);const root={addEventListener(){},querySelector:()=>null};const ui=createAcademicAdminUI({root,request:path=>path==='/api/avatars'?Promise.resolve({classes:[]}):pending});ui.setIdentity({account_id:'admin'});const read=ui.load();ui.setIdentity(null);release({classes:[{id:'private',name:'Private'}]});await read;assert.doesNotMatch(ui.html(),/Private/);assert.match(ui.html(),/请先登录/);
});
test('unknown admin save retains immutable creation ID, rejects tab changes and blocks double writes',async()=>{
  const handlers={},calls=[],notices=[];let release;const pending=new Promise(resolve=>release=resolve);let fail=true;
  const data={classes:[],courses:[],links:[],patterns:[],students:[],calendar:{version:1,first_monday:'2026-09-07',teaching_weeks:18,periods:[]}};
  const reload={disabled:false},form={id:'academic-edit',values:{name:'原班级',tutorial_group:'1',avatar_id:'class-book',active:'on'},setAttribute(){},querySelector:s=>s==='[data-action="academic-reload"]'?reload:s==='fieldset'?{}:s==='[role="alert"]'?{}:{}};
  const root={addEventListener:(event,fn)=>handlers[event]=fn,querySelector:s=>s==='#academic-edit'?form:null};
  const ui=createAcademicAdminUI({root,request:async(path,options)=>{if(path==='/api/avatars')return {classes:[]};if(!options)return data;calls.push({...options.body});if(fail){fail=false;await pending;throw new Error('offline');}return {...data,classes:[{...options.body,version:1}]};},notify:message=>notices.push(message),makeId:()=> 'fixed'});
  ui.setIdentity({account_id:'administrator'});await ui.load();const submit=()=>handlers.submit({target:form,preventDefault(){}});const first=submit();await submit();assert.equal(calls.length,1);release();await first;assert.equal(ui.hasPending(),true);
  handlers.click({target:{closest:()=>({dataset:{action:'academic-tab',id:'courses'}})}});assert.match(notices.at(-1),/上次保存/);assert.equal(reload.disabled,false);form.values.name='不能覆盖原请求';await submit();assert.deepEqual(calls[1],calls[0]);assert.equal(calls[1].id,'class-fixed');assert.equal(ui.hasPending(),false);assert.equal(reload.disabled,false);assert.match(ui.html(),/原班级/);assert.match(ui.html(),/class-book\.png/);
});
test('a successful create returning 502 followed by conflict keeps original ID until explicit read confirms it',async()=>{
  const handlers={},writes=[];let saved=null,sequence=0;const data={classes:[],courses:[],links:[],patterns:[],students:[],calendar:{version:1,periods:[]}};
  const form={id:'academic-edit',values:{name:'不会重复开户班级',tutorial_group:'1',active:'on'},setAttribute(){},querySelector:()=>({})};
  const root={addEventListener:(event,fn)=>handlers[event]=fn,querySelector:s=>s==='#academic-edit'?form:null};
  const ui=createAcademicAdminUI({root,makeId:()=> `request-${++sequence}`,request:async(path,options)=>{if(path==='/api/avatars')return {classes:[]};if(!options)return {...data,classes:saved?[saved]:[]};writes.push(options.body);if(!saved){saved={...options.body,version:1,avatar_id:'class-campus'};throw Object.assign(new Error('response lost'),{status:502});}throw Object.assign(new Error('already created'),{status:409});}});
  ui.setIdentity({account_id:'admin'});await ui.load();const submit=()=>handlers.submit({target:form,preventDefault(){}});await submit();assert.equal(ui.hasPending(),true);form.values.name='不能改变未知请求';await submit();assert.equal(ui.hasPending(),true);assert.deepEqual(writes[0],writes[1]);assert.equal(sequence,1);await ui.load();assert.equal(ui.hasPending(),false);assert.match(ui.html(),/编辑班级/);assert.equal(writes.length,2);
});
