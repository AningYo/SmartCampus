import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {catalogs,t,copy,copyAttrs,bindCopy,setLanguage,getLanguage,translateSurface,initializeI18n,languageControl,entityName,entityCopy,entityAttrs,formatDate,translateError} from '../dist/i18n.js';
import {seedEntities} from '../dist/locales/seed-data.js';
import {assignmentWriteBlock,createLearningUI,learningLocation} from '../dist/learning.js';
import {resourceCandidatesHTML} from '../dist/unify.js';
import {assessmentOriginal} from '../dist/assessment.js';
import {weekdayMeta,weekdaySignature} from '../dist/weekday.js';
import {workOption} from '../dist/workspace.js';

function surface(){
  const elements=[],listeners={};
  function add(text,{tag='SPAN',attrs={}}={}){
    const values=new Map(Object.entries(attrs));
    const element={tagName:tag,disabled:false,innerHTML:'',textContent:text,
      getAttribute:key=>values.get(key)??null,setAttribute:(key,value)=>values.set(key,String(value)),removeAttribute:key=>values.delete(key),hasAttribute:key=>values.has(key),
      get value(){return values.get('value')??this.textContent;},
      matches:selector=>selector.includes(tag.toLowerCase())&&['INPUT','TEXTAREA'].includes(tag),
      closest:()=>null};
    elements.push(element);return element;
  }
  const activeElement={value:'中文 draft',selectionStart:2,selectionEnd:4};
  const root={querySelectorAll(selector){
    if(selector==='button[data-ui-language]')return elements.filter(e=>e.tagName==='BUTTON'&&e.hasAttribute('data-ui-language'));
    if(selector==='option:not([value])')return elements.filter(e=>e.tagName==='OPTION'&&!e.hasAttribute('value'));
    const attribute=selector.slice(1,-1);return elements.filter(e=>e.hasAttribute(attribute));
  }};
  const doc={body:root,activeElement,documentElement:{},addEventListener:(name,callback)=>{listeners[name]=callback;}};
  return {add,doc,listeners,activeElement};
}
test('catalog IDs have symmetric locale keys, plural variants and named parameters',()=>{
  assert.deepEqual(Object.keys(catalogs.zh).sort(),Object.keys(catalogs.en).sort());
  const parameters=text=>[...text.matchAll(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g)].map(m=>m[1]).sort();
  for(const id of Object.keys(catalogs.zh)){
    const zh=catalogs.zh[id],en=catalogs.en[id];assert.equal(typeof zh,typeof en,id);
    if(typeof zh==='string')assert.deepEqual(parameters(zh),parameters(en),id);
    else{assert.deepEqual(Object.keys(zh).sort(),Object.keys(en).sort(),id);for(const variant of Object.keys(zh))assert.deepEqual(parameters(zh[variant]),parameters(en[variant]),id+'.'+variant);}
  }
});
test('strict unknown IDs expose module; runtime English errors do not disclose raw diagnostics',()=>{
  const old=getLanguage(),strict=globalThis.SMARTCAMPUS_I18N_STRICT;try{
    setLanguage('en');globalThis.SMARTCAMPUS_I18N_STRICT=true;
    assert.throws(()=>t('missing.module'),/missing.module \(module missing\)/);
    assert.throws(()=>t('home.greeting'),/missing parameter name/);
    globalThis.SMARTCAMPUS_I18N_STRICT=false;
    assert.equal(translateError({code:'unexpected',message:'中文私密诊断',detail:'SQL password'}),t('common.error.unavailable'));
    assert.doesNotMatch(translateError({code:'room_unverified'}),/[\u3400-\u9fff]/);
    assert.equal(t('common.count.classes',{count:1}),'1 class');assert.equal(t('common.count.classes',{count:2}),'2 classes');
    assert.match(copy('home.greeting',{name:'<img onerror=bad>'}),/&lt;img/);
  }finally{globalThis.SMARTCAMPUS_I18N_STRICT=strict;setLanguage(old);}
});
test('bound copy preserves inputs, answers, original values, focus and business option values',()=>{
  const doc=globalThis.document,old=getLanguage(),f=surface();
  const label=f.add('',{attrs:{'data-copy-id':'learning.my_assignments'}});
  const raw=f.add('中文'),answer=f.add('中文',{tag:'PRE'}),input=f.add('中文',{tag:'TEXTAREA'});
  const option=f.add('中文',{tag:'OPTION',attrs:{'data-copy-id':'student.registration.chinese'}});
  // Use the same stable semantic label as the actual material language controls.
  option.setAttribute('data-copy-id','common.language.zh');
  const date=f.add('',{attrs:{'data-copy-date':'2026-10-11T16:00:00Z','data-copy-date-kind':'longdate'}});
  const alt=f.add('',{attrs:{'data-copy-alt-id':'student.avatar.named_alt','data-copy-alt-params':JSON.stringify({name:{entity:{id:'demo_account.demo_student_1',field:'name',original:'演示学生一'}}})}});
  try{globalThis.document=f.doc;setLanguage('en');
    assert.equal(label.textContent,'My assignments');assert.equal(option.value,'中文');assert.equal(option.textContent,'Chinese');
    assert.equal(raw.textContent,'中文');assert.equal(answer.textContent,'中文');assert.equal(input.textContent,'中文');
    assert.equal(f.doc.activeElement,f.activeElement);assert.equal(f.activeElement.selectionStart,2);
    assert.match(date.textContent,/Monday/);assert.equal(alt.getAttribute('alt'),"Demo student 1's avatar");
    bindCopy(label,'work.assignments.closed');assert.equal(label.textContent,'Closed');
    setLanguage('zh');assert.equal(label.textContent,'已关闭');assert.equal(option.value,'中文');assert.match(date.textContent,/星期一/);assert.equal(alt.getAttribute('alt'),'演示学生一的头像');
  }finally{globalThis.document=doc;setLanguage(old);}
});
test('native language button responds to SVG clicks and keeps the same focused button',()=>{
  const doc=globalThis.document,old=getLanguage(),oldObserver=globalThis.MutationObserver;
  const f=surface(),button=f.add('',{tag:'BUTTON',attrs:{'data-ui-language':'','data-language':'zh'}});f.doc.activeElement=button;
  try{globalThis.document=f.doc;globalThis.MutationObserver=class{observe(){}disconnect(){}};
    setLanguage('zh');initializeI18n();assert.match(languageControl(),/type="button"/);assert.doesNotMatch(languageControl(),/<select|<label/);
    f.listeners.click({target:{closest:()=>button}});assert.equal(getLanguage(),'en');assert.equal(f.doc.activeElement,button);assert.equal(button.getAttribute('data-language'),'en');assert.equal(button.getAttribute('aria-label'),'Switch to Chinese');
    f.listeners.click({target:{closest:()=>button}});assert.equal(getLanguage(),'zh');assert.equal(f.doc.activeElement,button);assert.equal(button.getAttribute('aria-label'),'切换为英文');
    const field={validity:{valueMissing:true},validationMessage:'',setCustomValidity(text){this.validationMessage=text;this.validity.customError=Boolean(text);}};
    setLanguage('en');f.listeners.invalid({target:field});assert.equal(field.validationMessage,'Complete this field.');f.listeners.input({target:field});assert.equal(field.validationMessage,'');
    field.validity={customError:true};field.validationMessage='Business validation';f.listeners.invalid({target:field});assert.equal(field.validationMessage,'Business validation');
  }finally{globalThis.document=doc;globalThis.MutationObserver=oldObserver;setLanguage(old);}
});
test('entity display requires stable seed ID and exact original; renamed or same-name user data stays raw',()=>{
  const old=getLanguage();try{setLanguage('en');
    for(const [id,fields]of Object.entries(seedEntities))for(const [field,value]of Object.entries(fields)){
      assert.equal(entityName(id,field,value.zh),value.en,id+'.'+field);
      assert.equal(entityName(id,field,value.zh+' changed'),value.zh+' changed');
      assert.equal(entityName('user-created',field,value.zh),value.zh);
    }
    assert.match(entityAttrs('DEMO-2026-CS-1','name','2026 CS 1班'),/data-entity-en="2026 CS Class 1"/);
    assert.equal(entityAttrs('custom','name','2026 CS 1班'),'data-i18n-preserve');
    assert.match(assessmentOriginal('主键',{id:'QZ-DEMO-DATA-01'},'question.data-single.option.a'),/data-entity-en/);
  }finally{setLanguage(old);}
});
test('work options distinguish controlled IDs from user strings that collide with a copy ID',()=>{
  const old=getLanguage();try{setLanguage('en');assert.match(workOption('1',{raw:'work.academic.classes'},'1'),/data-i18n-preserve[^>]*>work.academic.classes/);assert.match(workOption('1','work.academic.classes','1'),/>Classes</);assert.match(workOption('1',{entity:'DEMO-2026-CS-1',original:'2026 CS 1班'},'1'),/>2026 CS Class 1</);}finally{setLanguage(old);}
});
test('location fallback translates only with explicit verified server provenance',()=>{
  const old=getLanguage();try{setLanguage('en');assert.match(learningLocation({location:'地点待管理员核对',location_display_id:'app.location.pending'}),/data-copy-id="app.location.pending"/);assert.doesNotMatch(learningLocation({location:'地点待管理员核对',location_display_id:'app.location.pending'}),/地点待管理员核对/);assert.match(learningLocation({location:'地点待管理员核对'}),/data-i18n-preserve>地点待管理员核对/);assert.match(learningLocation({location:'N510'}),/data-i18n-preserve>N510/);}finally{setLanguage(old);}
});
test('dates and weekday icons keep campus day across languages',()=>{
  const old=getLanguage();try{setLanguage('en');assert.match(formatDate('2026-10-11T16:00:00Z','longdate'),/Monday/);assert.match(weekdaySignature('2026-10-11T16:00:00Z'),/>Mon</);assert.equal(weekdayMeta('2026-10-11T16:00:00Z').name,'周一');setLanguage('zh');assert.match(formatDate('2026-10-11T16:00:00Z','longdate'),/星期一/);}finally{setLanguage(old);}
});
test('resource candidates preserve codes and user names; controlled metadata binds without auto-selection',()=>{
  const html=resourceCandidatesHTML({resource_candidates:[{id:'a',code:'R-1',name:'南湖1',name_en:'Nanhu 1',location:'A<1>'},{id:'b',code:'R-2',name:'用户命名场地',location:'B'}],fields:{requested_start_at:'2026-10-15T07:00:00Z'}});
  assert.match(html,/R-1/);assert.match(html,/R-2/);assert.match(html,/data-entity-en="Nanhu 1"/);assert.match(html,/A&lt;1&gt;/);assert.match(html,/data-i18n-preserve>用户命名场地/);assert.doesNotMatch(html,/data-action|selected|预约成功/);
});
test('publication state blocks new assignment writes but an unknown original key survives closure',async()=>{
  for(const state of [{closed:true},{not_open:true},{can_submit:false}]){
    let writes=0;const row={id:'a',title:'用户作业',course_name:'Actual Course',description:'中文',due_at:'2027-01-10T00:00:00Z',status:'pending',...state};
    const ui=createLearningUI({root:{addEventListener(){},querySelector(){return null;},getElementById(){return null;}},request:async(path,options)=>{if(options?.body){writes++;return {}; }return row;},notify(){},openDialog(){},setTimer:()=>0,clearTimer(){}});
    ui.setIdentity({account_id:'s',role:'student'});await ui.openAssignment('a');await ui.confirm('答案');assert.equal(writes,0);assert.ok(assignmentWriteBlock(row));
  }
  let closed=false,writes=[];
  const base={id:'a',title:'作业',course_name:'Course',description:'要求',due_at:'2027-01-10T00:00:00Z',status:'pending'};
  const ui=createLearningUI({root:{addEventListener(){},querySelector(){return null;},getElementById(){return null;}},request:async(path,options)=>{
    if(options?.body){writes.push(options.body);if(writes.length===1)throw Object.assign(new Error('network'),{status:0});return {text:options.body.text,submitted_at:'2026-10-13T00:00:00Z'};}
    if(path.endsWith('/courses'))return [];if(path.endsWith('/assignments'))return [{...base,closed}];if(path.endsWith('/schedule'))return {today_sessions:[],week_sessions:[],upcoming_assignments:[]};return {...base,closed};
  },makeRequestId:()=> 'original-key',notify(){},openDialog(){},setTimer:()=>0,clearTimer(){}});
  ui.setIdentity({account_id:'s',role:'student'});await ui.openAssignment('a');await ui.confirm('原答案');closed=true;await ui.openAssignment('a');await ui.confirm('新的答案');assert.equal(writes.length,2);assert.deepEqual(writes[1],writes[0]);assert.equal(writes[1].request_id,'original-key');
});
