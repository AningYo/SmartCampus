import {t,copy,copyAttrs,copyBinding,dateCopy,formatDate,translateError,entityCopy,entityName} from './i18n.js';
import {copyId as studentCopyId} from './locales/student.js';
import { pilotRequest } from './repair-api.js';
import { mergeHomeFields, homeFieldCanApply, validProfileContact } from './home-fields.js';
import { serviceIllustration } from './service-illustrations.js';
import { escapeHTML as esc, icon, aiIdentity, button as baseButton, statusBadge as baseStatusBadge, emptyState as baseEmptyState } from './components.js';

const labels = { pending:t("student.repair_pilot.pending"), working:t("student.repair_pilot.in_repair"), done:t("student.repair_pilot.completed") };
const devices = ['空调','照明','水电','网络','其他'];
const stamp = value => formatDate(value,"datetime");
const act = (label, action, kind = 'secondary', attrs = '') => button(label, action, kind, `type="button" ${attrs}`);

export function createRepairPilot({ render, notify, openDialog, closeDialog, student, navigate = () => {}, request = pilotRequest, root = globalThis.document, currentView = () => globalThis.location?.hash || '#repair', onIdentity = () => {}, onHomeUpdate = () => render(false), onHomeChange = () => {}, makeRequestId = () => crypto.randomUUID() }) {
  localizeValidation(root,'#pilot-describe,#pilot-repair-form,#pilot-transition');
  let identity = null, records = [], phase = 'describe', description = '', confirmed = null, requestId = null;
  let busy = false, loading = true, error = '', listError = '', draftOwner = null, created = null;
  let writing = false, operationVersion = 0;
  let refreshVersion = 0, statusFilter = 'all', search = '', fieldErrors = [];
  let fieldRevision = 0, fieldEdits = {}, fieldSources = {}, homePlan = null;
  const normalDraft = () => ({device:'',description:'',...validProfileContact(identity?.profile)});
  let draft = normalDraft();
  let hints = {}, originalText = '', originalContext = false, formDescriptionEdited = false;
  let revision = 0, parsePending = false, parseNotice = '', parseTicket = 0;
  let atHome = false, homeText = '', incomingText = '', homeVersion = 0;
  let detailTicket = 0;
  let detailNote = '', detailNoteId = '';
  const cancelDetail = () => { detailTicket++; };
  function invalidateParse() { revision++; }
  function cancelParse() { invalidateParse(); parseTicket++; parsePending = false; parseNotice = ''; }
  // Leaving and returning to the same route must also invalidate an in-flight result.
  globalThis.addEventListener?.('hashchange', () => { invalidateParse(); cancelDetail(); });
  root.getElementById?.('dialog')?.addEventListener?.('close', cancelDetail);
  function edited(name) {
    fieldEdits[name] = ++fieldRevision; fieldSources[name] = 'manual';
    invalidateParse();
    delete hints[name];
    const node = root.getElementById('pilot-hint-' + name);
    if (node) node.textContent = '';
    if (parsePending) { parseNotice = t("student.repair_pilot.the_description_changed_choose_next_again"); const notice = root.getElementById('pilot-parse-notice'); if (notice) setSystem(notice,parseNotice); }
  }
  const values = form => Object.fromEntries([...new FormData(form)].map(([k,v]) => [k,String(v).trim()]));
  const disabled = () => busy ? 'disabled' : '';
  const alert = text => text ? `<p class="field-message" role="alert">${systemHTML(text)}</p>` : '';
  const focus = id => root.getElementById(id)?.focus({preventScroll:true});
  function update(id) {
    const active = root.activeElement;
    const restore = id || (active?.closest('.m04-shell') ? active.id : null);
    if (atHome) onHomeUpdate(); else render(false); if (restore) focus(restore);
  }
  function markProfileDefaults() { for(const name of ['location','phone']) if(draft[name]&&!fieldSources[name]){fieldSources[name]='profile';hints[name]=t("student.repair_pilot.from_your_contact_profile_for_this_repair_only_please_verify");} }
  function resetDraft() { cancelParse(); draft = normalDraft(); fieldEdits = {}; fieldSources = {}; homePlan = null; hints = {}; markProfileDefaults(); fieldErrors = []; originalText = ''; originalContext = false; formDescriptionEdited = false; description = ''; confirmed = null; requestId = null; created = null; phase = 'describe'; error = ''; }
  function acceptIdentity(next) {
    const previous = identity;
    if (identity?.id !== next.id || identity?.role !== next.role) { invalidateParse(); cancelDetail(); detailNote = ''; detailNoteId = ''; }
    identity = next;
    if (draftOwner && next.id !== draftOwner) { resetDraft(); homeText = ''; incomingText = ''; }
    if (!previous && !description && phase === 'describe') { draft = normalDraft(); markProfileDefaults(); }
    if (next.role === 'student') draftOwner = next.id;
    else { confirmed = null; requestId = null; }
    if (previous?.id !== next.id) records = [];
    identity = next; onIdentity(next);
  }
  function gate(role) {
    if (loading && !identity) return `<div class="surface panel-pad" role="status" aria-busy="true">${copy("student.auth.checking_sign_in")}</div>`;
    if (!identity) return `<div class="surface panel-pad m04-session"><h2>${copy("student.repair_pilot.sign_in_to_report_a_repair")}</h2><p>${copy("student.repair_pilot.sign_in_with_your_smartcampus_account")}</p>${alert(listError)}${act(t("student.profile.go_to_login"),'pilot-view','primary','data-view="login"')}</div>`;
    if (identity.role !== role) return `<div class="surface panel-pad m04-session"><h2>${systemHTML(role === 'staff' ? t("student.repair_pilot.this_is_the_staff_view") : t("student.repair_pilot.this_is_the_student_repair_view"))}</h2><p>${copy(identity.role==='staff'?"student.repair_pilot.staff_view_blocked":"student.repair_pilot.student_view_blocked")}</p>${act(role === 'staff' ? t("student.repair_pilot.back_to_student_repairs") : t("student.repair_pilot.go_to_repair_requests"),'pilot-view','primary',`data-view="${role === 'staff' ? 'repair' : 'staff-repair'}"`)}</div>`;
    return '';
  }
  function openSettings() { navigate('login'); }
  function homeHTML() {
    const pending = incomingText ? `<section class="surface panel-pad"><h3>${copy("student.repair_pilot.existing_repair_details_need_verification")}</h3><p>${rawHTML(incomingText)}</p><div class="result-options">${act(t("student.repair_pilot.continue_current_activity"),'pilot-home-keep')}${act(t("student.repair_pilot.use_new_request"),'pilot-home-replace','secondary',busy || confirmed ? 'disabled' : '')}</div>${confirmed ? `<p>${copy("student.repair_pilot.verify_or_retry_the_original_submission_before_continuing")}</p>` : ''}</section>` : '';
    return `<div class="m04-shell m04-home-card">${pending}${formHTML()}${systemHTML(listError ? alert(t("student.repair_pilot.repair_updates_failed_the_displayed_submission_result_remains_valid")) : '')}</div>`;
  }
  function applyPlan(plan, since = fieldRevision) {
    if (busy || confirmed || !plan || ['out_of_scope','invalid_input'].includes(plan.status)) return false;
    homePlan = plan;
    const previous = draft;
    draft = mergeHomeFields(draft, plan, fieldEdits, since);
    hints = {};
    for (const name of ['device','description','location','phone']) {
      if ((plan.uncertain_fields || []).includes(name)) {
        if (!(fieldEdits[name] > since)) draft[name] = '';
        hints[name] = t("student.repair_pilot.this_field_contains_negation_ambiguity_or_conflicting_information_enter_an_explicit_valu");
      } else if (homeFieldCanApply(previous,plan,fieldEdits,since,name)) fieldSources[name] = plan.field_sources?.[name] || 'text';
      else if (!draft[name] && name in validProfileContact(identity?.profile)) {
        draft[name] = validProfileContact(identity?.profile)[name];
        if (draft[name]) fieldSources[name] = 'profile';
      }
    }
    for (const name of ['location','phone']) if (fieldSources[name] === 'profile') hints[name] = t("student.repair_pilot.from_your_contact_profile_for_this_repair_only_please_verify");
    originalContext = true; phase = 'form'; error = ''; fieldErrors = []; update(); return true;
  }
  async function openHome({text = '',id,mode,plan,editVersion} = {}) {
    atHome = true; const token = ++homeVersion;
    await refresh();
    if (!atHome || token !== homeVersion || identity?.role !== 'student') return;
    if (id && mode === 'detail') { await detail(id); return; }
    if (plan?.action === 'correct') { applyPlan(plan, editVersion); return; }
    text = text.trim();
    if (!text || text === homeText) { update(); return; }
    if (busy || confirmed || (description && phase !== 'success') || phase === 'form') { incomingText = text; update(); return; }
    resetDraft(); homeText = text; description = text; draft.description = text; update();
    originalText = text;
    if (plan) { applyPlan(plan, editVersion); return; }
    await parseOnline();
  }
  function leaveHome() { atHome = false; ++homeVersion; ++refreshVersion; loading = false; cancelParse(); cancelDetail(); incomingText = ''; if(busy&&!writing){++operationVersion;busy=false;} }
  function cancelHomeParsing() {
    if (!atHome) return;
    // A home session read may still be pending before the parser starts.
    ++homeVersion;
    if (!parsePending) return;
    cancelParse(); parseNotice = t("student.repair_pilot.parsing_cancelled_original_text_is_retained_retry_or_fill_in_the_form"); update();
  }
  function describeHTML() {
    return `<form class="surface flow-intro m04-description" id="pilot-describe" aria-busy="${parsePending}"><div class="m04-description-intro"><div class="form-heading"><div>${aiIdentity().replace(/<strong>[^]*?<\/strong>/,`<strong>${copy("student.repair_pilot.assistant")} <span>AI</span></strong>`)}</div><div><h2>${copy("student.repair_pilot.what_needs_repairing")}</h2><p>${copy("student.repair_pilot.describe_the_issue_and_we_will_organise_the_repair_details")}</p></div></div><div class="m04-illustration" aria-hidden="true">${serviceIllustration('repair')}</div></div><label class="field" for="pilot-description"><span>${copy("student.repair_pilot.fault_description")}</span><textarea id="pilot-description" class="input" name="description" required maxlength="500" aria-describedby="pilot-description-help pilot-description-error" ${copyAttrs("placeholder","student.repair_pilot.for_example_the_air_conditioner_in_building_3_room_512_is_not_cooling")}>${esc(description)}</textarea><small id="pilot-description-help">${copy("student.repair_pilot.up_to_500_characters_do_not_include_names_or_contact_details_dormitory_facilities_only")}</small></label><p id="pilot-description-error" class="field-message" role="alert">${systemHTML(error)}</p><p id="pilot-parse-notice" class="m04-parse-status" role="status" aria-live="polite">${systemHTML(parseNotice)}</p><div class="m04-entry-actions"><button class="btn primary" type="submit" ${busy || parsePending ? 'disabled' : ''}>${systemHTML(parsePending ? t("student.repair_pilot.understanding_your_request") : t("student.repair_pilot.next"))}</button>${act(t("student.repair_pilot.fill_in_repair_form"),'pilot-form','ghost m04-manual-entry',disabled())}</div></form>`;
  }
  function formHTML() {
    if (identity?.role !== 'student') return gate('student');
    if (phase === 'success') return `<section class="surface success-card" role="status"><span class="success-mark">${icon('check')}</span><h2 id="pilot-success-title" tabindex="-1">${copy("student.repair_pilot.repair_request_submitted")}</h2><p>${copy("student.repair_pilot.track_progress_in_my_repair_requests")}</p><p class="success-id">${esc(created.id)}</p><p>${statusBadge(created.status,labels)}</p><div class="result-options">${act(t("student.repair_pilot.view_progress"),'pilot-detail','primary',`data-id="${esc(created.id)}"`)}${act(t("student.repair_pilot.continue_repair"),'pilot-new')}</div></section>`;
    if (phase === 'describe') return describeHTML();
    const attrs = name => `aria-describedby="pilot-hint-${name}" ${fieldErrors.includes(name) ? 'aria-invalid="true"' : ''}`;
    const hint = name => `<small id="pilot-hint-${name}" class="field-message">${systemHTML(name === 'description' && studentCopyId(hints[name]) === 'student.repair_pilot.confirm_that_these_details_are_correct' ? '' : hints[name] || '')}</small>`;
    return `<form class="surface" id="pilot-repair-form" aria-busy="${busy}"><div class="form-section"><div class="form-heading"><span class="service-icon">${icon('tool')}</span><div><h2 id="pilot-form-title" tabindex="-1">${copy("student.repair_pilot.review_repair_details")}</h2><p>${copy("student.repair_pilot.review_and_complete_the_details_then_confirm_submission")}</p></div></div>${originalText && originalContext ? `<details class="m04-original"><summary>${copy("student.repair_pilot.original_description")}</summary><p>${rawHTML(originalText)}</p></details>` : ''}<fieldset class="m04-fields" ${busy || confirmed ? 'disabled' : ''}><div class="field-grid"><div class="field"><label for="pilot-device">${copy("student.repair_pilot.faulty_equipment")}</label><select class="input" id="pilot-device" name="device" required ${attrs('device')}><option value="" ${draft.device ? '' : 'selected'} ${copyBinding("student.repair_pilot.choose_equipment_type")}>${t("student.repair_pilot.choose_equipment_type")}</option>${devices.map(v => `<option value="${esc(v)}" ${v === draft.device ? 'selected' : ''} ${copyBinding(studentCopyId(v))}>${esc(t(studentCopyId(v)))}</option>`).join('')}</select>${hint('device')}</div><div class="field"><label for="pilot-location">${copy("student.repair_pilot.room_location")}</label><input class="input" id="pilot-location" name="location" value="${esc(draft.location)}" required maxlength="60" ${attrs('location')}>${hint('location')}</div><div class="field full"><label for="repair-detail">${copy("student.repair_pilot.fault_description")}</label><textarea class="input" id="repair-detail" name="description" required minlength="4" maxlength="500" ${attrs('description')}>${esc(draft.description)}</textarea>${hint('description')}</div><div class="field full"><label for="pilot-phone">${copy("student.profile.phone")}</label><input class="input" id="pilot-phone" name="phone" value="${esc(draft.phone)}" required pattern="1[0-9]{10}" inputmode="tel" maxlength="11" ${attrs('phone')}>${hint('phone')}</div></div></fieldset><p class="field-message" id="pilot-form-error" role="alert">${systemHTML(error)}</p></div><div class="form-foot"><div class="form-buttons">${act(t("student.repair_pilot.back_to_description"),'pilot-describe-mode','ghost',busy || confirmed ? 'disabled' : '')}<button class="btn primary" type="submit" ${disabled()}>${systemHTML(busy ? t("student.repair_pilot.submitting") : confirmed ? t("student.repair_pilot.retry_original_submission") : t("student.repair_pilot.confirm_submission"))}</button></div></div></form>`;
  }
  function toolbar() {
    return `<div class="toolbar"><label class="field m04-filter" for="pilot-filter"><span class="m04-filter-label">${copy("student.repair_pilot.repair_status")}</span><select id="pilot-filter" class="input" name="status"><option value="all" ${copyBinding("student.repair_pilot.all_statuses")}>${t("student.repair_pilot.all_statuses")}</option>${Object.entries(labels).map(([id,label]) => `<option value="${id}" ${id === statusFilter ? 'selected' : ''} ${copyBinding(studentCopyId(label))}>${esc(t(studentCopyId(label)))}</option>`).join('')}</select></label><label class="search-box">${icon('search')}<input id="pilot-search" ${copyAttrs("aria-label","student.repair_pilot.search_repair_requests")} ${copyAttrs("placeholder","student.repair_pilot.search_id_device_or_location")} value="${esc(search)}"></label>${act(loading ? t("student.repair_pilot.refreshing") : t("student.repair_pilot.refresh_repairs"),'pilot-refresh','secondary',loading || busy ? 'disabled' : '')}</div>`;
  }
  function listHTML(staffView = false) {
    if (identity?.role !== (staffView ? 'staff' : 'student')) return '';
    const filtered = records.filter(r => (statusFilter === 'all' || r.status === statusFilter) && `${r.id} ${r.device} ${r.location} ${r.description}`.toLowerCase().includes(search.toLowerCase()));
    return `<div class="m04-list-feedback">${loading ? `<p role="status">${copy("student.repair_pilot.loading_repair_requests")}</p>` : ''}${listError ? `${alert(listError)}<p class="muted">${systemHTML(records.length ? t("student.repair_pilot.the_requests_below_were_loaded_previously_and_may_be_outdated") : t("student.repair_pilot.repair_requests_are_unavailable_restore_the_connection_and_refresh"))}</p>` : ''}</div><div class="surface records" aria-busy="${loading}">${filtered.length ? filtered.map(r => `<button class="record-row" data-action="pilot-detail" data-id="${esc(r.id)}"><span class="service-icon">${icon('tool')}</span><span class="row-copy"><span class="row-title">${systemHTML(r.device)} · ${rawHTML(r.description)}</span><span class="row-subtitle">${rawHTML(r.location)} · ${esc(r.id)}</span></span><span class="record-meta">${statusBadge(r.status,labels)}<time datetime="${esc(r.created_at)}">${dateCopy(r.created_at)}</time></span></button>`).join('') : !loading && !listError ? emptyState('inbox',records.length ? t("student.repair_pilot.no_matching_repair_requests") : staffView ? t("student.repair_pilot.no_repair_requests") : t("student.repair_pilot.no_repair_requests_yet"), records.length ? t("student.repair_pilot.try_another_status_or_search") : staffView ? t("student.repair_pilot.student_submissions_will_appear_here") : t("student.repair_pilot.describe_the_fault_or_fill_in_the_repair_form")) : ''}</div>`;
  }
  function pageHTML(staffView = false) {
    const blocked = gate(staffView ? 'staff' : 'student');
    const steps = `<div class="steps" ${copyAttrs("aria-label","student.repair_pilot.repair_steps")}>${[t("student.repair_pilot.describe_fault"),t("student.repair_pilot.review_details"),t("student.repair_pilot.view_progress")].map((label,i) => `<span class="step ${i === (phase === 'success' ? 2 : phase === 'describe' ? 0 : 1) ? 'current' : ''}"><span>${i+1}</span><span>${systemHTML(label)}</span></span>${i < 2 ? '<span class="step-line"></span>' : ''}`).join('')}</div>`;
    const heading = `<div class="page-heading"><div><span class="eyebrow">${copy(staffView?"student.repair_pilot.staff_workspace":"student.repair_pilot.dormitory_index")}</span><h1>${systemHTML(staffView ? t("student.repair_pilot.repair_requests") : t("student.repair_pilot.let_us_handle_the_fault"))}</h1><p>${systemHTML(staffView ? t("student.repair_pilot.view_pending_work_and_record_each_handling_and_repair_step") : t("student.repair_pilot.describe_the_fault_review_the_details_and_confirm_submission"))}</p></div>${staffView ? `<span class="badge">${copy("student.repair_pilot.local_demo")}</span>` : ''}</div>`;
    if (blocked) return `<div class="m04-shell">${heading}${blocked}</div>`;
    return `<div class="m04-shell">${heading}${staffView ? toolbar() + '<div id="pilot-record-list">' + listHTML(true) + '</div>' : `<div class="flow-layout"><div class="flow-main">${steps}${formHTML()}<section class="m04-my-tickets"><div class="panel-head"><div><h2>${copy("student.repair_pilot.my_repair_requests")}</h2></div></div>${toolbar()}<div id="pilot-record-list">${listHTML()}</div></section></div></div>`}</div>`;
  }
  function progressHTML() {
    const blocked = gate('student');
    return `<section class="m04-shell"><h2>${copy("student.repair_pilot.my_repair_requests_bd1272")}</h2>${blocked || toolbar() + '<div id="pilot-record-list">' + listHTML() + '</div>'}</section>`;
  }
  async function refresh() {
    const version = ++refreshVersion;
    loading = true; update();
    try {
      const session = await request('/api/auth/session');
      if (version !== refreshVersion) return;
      acceptIdentity(session);
      const list = await request('/api/repairs');
      if (version !== refreshVersion) return;
      records = list; listError = '';
    } catch (e) {
      if (version !== refreshVersion) return;
      if (e.status === 401) { invalidateParse(); identity = null; onIdentity(null); records = []; listError = t("student.repair_pilot.your_session_expired_sign_in_again_entered_details_remain"); }
      else listError = t("student.repair_pilot.repair_requests_could_not_load_try_again");
    } finally { if (version === refreshVersion) { loading = false; update(); } }
  }
  function showDetail(r) {
    const allowed = identity?.role === 'staff' || (identity?.role === 'student' && r.student_id === identity.id);
    if (!allowed) throw new Error(t("student.repair_pilot.verify_your_session_then_reopen_the_request"));
    const processing = identity.role === 'staff' && r.status !== 'done';
    const action = processing ? `<form id="pilot-transition" data-id="${esc(r.id)}" data-status="${esc(r.status)}"><div class="field"><label for="pilot-note">${copy("student.repair_pilot.handling_note_required")}</label><textarea class="input" id="pilot-note" name="note" required maxlength="500" aria-describedby="pilot-transition-error" ${copyAttrs("placeholder","student.repair_pilot.describe_this_action_or_the_repair_result")}></textarea></div><p class="field-message" id="pilot-transition-error" role="alert"></p><div class="result-options"><button class="btn primary" type="submit">${systemHTML(r.status === 'pending' ? t("student.repair_pilot.accept_and_start_repair") : t("student.repair_pilot.mark_repair_completed"))}</button>${act(t("student.repair_pilot.refresh_repair_details"),'pilot-detail-refresh','secondary',`data-id="${esc(r.id)}"`)}</div></form>` : '';
    openDialog(`<div class="m04-dialog"><div class="dialog-heading"><div><span class="eyebrow">${copy("student.repair_pilot.repair_requests")}</span><h2 id="dialog-title">${systemHTML(r.device)} · ${rawHTML(r.description.slice(0,26))}</h2></div>${act(icon('close'),'close-dialog','icon-button',`${copyAttrs("aria-label","student.repair_pilot.close_repair_details")}`)}</div><div class="dialog-content"><dl class="detail-meta"><div><dt>${copy("student.repair_pilot.repair_reference")}</dt><dd>${esc(r.id)}</dd></div><div><dt>${copy("student.repair_pilot.current_status")}</dt><dd>${statusBadge(r.status,labels)}</dd></div><div><dt>${copy("student.repair_pilot.room_location")}</dt><dd>${rawHTML(r.location)}</dd></div><div><dt>${copy("student.repair_pilot.demo_phone")}</dt><dd>${rawHTML(r.phone)}</dd></div></dl><p class="detail-description">${rawHTML(r.description)}</p><h3>${copy("student.repair_pilot.handling_history")}</h3><ol class="timeline">${r.history.map(h => `<li><span class="timeline-dot">${icon('check')}</span><strong>${systemHTML(labels[h.to_status])}</strong><p>${h.to_status==='pending'&&h.from_status===null&&h.note===tHistory.confirmed?copy("student.repair_pilot.history.confirmed"):rawHTML(h.note)}</p><time datetime="${esc(h.occurred_at)}">${systemHTML(h.to_status === 'pending' ? t("student.repair_pilot.student_submissions") : t("student.repair_pilot.staff_handling"))} · ${dateCopy(h.occurred_at)}</time></li>`).join('')}</ol>${action}</div><div class="dialog-actions">${act(t("student.repair_pilot.close_details"),'close-dialog')}</div></div>`);
  }
  async function detail(id, {note} = {}) {
    if (id !== detailNoteId) { detailNoteId = id; detailNote = ''; }
    if (note !== undefined) detailNote = note;
    const ticket = ++detailTicket, owner = identity?.id, role = identity?.role;
    const home = atHome, host = homeVersion, view = currentView();
    const current = () => ticket === detailTicket && identity?.id === owner && identity?.role === role
      && atHome === home && currentView() === view && (!home || homeVersion === host);
    const messageHTML = failed => `<div class="m04-dialog"><div class="dialog-heading"><h2 id="dialog-title">${copy("student.repair_pilot.repair_request_details")}</h2>${act(icon('close'),'close-dialog','icon-button',`${copyAttrs("aria-label","student.repair_pilot.close_repair_details")}`)}</div><div class="dialog-content"><p role="${failed ? 'alert' : 'status'}">${systemHTML(failed ? t("student.repair_pilot.repair_details_are_unavailable_try_again") : t("student.repair_pilot.loading_repair_details"))}</p>${detailNote && role === 'staff' ? `<p class="info-note">${copy("student.repair_pilot.unsaved_note")}${esc(detailNote)}</p>` : ''}${failed ? act(t("student.profile.retry_loading"),'pilot-detail','secondary',`data-id="${esc(id)}"`) : ''}</div><div class="dialog-actions">${act(t("student.repair_pilot.close_details"),'close-dialog','ghost')}</div></div>`;
    openDialog(messageHTML(false));
    try {
      const record = await request('/api/repairs/' + encodeURIComponent(id));
      if (!current()) return false;
      showDetail(record);
      const field = root.getElementById('pilot-note');
      if (field && detailNote) field.value = detailNote;
      else if (detailNote && role === 'staff') root.querySelector('.m04-dialog .dialog-content')?.insertAdjacentHTML('beforeend',`<p class="info-note">${copy("student.repair_pilot.unsaved_note")}${esc(detailNote)}</p>`);
      return true;
    } catch (e) {
      if (!current()) return false;
      if (e.status === 401) { identity = null; onIdentity(null); notify(t("student.repair_pilot.your_session_expired_sign_in_again_to_view_repair_requests"),true); return false; }
      openDialog(messageHTML(true)); notify(t("student.repair_pilot.repair_details_are_unavailable_try_again"),true); return false;
    }
  }
  async function parseOnline() {
    if (identity?.role !== 'student' || phase !== 'describe' || parsePending) return;
    const text = description.trim();
    if (!text || [...text].length > 500) { error = text ? t("student.repair_pilot.fault_description_is_limited_to_500_characters") : t("student.repair_pilot.describe_the_fault_first"); update('pilot-description'); return; }
    const version = revision, owner = identity.id, view = currentView(), ticket = ++parseTicket;
    const current = () => revision === version && identity?.id === owner && identity.role === 'student' && phase === 'describe' && currentView() === view;
    parsePending = true; error = ''; parseNotice = t("student.repair_pilot.understanding_your_request"); update('pilot-description');
    try {
      const result = await request('/api/repair-parses',{body:{text,request_version:version}});
      if (!current() || result.request_version !== version) return;
      if (['out_of_scope','invalid_input'].includes(result.status)) {
        error = result.status === 'out_of_scope' ? t("student.repair_pilot.only_dormitory_facility_repairs_are_supported_revise_the_description") : t("student.repair_pilot.add_a_specific_fault_to_use_this_description_for_a_repair");
        parseNotice = ''; return;
      }
      if (!['ready','needs_review'].includes(result.status) || result.origin !== 'online_ai' || (result.device !== null && !devices.includes(result.device)) || !Array.isArray(result.missing_fields) || !Array.isArray(result.uncertain_fields) || [result.description,result.location].some(v => v !== null && typeof v !== 'string')) throw new Error(t("student.repair_pilot.parsing_was_invalid_original_text_remains_fill_in_the_form"));
      const parsed = {device:result.device || '',location:result.location || draft.location,description:result.description || text};
      draft = {...draft,...parsed};
      if (result.contact_fields) {
        for (const name of ['location','phone']) {
          if (result.contact_uncertain?.includes(name)) draft[name] = '';
          else if (result.contact_fields[name]) draft[name] = result.contact_fields[name];
        }
      }
      hints = {};
      for (const name of result.missing_fields) if (['device','location','description'].includes(name)&&!draft[name]) hints[name] = name === 'device' ? t("student.repair_pilot.choose_the_faulty_equipment") : name === 'location' ? t("student.repair_pilot.enter_the_room_location") : t("student.repair_pilot.add_a_specific_fault");
      for (const name of result.uncertain_fields) if (['device','location','description'].includes(name)) hints[name] = t("student.repair_pilot.confirm_that_these_details_are_correct");
      if (!result.description) hints.description = t("student.repair_pilot.your_original_description_remains_review_it_and_add_a_specific_fault");
      if (result.location && /(?:南|北|东|西)\s*[0-9]+\s*[-－—#]\s*[0-9]{3,4}/.test(text)) hints.location = t("student.repair_pilot.the_abbreviated_location_was_parsed_verify_the_complete_room_location");
      for(const name of ['location','phone']) {
        if(result.contact_uncertain?.includes(name)) {draft[name]='';hints[name]=t("student.repair_pilot.this_field_contains_negation_ambiguity_or_conflicting_information_enter_an_explicit_valu");fieldSources[name]='uncertain';}
        else if(result.contact_fields?.[name]||name==='location'&&result.location)fieldSources[name]=result.field_sources?.[name]||'text';
        else if(fieldSources[name]==='profile'&&draft[name])hints[name]=t("student.repair_pilot.from_your_contact_profile_for_this_repair_only_please_verify");
      }
      if (result.uncertain_fields.includes('device')) {
        draft.device = '';
        hints.device = t("student.repair_pilot.one_equipment_type_per_request_choose_the_equipment_for_this_repair");
        hints.description = t("student.repair_pilot.keep_the_fault_description_relevant_to_the_selected_equipment");
      }
      originalText = text; originalContext = result.uncertain_fields.includes('device'); formDescriptionEdited = false; fieldErrors = [];
      parseNotice = ''; invalidateParse(); phase = 'form';
    } catch (e) {
      if (current()) { error = e.status === 401 ? t("student.repair_pilot.your_session_expired_sign_in_again_entered_details_remain") : t("student.repair_pilot.parsing_is_unavailable_original_text_remains_fill_in_the_form_or_choose_next_to_retry"); parseNotice = ''; }
    } finally {
      if (ticket === parseTicket) { parsePending = false; update(phase === 'form' ? (draft.device ? 'pilot-form-title' : 'pilot-device') : undefined); }
    }
  }
  async function perform(work, {renderBusy = true, write = true} = {}) {
    if (busy) return;
    const ticket=++operationVersion;busy = true; writing=write; error = ''; if (renderBusy) update();
    try { await work(); }
    catch (e) {
      if(ticket!==operationVersion)return;
      if (e.status === 401) { invalidateParse(); identity = null; records = []; onIdentity(null); }
      error = studentCopyId(e.message)?e.message:translateError(e);
      notify(error,true);
    } finally { if(ticket===operationVersion){busy = false;writing=false;update();} }
  }
  function fieldError(form, message, names = []) {
    error = message;
    const node = form.querySelector('.field-message'); if (node) setSystem(node,message);
    for (const name of names) {
      const control = form.querySelector(`[name="${name}"]`); control?.setAttribute('aria-invalid','true');
      if (node?.id) control?.setAttribute('aria-describedby',node.id);
    }
    form.querySelector('[aria-invalid="true"]')?.focus();
  }
  root.addEventListener('input', event => {event.target.setCustomValidity?.('');
    const target = event.target;
    if (target.id === 'pilot-description') {
      if (description !== target.value) { hints = {}; fieldErrors = []; originalContext = false; }
      description = target.value; draft.description = target.value; edited('description');
    }
    if (target.closest('#pilot-repair-form') && target.name && !busy && !confirmed) { draft[target.name] = target.value; if (target.name === 'description') formDescriptionEdited = true; edited(target.name); }
    if (target.name) fieldErrors = fieldErrors.filter(name => name !== target.name);
    if (target.id === 'pilot-search') {
      search = target.value;
      const list = root.getElementById('pilot-record-list');
      if (list) list.innerHTML = listHTML(identity?.role === 'staff');
    }
  });
  root.addEventListener('change', event => {
    const target = event.target;
    if (target.closest('#pilot-repair-form') && target.name && !busy && !confirmed) { draft[target.name] = target.value; edited(target.name); }
    if (target.id === 'pilot-filter') { statusFilter = target.value; update('pilot-filter'); }
  });
  root.addEventListener('submit', async event => {
    const form = event.target;
    if (!form.id.startsWith('pilot-')) return;
    event.preventDefault(); if (busy) return;
    if (form.id === 'pilot-describe') {
      description = values(form).description;
      draft.description = description;
      await parseOnline();
    } else if (form.id === 'pilot-repair-form') {
      if (identity?.role !== 'student' || phase !== 'form') return;
      invalidateParse();
      const supplied = values(form);
      if (confirmed && Object.keys(supplied).some(name => supplied[name] !== confirmed[name])) {
        error = t("student.repair_pilot.the_previous_submission_is_unverified_retry_the_original_submission_or_refresh_the_reque"); update('pilot-form-title'); return;
      }
      draft = confirmed ? {...confirmed} : supplied;
      hints = {}; fieldErrors = [];
      if (!devices.includes(draft.device)) { hints.device = t("student.repair_pilot.choose_the_faulty_equipment"); fieldErrors.push('device'); }
      if (!draft.location) { hints.location = t("student.repair_pilot.enter_the_room_location"); fieldErrors.push('location'); }
      if (draft.description.length < 4 || draft.description.length > 500) { hints.description = t("student.repair_pilot.enter_a_specific_fault_using_4_500_characters"); fieldErrors.push('description'); }
      if (!/^1[0-9]{10}$/.test(draft.phone)) { hints.phone = t("student.repair_pilot.enter_a_valid_11_digit_mobile_number"); fieldErrors.push('phone'); }
      if (fieldErrors.length) { error = t("student.repair_pilot.review_the_marked_fields"); update(fieldErrors[0] === 'description' ? 'repair-detail' : 'pilot-' + fieldErrors[0]); return; }
      // An unknown outcome must retry the same immutable snapshot, never silently create a new key.
      if (confirmed && Object.keys(confirmed).some(name => confirmed[name] !== draft[name])) {
        error = t("student.repair_pilot.the_previous_submission_is_unverified_restore_the_original_details_and_retry_or_refresh_"); update('pilot-form-title'); return;
      }
      confirmed ||= Object.freeze({...draft}); requestId ||= makeRequestId();
      const snapshot = confirmed, key = requestId;
      await perform(async () => {
        try { created = await request('/api/repairs',{body:{...snapshot,request_id:key}}); }
        catch (e) {
          if (e.status === 401) { invalidateParse(); identity = null; records = []; onIdentity(null); }
          if (e.status === 422) {
            confirmed = null; requestId = null; fieldErrors = (e.fields || []).filter(name => ['device','location','description','phone'].includes(name));
            for (const name of fieldErrors) hints[name] = name === 'location' ? t("student.repair_pilot.enter_the_building_and_room_number_e_g_building_3_room_512") : name === 'phone' ? t("student.repair_pilot.enter_a_valid_11_digit_mobile_number") : t("student.repair_pilot.review_these_details");
          }
          throw new Error(e.status === 401 ? t("student.repair_pilot.your_session_expired_sign_in_again_entered_details_remain") : e.status === 409 ? t("student.repair_pilot.submission_conflicts_with_an_existing_record_refresh_to_verify") : e.status === 422 ? t("student.repair_pilot.review_the_marked_fields_before_submitting_again") : t("student.repair_pilot.submission_is_unavailable_the_previous_result_is_unknown_retry_the_original_submission"));
        }
        // Acknowledged creation stays successful even if subsequent reads fail.
        phase = 'success'; confirmed = null; requestId = null;
        records = [created,...records.filter(r => r.id !== created.id)];
        if (atHome) onHomeChange();
        update('pilot-success-title'); notify(t("student.repair_pilot.repair_submitted_you_can_now_track_its_progress"));
        await refresh();
      });
      if (phase === 'form' && fieldErrors.length) focus(fieldErrors[0] === 'description' ? 'repair-detail' : 'pilot-' + fieldErrors[0]);
    } else if (form.id === 'pilot-transition') {
      if (form.dataset.conflict === 'true') return;
      const note = values(form).note;
      if (!note) { fieldError(form,t("student.repair_pilot.enter_a_handling_note"),['note']); return; }
      const submit = form.querySelector('button[type="submit"]'); submit.disabled = true;
      await perform(async () => {
        try {
          await request(`/api/repairs/${encodeURIComponent(form.dataset.id)}/transitions`, {body:{expected_status:form.dataset.status,status:form.dataset.status === 'pending' ? 'working' : 'done',note}});
          closeDialog(); await refresh(); notify(t("student.repair_pilot.repair_status_updated"));
        } catch (e) {
          fieldError(form,e.status === 409 ? t("student.repair_pilot.repair_status_changed_your_note_remains_refresh_and_verify_details_before_handling") : e.message,['note']);
          if (e.status === 409) form.dataset.conflict = 'true'; else submit.disabled = false;
          throw e;
        }
      });
    }
  });
  root.addEventListener('click', async event => {
    if (event.target.closest('[data-action="close-dialog"]')) cancelDetail();
    const control = event.target.closest('[data-action^="pilot-"]');
    if (!control || control.disabled || busy) return;
    const action = control.dataset.action;
    if (confirmed && ['pilot-form','pilot-describe-mode','pilot-new','pilot-home-replace'].includes(action)) return;
    if (action === 'pilot-home-keep') { homeText = incomingText; incomingText = ''; update(); }
    else if (action === 'pilot-home-replace' && !confirmed) { const text = incomingText; incomingText = ''; resetDraft(); homeText = text; description = text; draft.description = text; update(); await parseOnline(); }
    else if (action === 'pilot-view') { closeDialog(); navigate(control.dataset.view); }
    else if (action === 'pilot-form') { cancelParse(); phase = 'form'; error = ''; update('pilot-form-title'); }
    else if (action === 'pilot-describe-mode') { cancelParse(); if (formDescriptionEdited) description = draft.description; phase = 'describe'; error = ''; update('pilot-description'); }
    else if (action === 'pilot-new') { resetDraft(); homeText = ''; incomingText = ''; update('pilot-description'); }
    else if (action === 'pilot-refresh') await perform(refresh,{write:false});
    else if (action === 'pilot-detail') await perform(() => detail(control.dataset.id),{renderBusy:false,write:false});
    else if (action === 'pilot-detail-refresh') await perform(async () => {
      const note = root.getElementById('pilot-note')?.value || '';
      await detail(control.dataset.id,{note});
    },{renderBusy:false,write:false});
  });
  return {
    start: refresh, formHTML, pageHTML, progressHTML, openRecord:detail, openSettings, homeHTML, openHome, leaveHome, cancelHomeParsing, cancelDetail, invalidateDetail: cancelDetail, homeActive: () => atHome,
    applyPlan, hasDraft: () => phase === 'form' || !!description && phase !== 'success',
    homeStatus: () => phase === 'form' && ['device','description','location','phone'].every(name=>!!draft[name]) ? t("student.repair_pilot.details_organised_review_your_profile_and_this_request_then_confirm") : '',
    resetForNew() { if (!busy && !confirmed) { resetDraft(); homeText = ''; } },
    semanticContext: () => ({intent:'repair',action:'create',fields:{...draft},field_sources:{...fieldSources},request_version:fieldRevision}),
    editVersion: () => fieldRevision,
    updateProfile(profile) { if (identity) identity = {...identity,profile}; },
    signOut(forget = false) { ++refreshVersion; cancelParse(); cancelDetail(); detailNote = ''; detailNoteId = ''; identity = null; records = []; loading = false; homeText = ''; incomingText = ''; if (forget) { resetDraft(); draftOwner = null; } },
    setDraft(data) {
      if (busy || confirmed) return;
      cancelParse();
      draft = {...draft,...Object.fromEntries(Object.entries(data).filter(([k,v]) => ['device','location','description'].includes(k) && v !== undefined))};
      description = draft.description; originalText = description; originalContext = false; formDescriptionEdited = false; hints = {}; phase = 'form'; error = '';
    },
    isBusy: () => busy, isWriting: () => busy&&writing, hasPending: () => !!confirmed
  };
}

const systemHTML=value=>{const id=studentCopyId(value);return id?copy(id):esc(value);};
const systemAttr=(attribute,value)=>{const id=studentCopyId(value);return id?copyAttrs(attribute,id):`${attribute}="${esc(value)}"`;};
const button=(label,action,classes='secondary',attrs='')=>{const id=studentCopyId(label);return baseButton(id?copy(id):label,action,classes,attrs);};
const statusBadge=(status,states)=>baseStatusBadge(status,Object.fromEntries(Object.entries(states).map(([key,value])=>[key,systemHTML(value)])));
const emptyState=(symbol,title,text)=>baseEmptyState(symbol,systemHTML(title),systemHTML(text));

const rawHTML=value=>`<span data-i18n-preserve>${esc(value)}</span>`;

function setSystem(node,value){if(!node)return;node.textContent=String(value??"");node.innerHTML=systemHTML(value);}

function localizeValidation(root,selector){
  root.addEventListener('invalid',event=>{const control=event.target;if(!control.closest?.(selector))return;const validity=control.validity||{};control.setCustomValidity?.(t(validity.valueMissing?'student.validation.required':validity.tooShort||validity.tooLong?'student.validation.length':'student.validation.format'));},true);
}

const tHistory={confirmed:"学生确认后提交演示报修"};
