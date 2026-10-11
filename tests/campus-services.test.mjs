import test from 'node:test';
import assert from 'node:assert/strict';
import {campusServicesHTML,materialsPageHTML,campusDirectory} from '../dist/campus-services.js';
import {services} from '../dist/model.js';

test('campus overview has peer space/material sections and limits matching to materials',()=>{
  const html=campusServicesHTML({heading:'<h1>校园服务，一处就好。</h1>',services,bookingEnabled:true});
  assert.match(html,/href="#booking"/);assert.equal((html.match(/class="campus-section"/g)||[]).length,2);
  const sections=html.split('<section class="campus-section"');assert.doesNotMatch(sections[1],/admin-query|材料匹配/);
  assert.match(sections[2],/材料与证明/);assert.match(sections[2],/id="admin-query"/);assert.match(sections[2],/仅匹配下方三类材料/);
  for(const service of services)assert.match(html,new RegExp(`data-action="service"[^>]*data-id="${service.id}"`));
});
test('live services are a lightweight directory, with independent peer routes and no business forms',()=>{
  const html=campusServicesHTML({heading:'<h1>校园服务</h1>',services,form:'private draft',live:true});
  assert.equal(campusDirectory.length,3);assert.match(html,/href="#booking"/);assert.match(html,/href="#materials"/);assert.match(html,/href="#repair"/);
  assert.doesNotMatch(html,/admin-query|admin-result|private draft|adm-application/);
  const page=materialsPageHTML({heading:'',services,form:'<form id="existing-draft">preserved</form>'});
  assert.match(page,/aria-label="面包屑"/);assert.match(page,/返回校园服务/);assert.match(page,/href="#admin"/);
  assert.match(page,/existing-draft/);assert.match(page,/data-action="adm-choose"/);assert.doesNotMatch(page,/href="#booking"|本地演示流程/);
});
test('existing editable material form/result target survives, Mock cannot falsely book',()=>{
  const html=campusServicesHTML({heading:'',services,form:'<form id="admin-form">existing</form>'});
  assert.match(html,/id="admin-result"[^>]*><form id="admin-form">existing/);assert.doesNotMatch(html,/href="#booking"/);
  assert.match(html,/最终由工作人员审核/);assert.match(html,/不签发真实学校证明/);
});
