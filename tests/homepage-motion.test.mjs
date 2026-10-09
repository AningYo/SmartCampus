import test from 'node:test';
import assert from 'node:assert/strict';
import { homeMotionPlan, createHomepageMotion } from '../dist/homepage-motion.js';

test('首页 A / B 共用有限背景动效，B 仅适度提高表达强度', () => {
  const a = homeMotionPlan('a'), b = homeMotionPlan('b');
  assert.equal(a.repeat, 0); assert.equal(b.repeat, 0);
  assert.ok(a.enabled && b.enabled);
  assert.ok(b.drift > a.drift && b.drift <= 10);
  assert.ok(a.duration >= 10 && b.duration >= 10);
  assert.ok(b.grainOpacity < .2);
});
test('静态预览与减少动态偏好均禁用首页动效', () => {
  assert.equal(homeMotionPlan('a', true).enabled, false);
  assert.equal(homeMotionPlan('b', false, true).enabled, false);
});
test('动效控制器：静态模式不注册动画，动态模式绑定减少动态偏好并支持清理', () => {
  let registrations = 0, reverts = 0, mediaQuery;
  const engine = { matchMedia:() => ({ add:query => { registrations++; mediaQuery = query; }, revert:() => { reverts++; } }) };
  const doc = { querySelector:() => ({}) };
  const motion = createHomepageMotion(engine, doc);
  motion.start('b', true);
  assert.equal(registrations, 0);
  motion.start('b');
  assert.equal(registrations, 1);
  assert.equal(mediaQuery, '(prefers-reduced-motion: no-preference)');
  motion.stop();
  assert.equal(reverts, 1);
});
