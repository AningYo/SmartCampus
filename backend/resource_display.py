"""Read-only, source-constrained venue display metadata; raw records stay raw.

Only official resource identity/code/kind and exact official field values qualify.
Administrator-created/changed fields retain their wording, including suffixes.
Historic receipt display uses the snapshot's own values and creation time, never
today's resource name/location. No generic suffix cleaner is exposed.
"""
import json
from functools import lru_cache
from pathlib import Path

from .home_catalogue import VERSION, definitions
from .occupancy import instant


@lru_cache(maxsize=1)
def _official_definitions():
    old = json.loads((Path(__file__).parent / 'data' / 'resources-demo-v1.json').read_text(encoding='utf-8'))
    return tuple(definitions() + old)


def _manual_fields(db, identifier, cutoff=None, snapshot_values=None):
    fields = set()
    for row in db.execute("SELECT before_json,after_json,occurred_at FROM resource_changes WHERE operation='resources' AND object_id=? ORDER BY seq", (identifier,)):
        if cutoff is not None and instant(row['occurred_at']) > instant(cutoff):
            continue
        before = json.loads(row['before_json']) if row['before_json'] else None
        after = json.loads(row['after_json'])
        if before is None:
            fields.update(('name', 'name_en', 'location'))
        else:
            for key in ('name', 'name_en', 'location'):
                if before.get(key) == after.get(key):
                    continue
                # Fixed clocks/coarse legacy timestamps can tie. A snapshot
                # containing the audit's before value cannot originate from
                # this new, different after value. Do not let a later rename
                # retroactively relabel the earlier receipt's source.
                tied_after_snapshot = (cutoff is not None and snapshot_values is not None
                    and instant(row['occurred_at']) == instant(cutoff)
                    and snapshot_values.get(key) == before.get(key)
                    and snapshot_values.get(key) != after.get(key))
                if not tied_after_snapshot:
                    fields.add(key)
    return fields


def _candidates(db, identifier, code, kind):
    known = [row for row in _official_definitions()
             if (row['id'], row['code'], row['kind']) == (identifier, code, kind)]
    if known:
        return known
    # A deterministic ID fallback created by the controlled catalogue migration
    # has an explicit ledger. Merely reusing an administrator-created row does not.
    migration = db.execute('SELECT details FROM resource_migrations WHERE id=?', (VERSION,)).fetchone()
    if migration:
        details = json.loads(migration['details'])
        if identifier in details.get('created', []) and details.get('code_ids', {}).get(code) == identifier:
            return [row for row in _official_definitions() if row['code'] == code and row['kind'] == kind]
    return []


def _clean_fields(candidate):
    # These slices apply only to registry literals after exact value matching.
    name = candidate['name'].removesuffix('（合成演示）')
    english = candidate['name_en'].removesuffix(' (synthetic demo)')
    location = candidate['location'].removesuffix('（合成演示）')
    english_location = {'南湖运动区': 'Nanhu sports area',
                        '演示教学楼1层': 'Teaching building · Floor 1',
                        '演示教学楼2层': 'Teaching building · Floor 2',
                        '演示教学楼8层': 'Teaching building · Floor 8'}.get(location, '')
    return {'name': name, 'name_en': english, 'location': location, 'location_en': english_location}


def resource_display(record, db=None, *, snapshot=False):
    """Return a copy with display fields; never update rows or raw snapshot values.

    Current DTO: display_name, display_name_en, display_location, display_location_en.
    Booking DTO: resource_display_name/_en, resource_display_location/_en.
    A database connection supplies admin-edit provenance. Without it, preserve raw.
    """
    result = dict(record)
    prefix = 'resource_' if snapshot else ''
    identifier = result.get('resource_id') if snapshot else result.get('id')
    code = result.get(prefix + 'code')
    kind = result.get('resource_kind') if snapshot else result.get('kind')
    raw = {key: result.get(prefix + key, '') for key in ('name', 'name_en', 'location', 'location_en')}
    display = dict(raw)
    # Missing receipt creation time cannot establish which admin wording existed.
    cutoff = result.get('created_at') if snapshot else None
    if db is not None and identifier and code and kind and (not snapshot or cutoff):
        try:
            if cutoff is not None:
                if instant(cutoff).tzinfo is None:
                    raise ValueError('Receipt time lacks provenance timezone')
            manual = _manual_fields(db, identifier, cutoff, raw if snapshot else None)
            candidates = _candidates(db, identifier, code, kind)
        except (ValueError, TypeError, KeyError):
            candidates, manual = [], set()
        for key in ('name', 'name_en', 'location'):
            if key in manual:
                continue
            candidate = next((row for row in candidates if raw[key] == row[key]), None)
            if candidate is not None:
                clean = _clean_fields(candidate)
                display[key] = clean[key]
                if key == 'location' and not raw['location_en']:
                    display['location_en'] = clean['location_en']
    for key, value in display.items():
        output = 'resource_display_' + key if snapshot else 'display_' + key
        result[output] = value
    return result
