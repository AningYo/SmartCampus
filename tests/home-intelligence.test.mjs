import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeHomeFields} from '../dist/home-fields.js';
import {boundedHomeContext,rememberHomeChange} from '../dist/home-dialogue.js';

test('profile defaults preserve manual contact, explicit reuse updates only before newer edits',()=>{
  const current={phone:'13900139000',location:'南4栋203'};
  const defaults={fields:{phone:'13800138000',location:'北2栋405'},field_sources:{phone:'profile',location:'profile'}};
  assert.deepEqual(mergeHomeFields(current,defaults,{phone:4},5),{phone:current.phone,location:'北2栋405'});
  const explicit={...defaults,fields:{phone:'13800138000'},explicit_profile_fields:['phone']};
  assert.deepEqual(mergeHomeFields(current,explicit,{phone:4},5),{...current,phone:'13800138000'});
  assert.deepEqual(mergeHomeFields(current,explicit,{phone:6},5),current);
});

test('bounded dialogue history stores field names, never values or raw transcript',()=>{
  const history=[];
  for(let i=0;i<8;i++)rememberHomeChange(history,{intent:'repair',action:'correct',fields:{phone:'13800138000',answer:'private answer',cookie:'secret'}});
  assert.equal(history.length,4);
  const context=boundedHomeContext({intent:'repair',fields:{phone:'13800138000'},field_sources:{phone:'manual',cookie:'text',description:'bad'}},history);
  assert.deepEqual(context.field_sources,{phone:'manual'});
  assert.doesNotMatch(JSON.stringify(context.history),/13800138000|private answer|cookie|secret/);
  assert.equal(boundedHomeContext(null,history),null);
});
