import test from 'node:test';
import assert from 'node:assert/strict';
import { pilotRequest } from '../dist/repair-api.js';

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
  await assert.rejects(pilotRequest('/api/repairs',{fetcher:async()=>({ok:false,json:async()=>({detail:'工单状态已变化'})})}),/工单状态已变化/);
  await assert.rejects(pilotRequest('/api/repairs',{fetcher:async()=>({ok:false,json:async()=>({detail:[{loc:['body','phone'],msg:'invalid'}]})})}),/phone/);
});
