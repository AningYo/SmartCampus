import test from 'node:test';
import assert from 'node:assert/strict';
import { pilotRequest } from '../dist/repair-api.js';
import {setLanguage,t} from '../dist/i18n.js';

test('pilot retry sends the same id/payload through API without fallback', async () => {
  const calls = [], body = {request_id:'same-request',device:'空调'};
  const fetcher = async (url, options) => { calls.push({url,options}); return {ok:true,json:async()=>({id:'RP-1'})}; };
  await pilotRequest('/api/repairs',{body,fetcher});
  await pilotRequest('/api/repairs',{body,fetcher});
  assert.equal(calls[0].options.body,calls[1].options.body);
  assert.equal(calls[0].options.credentials,'same-origin');
  assert.equal(calls[0].options.method,'POST');
  assert.equal(calls[0].options.headers['Content-Type'],'application/json');
});

test('API exposes validation field names and conflict status without altering contracts', async () => {
  await assert.rejects(pilotRequest('/api/repairs',{fetcher:async()=>({ok:false,status:422,json:async()=>({detail:[{loc:['body','location'],msg:'invalid'}]})})}),e=>e.status===422&&e.fields[0]==='location');
  await assert.rejects(pilotRequest('/api/repairs/RP/transitions',{body:{},fetcher:async()=>({ok:false,status:409,json:async()=>({detail:'stale'})})}),e=>e.status===409);
});

test('pilot network and validation failures stay failures', async () => {
  let calls=0;
  await assert.rejects(pilotRequest('/api/repairs',{body:{},fetcher:async()=>{calls++;throw new Error('offline');}}),/不会转为 Mock/);
  assert.equal(calls,1);
  await assert.rejects(pilotRequest('/api/repairs',{fetcher:async()=>({ok:false,status:409,json:async()=>({detail:'工单状态已变化'})})}),e=>e.status===409&&e.code==='http.conflict');
  await assert.rejects(pilotRequest('/api/repairs',{fetcher:async()=>({ok:false,status:422,json:async()=>({detail:[{loc:['body','phone'],msg:'invalid'}]})})}),e=>e.fields[0]==='phone'&&e.code==='request.invalid');
});

test('English API failures use stable display codes and preserve conflict metadata without exposing raw Chinese diagnostics',async()=>{
  setLanguage('en');
  try{
    await assert.rejects(pilotRequest('/api/resources/admin/resources',{body:{},fetcher:async()=>({ok:false,status:409,json:async()=>({code:'resource_paused',params:{},detail:{code:'resource_paused',message:'不应透出的原始中文',conflicts:[{kind:'lesson',start_at:'2026-10-14T02:00:00Z'}]}})})}),error=>error.code==='resource_paused'&&!/[\u3400-\u9fff]/.test(error.message)&&error.conflicts[0].kind==='lesson');
    await assert.rejects(pilotRequest('/api/repairs',{fetcher:async()=>({ok:false,status:503,json:async()=>({detail:[{loc:['body','phone'],msg:'隐私中文错误',input:'不得显示此输入'}]})})}),error=>error.fields[0]==='phone'&&!error.message.includes('隐私')&&!error.message.includes('不得显示'));
  } finally {setLanguage('zh');}
});
