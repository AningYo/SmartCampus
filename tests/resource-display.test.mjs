import test from 'node:test';
import assert from 'node:assert/strict';
import {resourceDisplay, bookingResourceDisplay} from '../dist/resource-display.js';

test('current official DTO uses controlled bilingual display metadata without changing source', () => {
  const row = Object.freeze({id:'demo-n101',code:'N101',kind:'classroom',
    name:'N101教室（合成演示）',name_en:'Classroom N101 (synthetic demo)',location:'演示教学楼1层（合成演示）',
    display_name:'N101教室',display_name_en:'Classroom N101',display_location:'演示教学楼1层',display_location_en:'Teaching building · Floor 1'});
  assert.deepEqual(resourceDisplay(row), {id:'demo-n101',code:'N101',kind:'classroom',
    name:'N101教室',nameEn:'Classroom N101',location:'演示教学楼1层',locationEn:'Teaching building · Floor 1'});
  assert.equal(row.name,'N101教室（合成演示）');
});

test('receipt helper uses own immutable snapshot display and does not need current directory', () => {
  const row = Object.freeze({id:'BK-old',resource_id:'demo-nanhu-1',resource_code:'NH-01',resource_kind:'badminton',
    resource_name:'南湖1号场（合成演示）',resource_name_en:'Nanhu court 1 (synthetic demo)',resource_location:'南湖运动区（合成演示）',
    resource_display_name:'南湖1号场',resource_display_name_en:'Nanhu court 1',
    resource_display_location:'南湖运动区',resource_display_location_en:'Nanhu sports area'});
  assert.deepEqual(bookingResourceDisplay(row), {id:'demo-nanhu-1',code:'NH-01',kind:'badminton',
    name:'南湖1号场',nameEn:'Nanhu court 1',location:'南湖运动区',locationEn:'Nanhu sports area'});
});

test('no server provenance means no suffix stripping, including official-looking IDs', () => {
  const row = {id:'demo-n101',name:'N101教室（合成演示）',name_en:'Classroom N101 (synthetic demo)',location:'管理员地点（合成演示）'};
  assert.equal(resourceDisplay(row).name,row.name);
  assert.equal(resourceDisplay(row).nameEn,row.name_en);
  assert.equal(resourceDisplay(row).location,row.location);
  assert.equal(bookingResourceDisplay({resource_id:row.id,resource_name:row.name}).name,row.name);
  assert.equal(resourceDisplay({name:'未知（合成演示）'}).name,'未知（合成演示）');
});

test('explicit empty display metadata does not recover a stale raw translation', () => {
  assert.equal(resourceDisplay({name_en:'old',display_name_en:''}).nameEn,'');
  assert.equal(bookingResourceDisplay({resource_location:'old',resource_display_location:''}).location,'');
});
