"""Bounded, owner-grounded model context. Never a write capability or raw transcript."""
from datetime import datetime
import json

from fastapi import HTTPException

from .campus_dialogue import safe_user_text as private_text
from .home_fields import valid_profile_contacts
from .unify import resource_catalogue


def _instant(value):
    try:
        parsed = datetime.fromisoformat(str(value).replace('Z', '+00:00'))
        return parsed.isoformat() if parsed.tzinfo is not None else None
    except (ValueError, TypeError):
        return None


def model_context(context, actor, queries, profile=None):
    """Only the authenticated actor's accessible object labels are forwarded.

    Client object IDs are looked up again. Contacts and answers are represented
    only by presence/source, never by their value, including in edit history.
    """
    if context is None:
        return {'profile_available': {key: bool(value) for key, value in valid_profile_contacts(profile).items()}}
    fields, result = context.fields, {'active_intent': context.intent, 'action': context.action}
    public = {}
    if context.intent == 'booking':
        rows = resource_catalogue(queries)
        resource = next((row for row in rows if row['id'] == fields.get('resource_id')), None)
        if resource:
            public['resource'] = {key: resource.get(key) for key in ('code', 'name', 'name_en', 'kind', 'capacity')}
            public['resource'] = {key:private_text(value)[:120] if isinstance(value,str) else value for key,value in public['resource'].items()}
        if fields.get('resource_kind') in ('classroom', 'badminton', 'discussion'):
            public['resource_kind'] = fields['resource_kind']
        try:
            day = datetime.strptime(fields.get('date') or '', '%Y-%m-%d').date()
            public['date'] = day.isoformat()
        except (ValueError, TypeError):
            pass
        for key in ('start_at', 'requested_start_at'):
            if _instant(fields.get(key)):
                public[key] = _instant(fields[key])
        if fields.get('day_part') in ('morning', 'afternoon', 'evening'):
            public['day_part'] = fields['day_part']
        for key in ('floor', 'capacity'):
            if str(fields.get(key) or '').isdigit():
                public[key] = fields[key]
        goal=getattr(context,'booking_goal',None)
        if goal:
            public['goal']={key:value for key,value in goal.model_dump(exclude_none=True).items() if key in ('resource_kind','day_parts','floor','capacity')}
            try:
                public['goal']['date']=datetime.strptime(goal.date or '', '%Y-%m-%d').date().isoformat()
            except ValueError: pass
            for key in ('start_at','after_start_at','before_start_at'):
                if _instant(getattr(goal,key,None)): public['goal'][key]=_instant(getattr(goal,key))
            public['goal']['exclude_start_ats']=[_instant(value) for value in goal.exclude_start_ats if _instant(value)]
            excluded=set(goal.exclude_resource_ids)
            public['goal']['excluded_resources']=[{key:private_text(str(row[key]))[:120] for key in ('code','name') if row.get(key)} for row in rows if row['id'] in excluded]
    elif context.intent == 'learning':
        for field, method in (('course_id', 'get_course'), ('assignment_id', 'get_assignment')):
            if not fields.get(field):
                continue
            try:
                row = getattr(queries.learning, method)(fields[field], actor['account_id'])
                public['course' if field == 'course_id' else 'assignment'] = {
                    key: private_text(str(row[key]))[:120] for key in ('name', 'code', 'title', 'course_name') if row.get(key)}
            except HTTPException:
                continue
        public['has_answer'] = bool(fields.get('answer'))
    elif context.intent == 'repair':
        if fields.get('device') in ('空调', '照明', '水电', '网络', '其他'):
            public['device'] = fields['device']
        if fields.get('description'):
            public['description'] = private_text(fields['description'])[:160]
    elif context.intent == 'material':
        for key, allowed in (('service', ('enrollment', 'transcript', 'status')), ('language', ('中文', '英文'))):
            if fields.get(key) in allowed:
                public[key] = fields[key]
        if fields.get('purpose'):
            public['purpose'] = private_text(fields['purpose'])[:100]
    elif context.intent == 'assessment' and getattr(queries, 'assessments', None):
        rows = queries.assessments.list_for(actor)['assessments']
        row = next((item for item in rows if item['id'] == fields.get('assessment_id')), None)
        if row:
            public['assessment'] = {key: private_text(str(row[key]))[:120] for key in ('title', 'course_name') if row.get(key)}
    sources = getattr(context, 'field_sources', {})
    result['confirmed_fields'] = public
    result['contact_presence'] = {key: bool(fields.get(key)) for key in ('phone', 'location')}
    result['field_sources'] = {key: value for key, value in sources.items() if key in fields}
    result['profile_available'] = {key: bool(value) for key, value in valid_profile_contacts(profile).items()}
    result['changes'] = [item.model_dump() for item in getattr(context, 'history', [])][-4:]
    # Even long catalogue labels and a maximal client history stay bounded.
    if len(json.dumps(result, ensure_ascii=False).encode()) > 4096:
        result.pop('changes', None)
        result['confirmed_fields'].pop('description', None)
        result['confirmed_fields'].pop('purpose', None)
    return result
