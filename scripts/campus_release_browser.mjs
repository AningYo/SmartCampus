// Exercise the real local app in an isolated headless Chrome session.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.SMARTCAMPUS_PLAYWRIGHT||'playwright');
const [base,credentials,evidence]=process.argv.slice(2);
if(!base?.startsWith('http://127.0.0.1:')||!credentials||!evidence)throw Error('Use the isolated localhost fixture');
const {accounts}=JSON.parse(await readFile(credentials,'utf8'));
await mkdir(evidence,{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome'});
const bugs=[];
const contexts=[];
function watch(page){page.on('pageerror',error=>bugs.push(error.name+': '+error.message));}
async function fresh(width=1280,height=1000){
  const context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce'});
  contexts.push(context);
  const page=await context.newPage();watch(page);return page;
}
async function login(page,account){
  await page.goto(base+'/#login');
  await page.locator('#account-username').fill(account);
  await page.locator('#account-password').fill(accounts[account].password);
  const response=page.waitForResponse(r=>r.url().endsWith('/api/auth/login'));
  await page.locator('#account-login button[type=submit]').click();
  assert.equal((await response).status(),200);
}
async function ask(page,text,keyboard=false){
  await page.locator('#intent-input').fill(text);
  const pending=page.waitForResponse(r=>r.url().endsWith('/api/unify/matches')&&r.request().method()==='POST',{timeout:35000});
  const submit=page.locator('#intent-form button[type=submit]');
  if(keyboard)await submit.press('Enter');
  else await submit.click();
  const response=await pending;
  assert.equal(response.status(),200,text);
  const body=await response.json();
  assert.equal(body.origin,'online_ai',text);
  return body;
}
const snap=(page,name)=>page.screenshot({path:path.join(evidence,name+'.png'),fullPage:true});
const first=async (page,locator)=>page.locator(locator).first().waitFor({state:'visible'});
const uiSettled=async (page,reads)=>{
  for(const read of await Promise.all(reads))await read.finished();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
};
try {
  const student=await fresh();
  await login(student,'demo_student_1');
  await ask(student,'咱们华师有啥特点，简单聊聊',true);
  await first(student,'.home-conversation-assistant a[href*="ccnu.edu.cn"]');
  await ask(student,'那图书馆呢？');
  await first(student,'.home-conversation-assistant a[href*="lib.ccnu.edu.cn"]');
  assert.ok(await student.locator('.home-conversation-turn').count()>=4);
  await snap(student,'01-campus-conversation');
  const combo=await ask(student,'看下明天的课，课上完顺便给我找个球场打羽毛球');
  const plan=combo.plans.find(p=>p.intent==='booking')?.planning;
  assert.ok(plan?.related_schedule?.sessions?.length&&plan?.schedule_anchor&&plan.primary);
  assert.ok(Date.parse(plan.primary.start_at)>=Date.parse(plan.schedule_anchor.end_at));
  await first(student,'.home-journey-rows');
  const confirm=student.locator('[data-action=booking-confirm]:visible').first();
  await first(student,'[data-action=booking-confirm]:visible,[data-action=booking-review]:visible');
  if(!await confirm.count())await student.locator('[data-action=booking-review]:visible').first().click();
  await confirm.waitFor();
  await snap(student,'02-linked-booking');
  const bookingResponse=student.waitForResponse(r=>r.url().endsWith('/api/bookings')&&r.request().method()==='POST');
  const bookingReads=[student.waitForResponse(r=>r.url().endsWith('/api/bookings')&&r.request().method()==='GET'),
    student.waitForResponse(r=>/\/api\/booking-resources\/[^/]+\/slots\?/.test(r.url())&&r.request().method()==='GET')];
  await confirm.click();
  assert.equal((await bookingResponse).status(),201);
  await uiSettled(student,bookingReads);
  const flexible=await ask(student,'明天16点到19点都行，帮我挑个空着的羽毛球场');
  const suggested=flexible.plans.find(p=>p.intent==='booking')?.planning;
  assert.ok(suggested?.primary&&suggested.options.length);
  assert.ok(suggested.options.every(row=>[8,9,10].includes(new Date(row.start_at).getUTCHours())));
  await first(student,'[data-action=booking-confirm]:visible,[data-action=booking-review]:visible');
  if(!await confirm.count())await student.locator('[data-action=booking-review]:visible').first().click();
  await confirm.waitFor();
  const halfHour=await ask(student,'改成五点半开始，没有就算了，别往整点挪。');
  assert.equal(halfHour.plans.find(p=>p.intent==='booking')?.planning?.primary,null);
  await student.locator('[data-action=booking-confirm]:visible').first().waitFor({state:'hidden'});
  const classesOnly=await ask(student,'先调出我明天的课表，预约暂时不用列。');
  assert.ok(classesOnly.plans.some(p=>p.intent==='learning'&&p.query_result?.kind==='schedule'));
  const agenda=await ask(student,"Now include the things I've booked that day as well, so I can see my whole agenda.");
  assert.equal(agenda.query_result?.kind,'agenda');
  assert.ok(agenda.query_result.items.some(item=>item.kind==='booking'));
  assert.equal(agenda.query_result.start_date,classesOnly.schedule_date);
  await first(student,'.home-journey-rows');
  await ask(student,'我最近有什么要交的？');
  await first(student,'.home-journey-rows');
  await student.getByText('发布验收作业',{exact:true}).first().waitFor();
  await student.getByText('发布验收测验',{exact:true}).first().waitFor();
  await snap(student,'03-learning-tasks');
  await ask(student,'寝室厕所坏了，帮我报修');
  await first(student,'#pilot-repair-form');
  assert.equal(await student.locator('#pilot-device').inputValue(),'其他');
  assert.match(await student.locator('#pilot-location').inputValue(),/512/);
  const repairResponse=student.waitForResponse(r=>r.url().endsWith('/api/repairs')&&r.request().method()==='POST');
  const repairRead=student.waitForResponse(r=>r.url().endsWith('/api/repairs')&&r.request().method()==='GET');
  await student.locator('#pilot-repair-form button[type=submit]').click();
  const repair=await repairResponse;
  assert.equal(repair.status(),201);
  const {id:repairId}=await repair.json();
  await uiSettled(student,[repairRead]);
  await snap(student,'04-repair-submitted');

  const staff=await fresh();
  await login(staff,'demo_repairs');
  await first(staff,'.work-queue-summary a[href="#staff-repair"]');
  assert.equal(await staff.locator('.work-queue-summary a[href="#staff-admin"]').count(),0);
  await snap(staff,'05-repair-workspace');
  await staff.locator('.work-queue-summary a[href="#staff-repair"]').click();
  await staff.locator(`[data-action="pilot-detail"][data-id="${repairId}"]`).first().click();
  await staff.locator('#pilot-transition [name=note]').fill('验收：已受理并安排维修');
  const transition=staff.waitForResponse(r=>r.url().endsWith(`/api/repairs/${repairId}/transitions`));
  await staff.locator('#pilot-transition button[type=submit]').click();
  const updated=await transition;
  assert.equal(updated.status(),200);
  assert.equal((await updated.json()).status,'working');
  const tracking=await ask(student,'我之前提交的厕所维修现在咋样了');
  assert.ok(tracking.plans.some(p=>p.intent==='progress'));
  await first(student,'#home-card');

  const document=await ask(student,'我需要一份英文成绩单，申请实习用');
  assert.ok(document.plans.some(p=>p.intent==='material'));
  await first(student,'#adm-application-form');
  assert.equal(await student.locator('#adm-language').inputValue(),'英文');
  const application=student.waitForResponse(r=>r.url().endsWith('/api/administration/applications')&&r.request().method()==='POST');
  await student.locator('#adm-application-form button[type=submit]').click();
  const submitted=await application;
  assert.equal(submitted.status(),201);
  const {id:applicationId}=await submitted.json();
  await first(student,'#adm-success-title');
  const reviewer=await fresh(800,900);
  await login(reviewer,'demo_materials');
  await first(reviewer,'.work-queue-summary a[href="#staff-admin"]');
  assert.equal(await reviewer.locator('.work-queue-summary a[href="#staff-repair"]').count(),0);
  assert.ok(await reviewer.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2));
  await snap(reviewer,'07-tablet-material-workspace');
  await reviewer.locator('.work-queue-summary a[href="#staff-admin"]').click();
  await reviewer.locator(`[data-action="adm-detail"][data-id="${applicationId}"]`).click();
  await reviewer.locator('#adm-review-note').fill('验收：请补充实习单位');
  const review=reviewer.waitForResponse(r=>r.url().endsWith(`/applications/${applicationId}/reviews`));
  await reviewer.locator('[data-action=adm-review][data-status=returned]').click();
  assert.equal((await review).status(),200);
  const returned=await ask(student,'Could you open my earlier transcript request and show me why it was sent back?');
  assert.ok(returned.plans.some(p=>p.intent==='progress'&&p.fields?.record_id===applicationId));
  await student.locator('.adm-return-note').getByText('验收：请补充实习单位').first().waitFor();
  await snap(student,'08-returned-material');

  const mobile=await fresh(375,812);
  await login(mobile,'demo_student_2');
  assert.equal(await mobile.locator('.home-conversation-turn').count(),0);
  await mobile.locator('[data-ui-language]').click();
  await mobile.locator('[data-ui-language][data-language=en]').waitFor();
  await ask(mobile,'Can you tell me a little about our university?');
  await first(mobile,'.home-conversation-assistant');
  assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2));
  assert.match(await mobile.locator('.home-conversation-assistant').last().innerText(),/University|CCNU/);
  await snap(mobile,'06-mobile-english');
  await mobile.locator('[data-action=unify-clear-dialogue]').click();
  assert.equal(await mobile.locator('.home-conversation-turn').count(),0);
  await mobile.route('**/api/unify/matches',route=>route.abort('failed'));
  const draft='What is my schedule for tomorrow?';
  await mobile.locator('#intent-input').fill(draft);
  await mobile.locator('#intent-form button[type=submit]').click();
  await mobile.getByRole('heading',{name:'Could not organise this request'}).waitFor();
  assert.match(await mobile.locator('#home-card-status').innerText(),/your text.*remain/i);
  assert.ok(await mobile.locator('#home-card-body .result-options').isVisible());
  assert.equal(await mobile.locator('#intent-input').inputValue(),draft);
  assert.deepEqual(bugs,[]);
  console.log('PASS: live local browser conversation, booking review/correction, deadlines, repair, returned material, role queues, mobile English and reset');
}finally{
  for(const context of contexts)await context.close();
  await browser.close();
}
