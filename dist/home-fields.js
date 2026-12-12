// A semantic read can only update explicitly named fields that have not been
// edited since that read began. Unknown write snapshots never pass through here.
export function homeFieldCanApply(current, plan, edits, since, source, target = source) {
  const value = plan?.fields?.[source];
  if (!(target in current) || plan?.uncertain_fields?.includes(source) || edits[target] > since || value == null) return false;
  // A missing-field profile default cannot replace an existing manual value.
  // An explicit request to reuse the profile is a new instruction, but still
  // cannot beat an edit made after that read began.
  if (plan?.field_sources?.[source] === 'profile' && edits[target] > 0 && !plan?.explicit_profile_fields?.includes(source)) return false;
  return true;
}

export function mergeHomeFields(current, plan, edits = {}, since = Infinity, mapping = {}) {
  const next = {...current};
  for (const [source, value] of Object.entries(plan?.fields || {})) {
    const target = mapping[source] || source;
    if (!homeFieldCanApply(current, plan, edits, since, source, target)) continue;
    next[target] = value;
  }
  return next;
}

export function validProfileContact(profile = {}) {
  const phone = /^1\d{10}$/.test(profile.phone || '') ? profile.phone : '';
  // Displayable profile text is not automatically a valid dorm repair address.
  const raw = String(profile.dorm || '').trim();
  const normalized = raw.replace(/^([南北东西])(?:区)?\s*(\d+)\s*[-－—#]\s*(\d{3,4})$/, '$1区$2栋$3');
  const location = /^(?:[南北东西]区)?\s*\d+\s*(?:栋|幢|号楼|楼)\s*\d{3,4}(?:室|寝室)?$/.test(normalized) ? normalized : '';
  return {phone, location};
}
