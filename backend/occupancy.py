"""One transaction-local half-open occupancy rule for rooms, lessons and bookings."""
from datetime import datetime, timezone
from fastapi import HTTPException


def instant(value):
    return datetime.fromisoformat(value.replace('Z', '+00:00')).astimezone(timezone.utc)


def conflicts(db, resource_id, start_at, end_at, *, exclude_future_lessons=False, cutoff=None,
              exclude_event=None, exclude_maintenance=None):
    start, end = instant(start_at), instant(end_at)
    tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    found = []
    if 'bookings' in tables:
        for row in db.execute("SELECT id,start_at,end_at FROM bookings WHERE resource_id=? AND status='confirmed'", (resource_id,)):
            if instant(row['start_at']) < end and start < instant(row['end_at']):
                found.append({'kind': 'booking', 'id': row['id'], 'resource_id': resource_id,
                              'start_at': row['start_at'], 'end_at': row['end_at']})
    if 'academic_instances' in tables and 'room_id' in {r['name'] for r in db.execute('PRAGMA table_info(academic_instances)')}:
        seen = set()
        for row in db.execute('SELECT * FROM academic_instances WHERE room_id=?', (resource_id,)):
            if exclude_future_lessons and instant(row['start_at']) > instant(cutoff):
                continue
            event = row['event_id'] or row['id']
            if event == exclude_event or event in seen:
                continue
            seen.add(event)
            if instant(row['start_at']) < end and start < instant(row['end_at']):
                found.append({'kind': 'lesson', 'id': event, 'course_id': row['course_id'],
                              'resource_id': resource_id, 'start_at': row['start_at'], 'end_at': row['end_at']})
    if 'resource_maintenance' in tables:
        for row in db.execute('SELECT * FROM resource_maintenance WHERE resource_id=? AND active=1', (resource_id,)):
            if row['id'] == exclude_maintenance:
                continue
            if instant(row['start_at']) < end and start < instant(row['end_at']):
                found.append({'kind': 'maintenance', 'id': row['id'], 'resource_id': resource_id,
                              'start_at': row['start_at'], 'end_at': row['end_at'], 'reason': row['reason']})
    return found


def require_free(db, resource_id, start_at, end_at, **kwargs):
    found = conflicts(db, resource_id, start_at, end_at, **kwargs)
    if found:
        raise HTTPException(409, {'code': 'resource_occupied', 'message': '该资源时间冲突，请选择其它安排', 'conflicts': found})
