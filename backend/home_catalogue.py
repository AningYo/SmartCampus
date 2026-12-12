"""Explicit, versioned synthetic catalogue upgrade; never run by app startup.

Existing identifiers, reservation payloads, receipts and started lessons stay intact.
Unknown old locations are a migration work list, not guessed room assignments.
"""
from contextlib import closing
from datetime import datetime, timedelta, timezone
import json
import os
import re
import sqlite3
from pathlib import Path
from uuid import uuid4, uuid5, NAMESPACE_URL

from fastapi import HTTPException

from .occupancy import conflicts, instant

VERSION = 'home-intelligence-catalogue-v1'
DEMO_CLASSES = ('DEMO-2026-CS-1', 'DEMO-2026-CS-2')


def definitions():
    """59 synthetic resources; room codes are readable identifiers, not DB IDs."""
    rows = []
    for floor in (1, 2):
        for number in range(1, 25):
            code = f'N{floor}{number:02d}'
            rows.append({'id': 'demo-' + code.lower(), 'code': code,
                'name': code + '教室（合成演示）', 'name_en': f'Classroom {code} (synthetic demo)',
                'location': f'演示教学楼{floor}层（合成演示）', 'kind': 'classroom', 'capacity': 40,
                'active': True, 'booking_enabled': True, 'verified': True})
    for number in range(1, 9):
        rows.append({'id': f'demo-nanhu-{number}', 'code': f'NH-{number:02d}',
            'name': f'南湖{number}号场（合成演示）', 'name_en': f'Nanhu court {number} (synthetic demo)',
            'location': '南湖运动区（合成演示）', 'kind': 'badminton', 'capacity': 4,
            'active': True, 'booking_enabled': True, 'verified': True})
    for code in ('N8172', 'N8173', 'N8174'):
        rows.append({'id': 'demo-meeting-' + code.lower(), 'code': code,
            'name': code + '会议室（合成演示）', 'name_en': f'Meeting room {code} (synthetic demo)',
            'location': '演示教学楼8层（合成演示）', 'kind': 'discussion', 'capacity': 8,
            'active': True, 'booking_enabled': True, 'verified': True})
    return rows


def exact_room_code(value):
    """Only an entire, unambiguous approved room code is an old-place mapping."""
    match = re.fullmatch(r'(?:classroom\s*)?(N(?:1|2)(?:0[1-9]|1\d|2[0-4]))(?:\s*教室)?',
                         (value or '').strip(), re.I)
    return match[1].upper() if match else None


def _tables(db):
    return {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}


def _backup(store):
    folder = store.path.parent / '.migration-backups'
    folder.mkdir(exist_ok=True, mode=0o700)
    if os.name != 'nt':
        folder.chmod(0o700)
    path = folder / f'{store.path.stem}-before-{VERSION}-{uuid4().hex}.sqlite3'
    with store.connection() as source, closing(sqlite3.connect(path)) as target:
        if os.name != 'nt':
            path.chmod(0o600)
        source.backup(target)
        if target.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
            raise RuntimeError('Catalogue backup integrity check failed')
    return str(path)


def _future_rows(db, cutoff):
    tables = _tables(db)
    bookings = [dict(row) for row in db.execute(
        "SELECT id,resource_id,start_at,end_at,status FROM bookings WHERE status='confirmed' ORDER BY id")
        if instant(row['start_at']) > instant(cutoff)] if 'bookings' in tables else []
    lessons = [dict(row) for row in db.execute(
        'SELECT id,pattern_id,course_id,room_id,location,start_at,end_at,event_id FROM academic_instances ORDER BY id')
        if instant(row['start_at']) > instant(cutoff)] if 'academic_instances' in tables else []
    return bookings, lessons


def _counts(db, report):
    ids = tuple(report['code_ids'].values())
    query = ','.join('?' for _ in ids)
    report = dict(report)
    report['active_catalogue_count'] = db.execute(f'SELECT COUNT(*) FROM resources WHERE id IN ({query}) AND active=1', ids).fetchone()[0]
    report['bookable_catalogue_count'] = db.execute(f'SELECT COUNT(*) FROM resources WHERE id IN ({query}) AND active=1 AND booking_enabled=1 AND verified=1', ids).fetchone()[0]
    report['external_active_resources'] = [dict(row) for row in db.execute(
        f'SELECT id,code,name FROM resources WHERE id NOT IN ({query}) AND active=1 ORDER BY code', ids)]
    return report


def report_for(resources):
    with resources.store.connection() as db:
        row = db.execute('SELECT details FROM resource_migrations WHERE id=?', (VERSION,)).fetchone()
        return _counts(db, json.loads(row[0])) if row else None


def upgrade(resources, academic=None, *, synthetic_lessons=False):
    """Run explicitly under a writer transaction; a ledger prevents every replay.

    Every successful upgrade has a consistent external SQLite backup. Repeating
    it returns the report and cannot undo later resource or academic edits.
    """
    from .resources import ResourceStore, LEGACY
    expected = definitions()
    cutoff = resources.clock().astimezone(timezone.utc).isoformat(timespec='microseconds').replace('+00:00', 'Z')
    with resources.store.transaction() as db:
        previous = db.execute('SELECT details FROM resource_migrations WHERE id=?', (VERSION,)).fetchone()
        if previous:
            return {**_counts(db, json.loads(previous[0])), 'already_applied': True}
        if academic is None and 'academic_patterns' in _tables(db) and db.execute('SELECT 1 FROM academic_patterns WHERE active=1 LIMIT 1').fetchone():
            raise HTTPException(422, '目录升级必须同时提供课表存储以核验授课占用')
        backup = _backup(resources.store)
        old_seed = json.loads((Path(__file__).parent/'data'/'resources-demo-v1.json').read_text(encoding='utf-8'))
        old_by_id = {item['id']: item for item in old_seed}
        before_bookings, before_lessons = _future_rows(db, cutoff)
        report = {'version': VERSION, 'applied_at': cutoff, 'backup_file': backup,
            'created': [], 'reused': [], 'upgraded_untouched': [], 'preserved_edits': [],
            'archived': [], 'code_ids': {}, 'mapped_patterns': [], 'synthetic_patterns': [],
            'future_bookings_before': before_bookings, 'future_lessons_before': before_lessons,
            'pending': []}
        for item in expected:
            matches = db.execute('SELECT * FROM resources WHERE code=? COLLATE NOCASE', (item['code'],)).fetchall()
            if len(matches) > 1:
                raise HTTPException(409, {'code': 'catalogue_ambiguous_code', 'message': '资源编号存在歧义，未执行目录升级', 'resource_code': item['code']})
            current = matches[0] if matches else None
            if current:
                if current['kind'] != item['kind']:
                    raise HTTPException(409, {'code': 'catalogue_code_conflict', 'message': '资源编号类型冲突，未执行目录升级', 'resource_code': item['code']})
                identifier = current['id']
                report['reused'].append(identifier)
                prior_seed = old_by_id.get(identifier)
                untouched = prior_seed and current['version'] == 1 and all(current[key] == value for key, value in prior_seed.items())
                if untouched and any(current[key] != value for key, value in item.items() if key != 'id'):
                    fields = [key for key in item if key != 'id']
                    db.execute('UPDATE resources SET ' + ','.join(key + '=?' for key in fields) + ',version=version+1 WHERE id=?',
                               (*[item[key] for key in fields], identifier))
                    report['upgraded_untouched'].append(identifier)
                elif any(current[key] != value for key, value in item.items() if key != 'id'):
                    report['preserved_edits'].append({'id': identifier, 'code': item['code']})
            else:
                identifier = item['id']
                if db.execute('SELECT 1 FROM resources WHERE id=?', (identifier,)).fetchone():
                    identifier = 'hi-' + uuid5(NAMESPACE_URL, VERSION + ':' + item['code']).hex[:24]
                    if db.execute('SELECT 1 FROM resources WHERE id=?', (identifier,)).fetchone():
                        raise HTTPException(409, '新目录资源标识被占用，未执行升级')
                ResourceStore._insert_missing(db, {**item, 'id': identifier})
                report['created'].append(identifier)
            report['code_ids'][item['code']] = identifier
        for item in LEGACY:
            old = db.execute('SELECT * FROM resources WHERE id=?', (item['id'],)).fetchone()
            if old and old['active']:
                db.execute('UPDATE resources SET active=0,booking_enabled=0,version=version+1 WHERE id=?', (item['id'],))
                report['archived'].append({'id': item['id'], 'code': old['code'], 'name': old['name']})
        if academic is not None:
            _map_exact_patterns(db, academic, report)
            if synthetic_lessons:
                _seed_lessons(db, academic, report)
        current_ids = set(report['code_ids'].values())
        for row in before_bookings:
            if row['resource_id'] not in current_ids:
                report['pending'].append({'kind': 'booking', 'reason': 'no_exact_resource_mapping', **row})
        after_bookings, after_lessons = _future_rows(db, cutoff)
        report['future_bookings_after'] = after_bookings
        report['future_lessons_after'] = after_lessons
        for row in after_lessons:
            if row['room_id'] not in current_ids:
                report['pending'].append({'kind': 'lesson', 'reason': 'unmapped_location', **row})
        if db.execute('PRAGMA foreign_key_check').fetchall():
            raise RuntimeError('Catalogue upgrade foreign key check failed')
        db.execute('INSERT INTO resource_migrations VALUES (?,?)', (VERSION, json.dumps(report, ensure_ascii=False, sort_keys=True)))
        return {**_counts(db, report), 'already_applied': False}


def _map_exact_patterns(db, academic, report):
    for row in list(db.execute('SELECT * FROM academic_patterns WHERE active=1 ORDER BY id')):
        if row['room_id']:
            continue
        code = exact_room_code(row['location'])
        if code is None:
            continue
        room_id = report['code_ids'][code]
        existing = db.execute('SELECT resource_id FROM resource_mappings WHERE location=?', (row['location'],)).fetchone()
        if existing and existing[0] != room_id:
            report['pending'].append({'kind': 'pattern', 'id': row['id'], 'reason': 'administrator_mapping_preserved'})
            continue
        db.execute('SAVEPOINT exact_room_mapping')
        try:
            db.execute('UPDATE academic_patterns SET room_id=?,version=version+1 WHERE id=?', (room_id, row['id']))
            academic._regenerate(db)
        except HTTPException as error:
            db.execute('ROLLBACK TO exact_room_mapping')
            db.execute('RELEASE exact_room_mapping')
            db.execute('UPDATE resources SET verified=0,version=version+1 WHERE id=?', (room_id,))
            report['pending'].append({'kind': 'pattern', 'id': row['id'], 'resource_id': room_id,
                'reason': 'mapping_conflict', 'conflicts': error.detail.get('conflicts', []) if isinstance(error.detail, dict) else []})
        else:
            db.execute('RELEASE exact_room_mapping')
            report['mapped_patterns'].append({'id': row['id'], 'resource_id': room_id, 'source_location': row['location']})


def _seed_lessons(db, academic, report):
    """Add explicitly synthetic lessons; never relabel unknown imported rooms.

    Each linked demo course gets at most one shared lesson pattern, using a free
    existing period and a real catalogue room. Original imported patterns remain
    visible and unmapped cases are reported. There is no rolling startup seed.
    """
    from .academic import BEIJING
    calendar = db.execute("SELECT * FROM academic_calendar WHERE id='current'").fetchone()
    if not calendar:
        return
    monday = datetime.fromisoformat(calendar['first_monday']).date()
    today = academic.now().astimezone(BEIJING).date()
    current_week = max(1, (today - monday).days // 7 + 1)
    if current_week > calendar['teaching_weeks']:
        report['pending'].append({'kind': 'synthetic_lessons', 'reason': 'existing_calendar_finished'})
        return
    periods = json.loads(calendar['periods_json'])
    courses = list(db.execute("""SELECT DISTINCT l.course_id FROM academic_links l JOIN academic_courses c ON c.id=l.course_id
        JOIN academic_classes cl ON cl.id=l.class_id WHERE l.active=1 AND c.active=1 AND cl.active=1 AND l.class_id IN (?,?) ORDER BY l.course_id""", DEMO_CLASSES))
    rooms = [report['code_ids'][code] for code in sorted(report['code_ids']) if exact_room_code(code)]
    for index, course in enumerate(courses):
        course_id = course['course_id']
        class_ids = [row[0] for row in db.execute('SELECT class_id FROM academic_links WHERE course_id=? AND active=1 AND class_id IN (?,?) ORDER BY class_id', (course_id, *DEMO_CLASSES))]
        pattern_id = 'HI-DEMO-' + uuid5(NAMESPACE_URL, VERSION + ':' + course_id).hex[:20]
        if db.execute('SELECT 1 FROM academic_patterns WHERE id=?', (pattern_id,)).fetchone():
            report['pending'].append({'kind': 'synthetic_lessons', 'id': pattern_id, 'reason': 'existing_pattern_preserved'})
            continue
        allocated = None
        for day_offset in range(7):
            day = today + timedelta(days=day_offset)
            week = (day - monday).days // 7 + 1
            if not 1 <= week <= calendar['teaching_weeks']:
                continue
            for period in periods:
                first_start = datetime.fromisoformat(day.isoformat() + 'T' + period['start']).replace(tzinfo=BEIJING)
                if first_start <= academic.now():
                    continue
                proposed = []
                for future_week in range(week, calendar['teaching_weeks'] + 1):
                    date = monday + timedelta(weeks=future_week - 1, days=day.weekday())
                    start = datetime.fromisoformat(date.isoformat() + 'T' + period['start']).replace(tzinfo=BEIJING)
                    end = datetime.fromisoformat(date.isoformat() + 'T' + period['end']).replace(tzinfo=BEIJING)
                    if start <= academic.now():
                        continue
                    proposed.append((start.astimezone(timezone.utc).isoformat().replace('+00:00', 'Z'), end.astimezone(timezone.utc).isoformat().replace('+00:00', 'Z')))
                if not proposed:
                    continue
                class_occupied = False
                for clid in class_ids:
                    for existing in db.execute('SELECT start_at,end_at FROM academic_instances WHERE class_id=?', (clid,)):
                        if any(instant(existing['start_at']) < instant(end) and instant(start) < instant(existing['end_at']) for start, end in proposed):
                            class_occupied = True
                            break
                    if class_occupied:
                        break
                if class_occupied:
                    continue
                for room_id in rooms[index:] + rooms[:index]:
                    room = db.execute('SELECT * FROM resources WHERE id=?', (room_id,)).fetchone()
                    if not all(room[key] for key in ('active', 'booking_enabled', 'verified')):
                        continue
                    if any(conflicts(db, room_id, start, end) for start, end in proposed):
                        continue
                    db.execute('SAVEPOINT synthetic_lesson')
                    try:
                        source = json.dumps({'origin': 'synthetic_home_catalogue_lesson', 'catalogue_version': VERSION,
                            'synthetic_demo': True, 'not_official_school_schedule': True}, ensure_ascii=False)
                        db.execute('''INSERT INTO academic_patterns (id,course_id,weekday,period_start,period_end,weeks_start,weeks_end,
                            odd_weeks_only,tutorial_group,location,teacher,source_json,active,version,even_weeks_only,room_id)
                            VALUES (?,?,?,?,?,?,?,0,NULL,?,'合成演示',?,1,1,0,?)''',
                            (pattern_id, course_id, day.weekday()+1, period['period'], period['period'], week,
                             calendar['teaching_weeks'], room['name'], source, room_id))
                        for clid in class_ids:
                            db.execute('INSERT INTO academic_class_patterns VALUES (?,?,1)', (clid, pattern_id))
                        academic._regenerate(db)
                    except HTTPException:
                        db.execute('ROLLBACK TO synthetic_lesson');db.execute('RELEASE synthetic_lesson')
                        continue
                    else:
                        db.execute('RELEASE synthetic_lesson')
                        allocated = {'id': pattern_id, 'course_id': course_id, 'class_ids': class_ids,
                            'resource_id': room_id, 'weekday': day.weekday()+1, 'period': period['period'],
                            'source': 'explicit_synthetic_demo'}
                        break
                if allocated:
                    break
            if allocated:
                break
        if allocated:
            report['synthetic_patterns'].append(allocated)
        else:
            report['pending'].append({'kind': 'synthetic_lessons', 'course_id': course_id, 'reason': 'no_conflict_free_period'})
