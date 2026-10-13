import test from 'node:test';
import assert from 'node:assert/strict';
import {weekdayMeta,weekdayIcon,weekdaySignature} from '../dist/weekday.js';
test('shared weekday crosses UTC midnight in the campus timezone and labels all seven dates distinctly',()=>{
  assert.deepEqual(weekdayMeta('2026-10-11T16:01:00Z'),weekdayMeta('2026-10-12'));
  const week=Array.from({length:7},(_,i)=>weekdayMeta(`2026-10-${12+i}`));
  assert.deepEqual(week.map(day=>day.index),[0,1,2,3,4,5,6]);assert.equal(new Set(week.map(day=>day.color)).size,7);assert.equal(week[6].name,'周天');
  assert.match(weekdaySignature('2026-10-11T16:01:00Z'),/10\/12/);assert.match(weekdaySignature('2026-10-11T16:01:00Z'),/周一/);
});
test('invalid or missing date never invents a Monday or calendar label',()=>{
  for(const value of [null,undefined,'','invalid','2026-02-30'])assert.equal(weekdayMeta(value),null);
  assert.match(weekdaySignature(null),/日期待核对/);assert.equal(weekdayIcon(-1),'');assert.equal(weekdayIcon(7),'');
});
