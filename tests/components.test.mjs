import test from 'node:test';
import assert from 'node:assert/strict';
import { aiIdentity, ai, icon, button, statusBadge, filterTabs, taskRow, emptyState, escapeHTML } from '../dist/components.js';
import { initialState, courses, states } from '../dist/model.js';
import { MOTION } from '../dist/motion-tokens.js';

test('AI 签名保持已认可首页的网格、粒子与明确 AI 名称', () => {
  const html = aiIdentity();
  assert.ok(html.includes('viewBox="0 0 24 24"'));
  assert.ok(html.includes('class="signature-grain"'));
  assert.ok(html.includes('<strong>校园助手 <span>AI</span></strong>'));
  assert.ok(!html.includes('SmartCampus'));
  assert.ok(!html.includes('从你的目标开始'));
  assert.ok(html.includes('aria-hidden="true"'));
  assert.ok(ai('查询').includes('AI · 查询'));
  assert.ok(icon('spark').includes('shape-rendering="crispEdges"'));
});
test('按钮 / 状态渲染保留原有操作接口与状态映射', () => {
  assert.equal(button('确认','submit','primary','type="submit"'),'<button class="btn primary" data-action="submit" type="submit">确认</button>');
  for (const [id, label] of Object.entries(states)) assert.ok(statusBadge(id, states).includes(label));
  assert.ok(statusBadge('approved',states).includes('badge green'));
  assert.ok(statusBadge('returned',states).includes('badge amber'));
});
test('筛选组件保持所有选项、唯一选中状态及键盘可操作按钮', () => {
  const html = filterTabs([['pending','未完成'],['all','全部'],['done','已完成']], 'pending', 'task-filter', '任务筛选');
  assert.equal((html.match(/<button /g) || []).length, 3);
  assert.equal((html.match(/aria-pressed="true"/g) || []).length, 1);
  assert.ok(html.includes('data-action="task-filter"'));
  assert.ok(html.includes('aria-label="任务筛选"'));
});
test('任务兼容与学业变体保留详情入口、文字、时限且不改变模型', () => {
  const task = Object.freeze(initialState().tasks[0]);
  const course = Object.freeze({...courses[0]});
  const before = JSON.stringify({task,course});
  const legacy = taskRow(task, course), migrated = taskRow(task, course, {variant:'learning'});
  for (const html of [legacy,migrated]) {
    assert.ok(html.includes('data-action="task" data-id="t1"'));
    assert.ok(html.includes('Assignment 3'));
    assert.ok(html.includes(task.deadline));
    assert.ok(html.includes('即将截止'));
  }
  assert.ok(legacy.includes('task-indicator'));
  assert.ok(migrated.includes('task-symbol'));
  assert.equal(before,JSON.stringify({task,course}));
});
test('任务文本转义、完成状态和 compact 相对时间保持一致', () => {
  const task = {...initialState().tasks[0],title:'<script>x</script>',done:true};
  const html = taskRow(task,courses[0],{compact:true,variant:'learning'});
  assert.ok(html.includes('&lt;script&gt;x&lt;/script&gt;'));
  assert.ok(html.includes('已完成'));
  assert.ok(html.includes(task.relative));
  assert.equal(escapeHTML('"<&'), '&quot;&lt;&amp;');
});
test('空状态共享低干扰像素云与可读的说明', () => {
  const html = emptyState('check','没有未完成任务','查看全部任务');
  assert.ok(html.includes('pixel-cloud'));
  assert.ok(html.includes('aria-hidden="true"'));
  assert.ok(html.includes('<h3>没有未完成任务</h3>'));
  assert.ok(html.includes('<p>查看全部任务</p>'));
});
test('动效令牌数值来自首页，不改变进入 / 成功 / 粒子节奏', () => {
  assert.equal(MOTION.panel,.22); assert.equal(MOTION.pageY,7);
  assert.equal(MOTION.success,.34); assert.equal(MOTION.successScale,.97);
  assert.equal(MOTION.pixelIn,.12); assert.equal(MOTION.pixelOut,.26);
  assert.equal(MOTION.pixelStagger,.012); assert.equal(MOTION.pixelExitAt,.13);
  assert.ok(Object.isFrozen(MOTION));
});
test('ordinary operation icons share a compact 16-grid pixel family including back and menu down, with accessible decoration semantics',()=>{
  for(const name of ['arrow','back','down','chevron','check','close','book','tool','file','clock','shield','sun','alert','refresh','users','search','info','inbox','download']){
    const html=icon(name);assert.match(html,/class="icon pixel-icon"/);assert.match(html,/viewBox="0 0 16 16"/);assert.match(html,/aria-hidden="true"/);assert.match(html,/focusable="false"/);assert.match(html,/crispEdges/);assert.doesNotMatch(html,/<circle|stroke-linecap/);
  }
  assert.notEqual(icon('back'),icon('info'));assert.notEqual(icon('down'),icon('info'));
});
