// Consume source-checked server display metadata. Unknown and manually authored
// wording stays intact; this module never strips text or consults today's record
// to replace a historical receipt.
const value = (row, display, raw) => typeof row?.[display] === 'string' ? row[display] : (row?.[raw] || '');

export function resourceDisplay(row = {}) {
  return {
    id: row.id || '', code: row.code || '', kind: row.kind || '',
    name: value(row, 'display_name', 'name'),
    nameEn: value(row, 'display_name_en', 'name_en'),
    location: value(row, 'display_location', 'location'),
    locationEn: value(row, 'display_location_en', 'location_en'),
  };
}

export function bookingResourceDisplay(row = {}) {
  return {
    id: row.resource_id || '', code: row.resource_code || '', kind: row.resource_kind || '',
    name: value(row, 'resource_display_name', 'resource_name'),
    nameEn: value(row, 'resource_display_name_en', 'resource_name_en'),
    location: value(row, 'resource_display_location', 'resource_location'),
    locationEn: value(row, 'resource_display_location_en', 'resource_location_en'),
  };
}
