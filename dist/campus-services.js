import {t,copy,copyAttrs,copyBinding,dateCopy,formatDate,translateError,entityCopy,entityName} from './i18n.js';
import {copyId as studentCopyId} from './locales/student.js';
import { escapeHTML as esc, icon, ai, button as baseButton } from './components.js';

export const campusDirectory=Object.freeze([
  {title:t("student.campus_services.spaces_and_venues"),description:t("student.campus_services.find_a_badminton_court_or_discussion_room_and_choose_an_available_time"),route:'booking',icon:'users',action:t("student.campus_services.book_a_space")},
  {title:t("student.campus_services.documents_and_certificates"),description:t("student.campus_services.request_enrolment_transcript_or_student_status_documents_after_checking_your_purpose"),route:'materials',icon:'file',action:t("student.campus_services.apply_for_documents")},
  {title:t("student.campus_services.room_repairs"),description:t("student.campus_services.describe_a_dormitory_fault_check_the_details_submit_and_follow_its_progress"),route:'repair',icon:'tool',action:t("student.campus_services.report_a_fault")}
]);
export const serviceBreadcrumb=title=>`<nav class="campus-breadcrumb" ${copyAttrs("aria-label","student.campus_services.breadcrumb")}><a href="#admin">${copy("student.campus_services.campus_services")}</a>${icon('chevron')}<span aria-current="page">${systemHTML(title)}</span><a class="text-link campus-return" href="#admin">${icon('back')}${copy("student.campus_services.back_to_campus_services")}</a></nav>`;
export function materialsPageHTML({heading,services,form=''}) {
  // Keep exactly the existing material form/actions and result host, on its
  // own sibling route. The directory does not own any business controls.
  return serviceBreadcrumb(t("student.campus_services.documents_and_certificates"))+campusServicesHTML({heading,services,form,live:true,directory:false});
}

// Presentation only: preserve material actions, the result target and forms.
export function campusServicesHTML({heading,services,form='',bookingEnabled=false,live=false,directory=live}) {
  if(directory)return `<div class="campus-services-shell campus-directory">${heading}<div class="campus-directory-grid">${campusDirectory.map(s=>`<section class="surface campus-directory-card"><span class="service-icon">${icon(s.icon)}</span><h2>${systemHTML(s.title)}</h2><p>${systemHTML(s.description)}</p><a class="btn secondary" href="#${s.route}">${systemHTML(s.action)} ${icon('arrow')}</a></section>`).join('')}</div></div>`;
  const spaces=bookingEnabled?`<section class="campus-section" aria-labelledby="campus-spaces-title"><div class="campus-section-heading"><span class="service-icon">${icon('users')}</span><div><h2 id="campus-spaces-title">${copy("student.campus_services.spaces_and_venues")}</h2><p>${copy("student.campus_services.make_time_for_sport_and_discussion")}</p></div></div><article class="surface campus-service-row"><div><h3>${copy("student.campus_services.space_booking")}</h3><p>${copy("student.campus_services.badminton_courts_discussion_rooms")}</p></div><a class="btn secondary" href="#booking">${copy("student.campus_services.book_a_space")} ${icon('arrow')}</a></article></section>`:'';
  return `<div class="campus-services-shell">${heading}<div class="campus-sections">${spaces}<section class="campus-section" aria-labelledby="campus-materials-title"><div class="campus-section-heading"><span class="service-icon">${icon('file')}</span><div><h2 id="campus-materials-title">${copy("student.campus_services.documents_and_certificates")}</h2><p>${copy("student.campus_services.choose_a_document_or_describe_your_purpose_to_find_one")}</p></div></div><form class="surface admin-command campus-material-query" id="admin-query"><div class="campus-query-heading">${ai(copy("student.campus_services.document_matching"))}<span>${copy("student.campus_services.matches_only_the_three_document_types_below")}</span></div><div class="campus-query-controls"><input class="input" name="query" ${copyAttrs("aria-label","student.campus_services.describe_the_document_or_its_purpose")} ${copyAttrs("placeholder","student.administration.for_example_i_need_an_enrolment_certificate_for_my_internship")} required maxlength="500"><button class="btn secondary" type="submit">${copy("student.administration.find_documents")} ${icon('arrow')}</button></div></form><div class="result" id="admin-result" aria-live="polite">${form}</div><div class="campus-material-services surface">${services.map(s=>`<article class="campus-service-row"><div><h3>${entityCopy(s.id,"name",s.name)}</h3><p>${entityCopy(s.id,"description",s.description)}</p></div>${button(t("student.administration.apply"),live?'adm-choose':'service','secondary',`data-id="${esc(s.id)}"`)}</article>`).join('')}</div><p class="campus-material-note">${icon('info')}<span>${systemHTML(live?t("student.campus_services.applications_are_stored_in_this_demonstration_and_reviewed_by_staff_no_official_school_d"):t("student.campus_services.this_demonstration_uses_staff_review_and_does_not_issue_official_school_documents"))}</span></p></section></div></div>`;
}

const systemHTML=value=>{const id=studentCopyId(value);return id?copy(id):esc(value);};
const systemAttr=(attribute,value)=>{const id=studentCopyId(value);return id?copyAttrs(attribute,id):`${attribute}="${esc(value)}"`;};

const button=(label,action,classes="secondary",attrs="")=>baseButton(systemHTML(label),action,classes,attrs);

const rawHTML=value=>`<span data-i18n-preserve>${esc(value)}</span>`;

function setSystem(node,value){if(!node)return;node.textContent=String(value??"");node.innerHTML=systemHTML(value);}
