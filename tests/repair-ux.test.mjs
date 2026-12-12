import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {createRepairPilot} from '../dist/repair-pilot.js';

const nativeFormData = globalThis.FormData;
globalThis.FormData = class {constructor(form) {return Object.entries(form.data)[Symbol.iterator]();}};
after(() => {globalThis.FormData = nativeFormData;});
const deferred = () => {let resolve,reject; const promise = new Promise((a,b) => {resolve=a;reject=b;}); return {promise,resolve,reject};};
const payload = {device:'空调',location:'3栋512',description:'空调不制冷了',phone:'13800138000'};
function fixture(handler = () => undefined) {
  const events = {}, calls = [], nodes = new Map(); let keys=0;
  const root = {addEventListener:(name,fn) => {events[name]=fn;}, getElementById:id => nodes.get(id), querySelector:() => null};
  const request = async (path, options={}) => {
    calls.push({path,...options}); const value=await handler(path,options); if(value !== undefined) return value;
    if(path==='/api/auth/session') return {id:'s1',role:'student'};
    if(path==='/api/repairs') return options.body ? {id:'RP-ux',student_id:'s1',...options.body,status:'pending'} : [];
  };
  const ui = createRepairPilot({student:{dorm:'南湖3栋512',phone:payload.phone},root,request,render:() => {},notify:() => {},openDialog:() => {},closeDialog:() => {},currentView:() => '#repair',makeRequestId:() => 'request-ux-'+(++keys)});
  const submit=(id,data) => events.submit({target:{id,data,querySelector:() => null},preventDefault(){}});
  const click=action => events.click({target:{closest:() => ({dataset:{action},disabled:false})}});
  const input=(name,value,form=false) => events.input({target:{name,value,id:form ? (name==='description' ? 'repair-detail' : 'pilot-'+name) : 'pilot-description',closest:() => form ? {} : null}});
  const next=text => submit('pilot-describe',{description:text});
  const result=(options,overrides={}) => ({...payload,request_version:options.body.request_version,status:'ready',origin:'online_ai',missing_fields:[],uncertain_fields:[],model:'internal-model-never-render',...overrides});
  return {ui,calls,nodes,submit,click,input,next,result};
}

test('only editable confirmation writes; double submit is locked and request snapshot stays immutable',async() => {
  const response=deferred(); const f=fixture((path,options) => path==='/api/repairs'&&options.body ? response.promise : undefined);
  await f.ui.start(); await f.click('pilot-form');
  const first=f.submit('pilot-repair-form',payload); await f.submit('pilot-repair-form',payload);
  f.input('description','修改中不能改变已发送快照',true);
  assert.match(f.ui.formHTML(),/正在提交/);assert.match(f.ui.formHTML(),/<fieldset[^>]*disabled/);
  assert.equal(f.calls.filter(c=>c.path==='/api/repairs'&&c.body).length,1);
  assert.equal(f.calls.find(c=>c.body).body.description,payload.description);
  response.resolve({id:'RP-ux',...payload,status:'pending'});await first;
  assert.match(f.ui.formHTML(),/查看进度/);assert.match(f.ui.formHTML(),/继续报修/);
  assert.doesNotMatch(f.ui.formHTML(),/pilot-review|确认提交/);
  await f.submit('pilot-repair-form',payload);assert.equal(f.calls.filter(c=>c.body).length,1);
});

test('unknown create failure cannot become a new request when edited or switched; identical retry works',async() => {
  let offline=true;const f=fixture((path,options) => {if(path==='/api/repairs'&&options.body&&offline)throw Error('private technical error');});
  await f.ui.start();await f.click('pilot-form');await f.submit('pilot-repair-form',payload);
  assert.doesNotMatch(f.ui.formHTML(),/private technical error/);
  await f.click('pilot-describe-mode');await f.click('pilot-form');
  await f.submit('pilot-repair-form',{...payload,description:'用户改写了另外一种故障'});
  assert.match(f.ui.formHTML(),/上次提交结果尚未确认/);assert.equal(f.calls.filter(c=>c.body).length,1);
  offline=false;await f.submit('pilot-repair-form',payload);
  const writes=f.calls.filter(c=>c.body);assert.deepEqual(writes[0].body,writes[1].body);
});

test('known server validation rejection associates field and permits corrected new snapshot',async() => {
  let reject=true;const f=fixture((path,options) => {if(path==='/api/repairs'&&options.body&&reject){reject=false;throw Object.assign(Error('raw validator details'),{status:422,fields:['location']});}});
  await f.ui.start();await f.click('pilot-form');await f.submit('pilot-repair-form',payload);
  assert.match(f.ui.formHTML(),/pilot-hint-location/);assert.match(f.ui.formHTML(),/aria-invalid="true"/);assert.doesNotMatch(f.ui.formHTML(),/raw validator details/);
  await f.submit('pilot-repair-form',{...payload,location:'3栋513'});
  const writes=f.calls.filter(c=>c.body);assert.notEqual(writes[0].body.request_id,writes[1].body.request_id);
});

test('cancelled parse never overwrites a newer parse or resets its loading state',async() => {
  const a=deferred(),b=deferred();let num=0;const f=fixture(path => path==='/api/repair-parses' ? (++num===1 ? a.promise : b.promise) : undefined);
  await f.ui.start();f.input('description','第一次寝室空调故障');const first=f.next('第一次寝室空调故障');
  await f.click('pilot-form');await f.click('pilot-describe-mode');f.input('description','第二次寝室灯不亮了');const second=f.next('第二次寝室灯不亮了');
  const parses=f.calls.filter(c=>c.path==='/api/repair-parses');
  a.resolve(f.result(parses[0]));await first;assert.match(f.ui.formHTML(),/正在整理/);assert.doesNotMatch(f.ui.formHTML(),/pilot-repair-form/);
  b.resolve(f.result(parses[1],{device:'照明',description:'灯不亮了'}));await second;
  assert.match(f.ui.formHTML(),/<option value="照明" selected[^>]*>照明/);assert.match(f.ui.formHTML(),/灯不亮了/);assert.doesNotMatch(f.ui.formHTML(),/internal-model/);
});

test('missing room remains blank, uncertain device requires explicit choice and original text remains',async() => {
  let f;f=fixture((path,options) => path==='/api/repair-parses' ? f.result(options,{device:null,location:null,description:'空调不制冷，灯也不亮',status:'needs_review',missing_fields:['location'],uncertain_fields:['device']}) : undefined);
  await f.ui.start();await f.next('空调不制冷，灯也不亮');
  assert.match(f.ui.formHTML(),/name="location" value=""/);assert.doesNotMatch(f.ui.formHTML(),/南湖3栋512/);
  assert.match(f.ui.formHTML(),/本次工单只报修一种设备/);assert.match(f.ui.formHTML(),/请保留与所选设备有关/);
  await f.submit('pilot-repair-form',{...payload,device:''});assert.equal(f.calls.filter(c=>c.path==='/api/repairs'&&c.body).length,0);
  f.input('device','照明',true);assert.match(f.ui.formHTML(),/原始描述/);assert.match(f.ui.formHTML(),/空调不制冷，灯也不亮/);
});

test('AI failures expose no technical details; manual path and text remain without any automatic writes',async() => {
  const f=fixture(path => {if(path==='/api/repair-parses')throw Error('provider=model-secret-stack-trace');});
  await f.ui.start();await f.next('3栋512寝室空调漏水了');
  assert.match(f.ui.formHTML(),/暂时无法整理/);assert.doesNotMatch(f.ui.formHTML(),/model-secret|规则模拟/);
  await f.click('pilot-form');assert.match(f.ui.formHTML(),/3栋512寝室空调漏水了/);assert.equal(f.calls.filter(c=>c.path==='/api/repairs'&&c.body).length,0);
});

test('a new description clears previous parse hints and original context without discarding manually edited fields',async() => {
  let parses=0,f;f=fixture((path,options) => {
    if(path==='/api/repair-parses') {
      if(++parses===2) throw Error('offline');
      return f.result(options,{device:null,description:'空调不制冷，灯也不亮',uncertain_fields:['device'],status:'needs_review'});
    }
  });
  await f.ui.start();await f.next('空调不制冷，灯也不亮');
  f.input('location','3栋513',true);await f.click('pilot-describe-mode');
  f.input('description','寝室空调漏水了');await f.next('寝室空调漏水了');await f.click('pilot-form');
  assert.doesNotMatch(f.ui.formHTML(),/原始描述|本次工单只报修一种设备/);
  assert.match(f.ui.formHTML(),/寝室空调漏水了/);assert.match(f.ui.formHTML(),/name="location" value="3栋513"/);
});
