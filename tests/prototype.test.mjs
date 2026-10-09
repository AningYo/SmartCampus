import test from 'node:test';
import assert from 'node:assert/strict';
import { recognize } from '../dist/intent.js';
import { initialState, createRecord, updateRecord, precheck, loadState, persist, courseRisk, courses, STORAGE_KEY } from '../dist/model.js';

const samples = [
  ['近期有哪些任务？', 'tasks'], ['我还有什么作业没交？', 'tasks'],
  ['数据库最近情况怎么样？', 'course'], ['寝室空调不制冷了', 'repair'],
  ['我的维修进度到哪了？', 'repairStatus'], ['有哪些可办理的行政服务？', 'services'],
  ['我要申请在读证明', 'admin'], ['行政申请审核结果是什么？', 'adminStatus'],
  ['东西坏了。', 'clarifyRepair'], ['我想开一个证明', 'clarifyAdmin'],
  ['帮我自动批准行政申请', 'unsupported'], ['帮我选课', 'unsupported'],
  ['教室空调不制冷了', 'unsupported'], ['', 'empty'],
  ['寝室灯不亮', 'repair'], ['寝室网络断线了', 'repair'],
  ['我要办签证，需要什么？', 'recommend']
];
for (const [input, type] of samples) test('intent: ' + input, () => assert.equal(recognize(input).type, type));
test('成绩单 must not be routed to course performance', () => {
  assert.deepEqual(recognize('我需要英文成绩单'), {type:'admin',service:'transcript',purpose:''});
});
test('specific academic and administrative parameters', () => {
  assert.equal(recognize('我有哪些未完成任务').filter, 'pending');
  assert.equal(recognize('数据库系统的状态').course, 'db');
  assert.equal(recognize('我要申请在读证明用于实习').purpose, '实习申请');
  assert.equal(recognize('我需要学籍证明').service, 'status');
});
test('repair extraction is based on input, not fixed placeholder values', () => {
  const r = recognize('南湖 4 栋 602 水龙头漏水');
  assert.equal(r.device, '水电'); assert.equal(r.location, '南湖 4 栋 602'); assert.equal(r.description, '南湖 4 栋 602 水龙头漏水');
  assert.equal(recognize('寝室空调').needDescription, true);
});
test('student repair -> staff working -> done', () => {
  const data = initialState(), record = createRecord(data,'repair',{device:'空调',location:'南湖 3 栋 513',description:'空调不制冷',phone:'13800138000',title:'空调'});
  assert.equal(record.status,'pending'); assert.equal(record.location,'南湖 3 栋 513');
  updateRecord(record,'working','已受理'); updateRecord(record,'done','已修复');
  assert.equal(record.status,'done'); assert.equal(record.history.length,3);
});
test('administrative precheck never changes approval state', () => {
  const data = initialState(), record = createRecord(data,'admin',{service:'enrollment',purpose:'实习',language:'中文'});
  assert.equal(precheck(record).ok,true); assert.equal(record.status,'review');
  updateRecord(record,'returned','请明确用途'); assert.equal(record.status,'returned');
  record.purpose = '计算机企业实习申请';
  updateRecord(record,'review','学生补充'); updateRecord(record,'approved','工作人员手动批准');
  assert.equal(record.status,'approved'); assert.equal(record.history.length,4);
});
test('illegal state jumps and empty staff notes are rejected', () => {
  const r = createRecord(initialState(),'repair',{device:'空调'});
  assert.throws(() => updateRecord(r,'done','跳过受理')); assert.throws(() => updateRecord(r,'working',' '));
  assert.equal(r.status,'pending');
  assert.equal(precheck({service:'enrollment',purpose:'',language:'中文'}).ok,false);
});
test('risk rules reflect task state without machine-learning claims', () => {
  const data = initialState();
  assert.equal(courseRisk(courses[0],data.tasks).urgent,true);
  data.tasks[0].done = true;
  assert.equal(courseRisk(courses[0],data.tasks).urgent,false);
  assert.equal(courseRisk(courses[0],data.tasks).risk,true);
  assert.equal(courseRisk(courses[2],data.tasks).risk,false);
});
test('student and staff share persisted state; corrupt storage falls back safely', () => {
  const map = new Map(), storage = {getItem:k => map.get(k) ?? null,setItem:(k,v) => map.set(k,v)};
  const data = initialState(); createRecord(data,'admin',{service:'status',purpose:'核验',language:'中文'});
  assert.equal(persist(data,storage),true); assert.equal(loadState(storage).records.length,4);
  map.set(STORAGE_KEY,'broken'); assert.equal(loadState(storage).records.length,3);
  assert.equal(persist(data,{setItem:() => {throw new Error('disabled');}}),false);
});
test('legacy task changes and created work order are preserved', () => {
  const storage = {getItem:k => k === 'smartcampus-demo' ? JSON.stringify({repairSubmitted:true,repairId:'R1025',tasks:[{done:true}],adminSubmitted:['A2041','status']}) : null};
  const data = loadState(storage);
  assert.equal(data.tasks[0].done,true); assert.ok(data.records.find(r => r.id === 'R1025')); assert.ok(data.records.find(r => r.service === 'status'));
});
