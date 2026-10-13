// A semantic read can only update explicitly named fields that have not been
// edited since that read began. Unknown write snapshots never pass through here.
export function mergeHomeFields(current, plan, edits = {}, since = Infinity, mapping = {}) {
  const next = {...current};
  const uncertain = new Set(plan?.uncertain_fields || []);
  for (const [source, value] of Object.entries(plan?.fields || {})) {
    const target = mapping[source] || source;
    if (!(target in next) || uncertain.has(source) || edits[target] > since || value == null) continue;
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
