import test from 'node:test';
import assert from 'node:assert/strict';
import {createUnifiedUI,homeJourneyHTML} from '../dist/unify.js';
import {createWorkspaceUI} from '../dist/workspace.js';
import {setLanguage} from '../dist/i18n.js';

const student={account_id:'student-a',role:'student'};
const hosts=()=>Object.fromEntries(['intent-result','home-conversation','home-conversation-facts','workspace-queue'].map(id=>[id,{innerHTML:''}]));
function environment(){
  const listeners={},nodes=hosts();
  return {nodes,root:{addEventListener:(kind,fn)=>listeners[kind]=fn,getElementById:id=>nodes[id],querySelector:()=>null},
    click(action,extra={}){return listeners.click({target:{closest:()=>({dataset:{action,...extra}})}});}};
}
const wrap=(body,result)=>({request_version:body.request_version,intents:[],plans:[],origin:'online_ai',...result});

test('chat stays in the original entry, escapes output, accepts only official links and passes bounded context to follow-up',async()=>{
  const env=environment(),bodies=[];
  const ui=createUnifiedUI({root:env.root,notify(){},request:async(_path,{body})=>{
    bodies.push(body);
    return wrap(body,{assistant_reply:{text:'华师介绍 <img src=x onerror=alert(1)>',sources:[
      {title:'学校官网',url:'https://www.ccnu.edu.cn/xxgk/xxjj.htm'},
      {title:'冒充官网',url:'https://ccnu.edu.cn.evil.example/'},{title:'脚本',url:'javascript:alert(1)'}
    ],suggestions:[{label:'查图书馆',text:'图书馆呢？'}]}});
  }});
  ui.setIdentity(student);
  await ui.runQuery('学校怎么样？');
  const html=env.nodes['home-conversation'].innerHTML;
  assert.match(html,/学校怎么样|校园助手/);
  assert.match(html,/&lt;img/);
  assert.doesNotMatch(html,/<img|evil\.example|javascript:/);
  assert.match(html,/https:\/\/www\.ccnu\.edu\.cn\/xxgk\/xxjj\.htm/);
  assert.equal(env.nodes['intent-result'].innerHTML,'');
  await env.click('unify-follow-up',{index:'0'});
  assert.equal(bodies[1].text,'图书馆呢？');
  assert.deepEqual(bodies[1].dialogue.map(x=>x.role),['user','assistant']);
  assert.equal(Object.hasOwn(bodies[1].dialogue[1],'sources'),false);
  for(let i=0;i<4;i++)await ui.runQuery('再次询问 '+i);
  assert.ok(bodies.every(body=>(body.dialogue||[]).length<=6));
  await env.click('unify-clear-dialogue');
  assert.equal(env.nodes['home-conversation'].innerHTML,'');
  await ui.runQuery('重新开始');
  assert.equal(Object.hasOwn(bodies.at(-1),'dialogue'),false);
});

test('read-only campus replies keep an active draft intact and account switch discards pending private context',async()=>{
  const env=environment(),bodies=[];let pending=false,late;
  const controller={homeHTML:()=>'<form>原草稿</form>',async openHome(){},hasDraft:()=>true,hasPending:()=>pending,
    semanticContext:()=>({intent:'repair',action:'create',fields:{}})};
  const ui=createUnifiedUI({root:env.root,controllers:{repair:controller},notify(){},request:async(_path,{body})=>{
    bodies.push(body);
    if(body.text==='有延迟')return new Promise(resolve=>late=()=>resolve(wrap(body,{assistant_reply:{text:'旧账号信息'}})));
    return wrap(body,{assistant_reply:{text:'校方入口答复'}});
  }});
  ui.setIdentity(student);
  await ui.openCard('repair');
  await ui.runQuery('学校呢？');
  assert.match(env.nodes['intent-result'].innerHTML,/原草稿/);
  assert.match(env.nodes['home-conversation'].innerHTML,/校方入口答复/);
  pending=true;await ui.runQuery('不能打断');assert.equal(bodies.length,1);pending=false;
  const read=ui.runQuery('有延迟');ui.setIdentity({account_id:'student-b',role:'student'});late();await read;
  await ui.runQuery('新账号');
  assert.equal(Object.hasOwn(bodies.at(-1),'dialogue'),false);
  assert.doesNotMatch(ui.homeHTML(),/旧账号信息|学校呢/);
});

test('timetable is carried into the next request and remains alongside a booking with no available slot',async()=>{
  const env=environment(),bodies=[];let opened=0;
  const timetable={kind:'schedule',start_date:'2026-11-08',end_date:'2026-11-08',sessions:[{course_name:'数据结构',start_at:'2026-11-08T01:00:00Z',end_at:'2026-11-08T02:00:00Z'}]};
  const controller={homeHTML:()=>'<p>没有空闲球场</p>',async openHome(){opened++;}};
  const ui=createUnifiedUI({root:env.root,controllers:{booking:controller},notify(){},request:async(_path,{body})=>{
    bodies.push(body);
    if(bodies.length===1)return wrap(body,{schedule_date:'2026-11-08',query_result:timetable,assistant_reply:{code:'app.home.query_result'}});
    return wrap(body,{intents:['booking'],plans:[{intent:'booking',action:'create',planning:{related_schedule:timetable,schedule_anchor:{course_name:'数据结构',end_at:'2026-11-08T02:00:00Z'}}}]});
  }});
  ui.setIdentity(student);await ui.runQuery('明天课表');
  assert.match(env.nodes['home-conversation-facts'].innerHTML,/数据结构/);
  await ui.runQuery('那下课后订个球场');
  assert.equal(bodies[1].schedule_date,'2026-11-08');
  assert.equal(opened,1);
  assert.match(env.nodes['intent-result'].innerHTML,/数据结构/);
  assert.match(env.nodes['intent-result'].innerHTML,/10:00/);
  assert.match(env.nodes['intent-result'].innerHTML,/没有空闲球场/);
});

test('journey actions are limited to matching record types and clarify rather than invent unavailable times',()=>{
  setLanguage('en');
  try{
    const result=homeJourneyHTML({kind:'action_items',items:[
      {id:'test"quoted',kind:'assignment',title:'<script>hello</script>',action:'submit_assignment',due_at:'2026-11-08T02:00:00Z'},
      {id:'unsafe',kind:'class',title:'Class',action:'resubmit_material'}
    ]});
    assert.match(result,/Things to do next|View assignment/);
    assert.match(result,/data-id="test&quot;quoted"/);
    assert.doesNotMatch(result,/<script>|data-id="unsafe"/);
    const clarified=homeJourneyHTML({kind:'availability',state:'needs_clarification',reason:'date_ambiguous',items:[]});
    assert.match(clarified,/Which day/);assert.doesNotMatch(clarified,/no available gaps/);
  }finally{setLanguage('zh');}
});

test('workspace reads only relevant sections, refreshes when revisited, and handles failures and old identities',async()=>{
  const env=environment();let mode='success',count=0,release;
  const ui=createWorkspaceUI({root:env.root,request:async path=>{
    assert.equal(path,'/api/workspace/queue');count++;
    if(mode==='failure')throw Error('offline');
    if(mode==='late')return new Promise(resolve=>release=()=>resolve({repair:{pending:99,working:99}}));
    return {repair:{pending:5,working:2},material:{pending:70}};
  }});
  ui.setIdentity({account_id:'repair',role:'staff',permissions:['repair_staff']});
  await ui.mount();
  assert.match(env.nodes['workspace-queue'].innerHTML,/待受理.*>5</s);
  assert.doesNotMatch(env.nodes['workspace-queue'].innerHTML,/待审核|>70</);
  ui.leave();mode='failure';await ui.mount();
  assert.match(env.nodes['workspace-queue'].innerHTML,/role="alert"/);
  assert.doesNotMatch(env.nodes['workspace-queue'].innerHTML,/>0<|>5</);
  ui.leave();mode='late';const read=ui.mount();
  ui.setIdentity({account_id:'materials',role:'staff',permissions:['material_staff']});
  release();await read;
  assert.doesNotMatch(env.nodes['workspace-queue'].innerHTML,/>99</);
  ui.leave();mode='success';await ui.mount();
  assert.match(env.nodes['workspace-queue'].innerHTML,/待审核.*>70</s);
  assert.doesNotMatch(env.nodes['workspace-queue'].innerHTML,/待受理/);
  ui.leave();ui.setIdentity({account_id:'student',role:'student'});await ui.mount();assert.equal(count,4);
});
