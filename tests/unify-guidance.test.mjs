import test from 'node:test';
import assert from 'node:assert/strict';
import {homeGuidance} from '../dist/unify.js';

test('homepage guidance responds to real account deadlines and returned records without invented faults',()=>{
  const normal=homeGuidance(null);
  assert.equal(normal.length,3);assert.equal(normal[2].text,'');
  assert.deepEqual(normal.map(x=>x.kind),['learning','booking','repair']);
  const pending=homeGuidance({assignments:[{status:'pending',urgent:true}],records:[{kind:'material',status:'returned'}]});
  assert.equal(pending[0].label,'home.view_assignments_due_soon');assert.equal(pending[1].kind,'progress');
  const other=homeGuidance({assignments:[],next_session:{id:'next'},records:[{kind:'repair',status:'working'}]});
  assert.equal(other[0].label,'home.view_next_class');assert.equal(other[2].kind,'material');
  assert.equal(homeGuidance({assignments:[{status:'pending',overdue:true}],records:[]})[0].label,'home.view_this_weeks_timetable');
});
