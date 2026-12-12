"""Read-only, live-directory booking suggestions. No model IDs or SQL tools."""
from datetime import datetime, timedelta
import re
from time import perf_counter
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .booking import BEIJING
from .home_fields import PARTS, chinese_hour
from .home_journeys import after_class_course, after_class_requested, after_class_schedule, literal_journey_date


class BookingGoalConstraints(BaseModel):
    """Read-only constraints, not an authorization or a booking write body."""
    model_config=ConfigDict(extra='forbid',strict=True)
    date: str | None = Field(default=None,max_length=10)
    resource_kind: Literal['badminton','discussion','classroom'] | None = None
    resource_id: str | None = Field(default=None,max_length=100)
    start_at: str | None = Field(default=None,max_length=40)
    day_parts: list[Literal['morning','afternoon','evening']] = Field(default_factory=list,max_length=3)
    floor: int | None = Field(default=None,ge=1,le=99)
    capacity: int | None = Field(default=None,ge=1,le=1000)
    after_start_at: str | None = Field(default=None,max_length=40)
    before_start_at: str | None = Field(default=None,max_length=40)
    window_start_minute: int | None = Field(default=None,ge=480,lt=1320)
    window_end_minute: int | None = Field(default=None,gt=480,le=1320)
    after_class: bool = False
    after_class_course: str | None = Field(default=None,min_length=1,max_length=100)
    exclude_resource_ids: list[str] = Field(default_factory=list,max_length=59)
    exclude_start_ats: list[str] = Field(default_factory=list,max_length=14)


def grounded_number(value, evidence, *, maximum=1000):
    """Accept a model's normalized number only when the literal evidence agrees."""
    if not isinstance(value, str) or not value.isdigit():
        return None
    values = []
    for match in re.finditer(r'\d+|[零一二两三四五六七八九十]+', evidence or ''):
        count = int(match[0]) if match[0].isdigit() else chinese_hour(match[0])
        if count is not None:
            values.append(count)
    count = int(value)
    return count if 1 <= count <= maximum and set(values) == {count} else None


def relative_minutes(phrase):
    """Validate a literal relative clock operation, not an inferred duration."""
    match = re.fullmatch(
        r'\s*(?:把)?(?:这档|那档|这个时段|那个时段|时间|这场)?\s*'
        r'(往后推|往后挪|晚|后移|推迟|延后|提前|早)\s*([一二两三四五六七八九十\d]+)\s*(?:个)?小时'
        r'(?:的)?(?:呢|吗)?(?:[，,]\s*(?:场地|场号|场馆)(?:不变|照旧|还是(?:刚才|原来)那个))?\s*',
        phrase or '')
    if match:
        hours = int(match[2]) if match[2].isdigit() else chinese_hour(match[2])
        if hours is not None and 1 <= hours <= 12:
            return hours * (-60 if match[1] in ('提前','早') else 60)
    english = re.fullmatch(r'\s*(?:move\s+)?(an|one|two|\d+)\s+hours?\s+(later|earlier)\s*', phrase or '', re.I)
    if not english:
        command = re.fullmatch(r'\s*move (?:it|this|that|the slot) (back|later|earlier) by (an|one|two|\d+) hours?\s*',phrase or '',re.I)
        if command:
            return relative_minutes(f'{command[2]} hour {"later" if command[1].lower() in ("back","later") else "earlier"}')
    if english:
        hours = {'an':1, 'one':1, 'two':2}.get(english[1].lower(), int(english[1]) if english[1].isdigit() else 0)
        if 1 <= hours <= 12:
            return hours * (60 if english[2].lower() == 'later' else -60)
    return None


def relative_preference(phrase):
    if re.fullmatch(r'(?:稍微)?(?:晚|往后|推迟)(?:一)?点|(?:a (?:bit|little) )?later',phrase or '',re.I): return 'later'
    if re.fullmatch(r'(?:稍微)?(?:早|提前)(?:一)?点|(?:a (?:bit|little) )?earlier',phrase or '',re.I): return 'earlier'
    return None


def resource_floor(row):
    code = str(row.get('code') or '')
    match = re.fullmatch(r'N([1-9])\d{2,3}', code, re.I)
    if match:
        return int(match[1])
    match = re.search(r'(\d+)\s*(?:楼|层)', str(row.get('location') or ''))
    return int(match[1]) if match else None


def _instant(value):
    try:
        parsed=datetime.fromisoformat(str(value).replace('Z','+00:00'))
        return parsed.astimezone(BEIJING) if parsed.tzinfo is not None else None
    except (ValueError,TypeError): return None


def _diverse(rows, limit):
    """Stable useful alternatives: another clock before another identical hour."""
    if not rows: return []
    if limit<=1: return rows[:1]
    selected=[rows[0]]; seen={rows[0]['start_at']}
    for row in rows[1:]:
        if row['start_at'] not in seen:
            selected.append(row); seen.add(row['start_at'])
            if len(selected)>=limit: return selected
    for row in rows[1:]:
        if row not in selected:
            selected.append(row)
            if len(selected)>=limit: break
    return selected[:limit]


def plan_booking_goal(queries, resources, now, *, constraints, field_sources=None, limit=6, actor=None):
    """Bounded facts-only planner shared by natural language and local controls.

    The primary meets every hard constraint. Alternatives to a conflict name the
    constraints they would change; date, type, periods and exclusions never widen.
    A storage/read failure propagates instead of becoming 'no availability'.
    """
    began=perf_counter()
    goal=constraints if isinstance(constraints,BookingGoalConstraints) else BookingGoalConstraints.model_validate(constraints)
    current=now.astimezone(BEIJING)
    data=goal.model_dump(exclude_none=True)
    if not goal.after_class: data.pop('after_class',None)
    data['day_parts']=list(dict.fromkeys(data.get('day_parts',[])))
    metrics={'resources_checked':0,'slots_checked':0,'elapsed_ms':0}
    result={'state':'needs_clarification','constraints':data,'primary':None,'alternatives':[],
            'options':[],'available_hours':[],'time_options':[],'resource_options':[],
            'options_truncated':False,'reason':None,'metrics':metrics}
    def done(state,reason=None):
        result['state'],result['reason']=state,reason
        metrics['elapsed_ms']=round((perf_counter()-began)*1000,3)
        return result
    if not data.get('date'):
        if goal.after_class: return done('needs_clarification','after_class_date_required')
        data['date']=current.date().isoformat()
        result['recommended_date']=True
    try:
        day=datetime.strptime(data['date'],'%Y-%m-%d').date()
    except (ValueError,TypeError): return done('needs_clarification','invalid_date')
    if not current.date()<=day<current.date()+timedelta(days=7):
        return done('needs_clarification','date_window')
    if goal.after_class_course and not goal.after_class:
        return done('needs_clarification','invalid_constraints')
    class_end=None
    if goal.after_class:
        if not actor: return done('needs_clarification','after_class_context_required')
        anchor, related, problem=after_class_schedule(queries,actor,day,goal.after_class_course)
        result['related_schedule']=related
        if problem: return done('needs_clarification',problem)
        result['schedule_anchor']=anchor
        class_end=_instant(anchor['end_at'])
    known={row['id']:row for row in resources}
    exact=known.get(data.get('resource_id'))
    if data.get('resource_id') and not exact: return done('needs_clarification','unknown_resource')
    if not data.get('resource_kind') and exact: data['resource_kind']=exact['kind']
    if not data.get('resource_kind'): return done('needs_clarification','resource_kind_required')
    if exact and exact['kind']!=data['resource_kind']: return done('needs_clarification','resource_kind_conflict')
    requested=_instant(data.get('start_at')) if data.get('start_at') else None
    after=_instant(data.get('after_start_at')) if data.get('after_start_at') else None
    before=_instant(data.get('before_start_at')) if data.get('before_start_at') else None
    lower, upper = goal.window_start_minute, goal.window_end_minute
    if (lower is None) != (upper is None) or (lower is not None and lower >= upper):
        return done('needs_clarification','invalid_constraints')
    def in_window(start):
        minute = start.hour * 60 + start.minute
        return lower is None or lower <= minute and minute + 60 <= upper
    if data.get('after_start_at') and not after: return done('needs_clarification','invalid_relative_time')
    if data.get('before_start_at') and not before: return done('needs_clarification','invalid_relative_time')
    if data.get('start_at'):
        if not requested or requested.date()!=day or requested.minute or requested.second or requested.microsecond or not 8<=requested.hour<=21:
            return done('needs_clarification','invalid_start')
        if not in_window(requested) or (data['day_parts'] and not any(PARTS[part][0]<=requested.hour and requested.hour+1<=PARTS[part][1] for part in data['day_parts'])):
            return done('needs_clarification','time_window_conflict')
    excluded=set(data.get('exclude_resource_ids',[]))
    if excluded-set(known): return done('needs_clarification','unknown_exclusion')
    excluded_times={_instant(value) for value in data.get('exclude_start_ats',[])}
    if None in excluded_times: return done('needs_clarification','invalid_time_exclusion')
    event_reader = getattr(queries,'personal_events',None)
    events = event_reader(actor,day) if actor is not None and callable(event_reader) else []
    busy = [(_instant(e['start_at']),_instant(e['end_at'])) for e in events]
    def personal_conflict(start,end):
        return any(left and right and left < end and start < right for left,right in busy)
    requested_busy = bool(requested and personal_conflict(requested,requested+timedelta(hours=1)))
    requested_before_class_end=bool(requested and class_end and requested<class_end)
    eligible=[row for row in resources if row.get('kind')==data['resource_kind']
              and row.get('active',True) and row.get('booking_enabled',True) and row.get('verified',True)
              and row['id'] not in excluded
              and (not data.get('floor') or resource_floor(row)==data['floor'])
              and (not data.get('capacity') or isinstance(row.get('capacity'),int) and row['capacity']>=data['capacity'])]
    eligible.sort(key=lambda row:str(row.get('code') or row.get('name') or row['id']))
    if not eligible:
        return done('no_availability','no_slots_in_constraints')
    pool=[]
    for resource in eligible:
        available=queries.bookings.slots(resource['id'],data['date'])
        metrics['resources_checked']+=1
        for slot in available.get('slots',[]):
            metrics['slots_checked']+=1
            if not slot.get('available') or slot.get('past'): continue
            start,end=_instant(slot.get('start_at')),_instant(slot.get('end_at'))
            if not start or not end or start.date()!=day or start<=current or start.minute or start.second or start.microsecond or not 8<=start.hour<=21 or end-start!=timedelta(hours=1): continue
            if not in_window(start): continue
            if data['day_parts'] and not any(PARTS[part][0]<=start.hour and end.hour+end.minute/60<=PARTS[part][1] for part in data['day_parts']): continue
            if (after and start<=after) or (before and start>=before) or start in excluded_times: continue
            if (class_end and start<class_end) or personal_conflict(start,end): continue
            row={key:resource.get(key) for key in ('code','name','name_en','kind','location','capacity','display_name','display_name_en','display_location','display_location_en')}
            row.update(resource_id=resource['id'],date=data['date'],start_at=slot['start_at'],end_at=slot['end_at'],source='recommendation')
            row['relaxed_fields']=[key for key,bad in (('resource_id',bool(exact and resource['id']!=exact['id'])),
                ('start_at',bool(requested and start!=requested))) if bad]
            row['field_sources']={key:(field_sources or {}).get(key,'manual') if key in data and data.get(key) is not None else 'recommendation'
                                  for key in ('resource_id','resource_kind','date','start_at')}
            row['field_sources']['end_at']=row['field_sources']['start_at']
            if result.get('recommended_date'): row['field_sources']['date']='recommendation'
            for key in row['relaxed_fields']: row['field_sources'][key]='recommendation'
            if 'start_at' in row['relaxed_fields']: row['field_sources']['end_at']='recommendation'
            pool.append(row)
    def order(row):
        start=_instant(row['start_at'])
        return (len(row['relaxed_fields']),abs((start-requested).total_seconds()) if requested else 0,
                row['start_at'],str(row.get('code') or row['resource_id']))
    pool.sort(key=order)
    seen_hours,seen_resources=set(),set()
    for row in pool:
        if 'resource_id' not in row['relaxed_fields'] and row['start_at'] not in seen_hours:
            result['time_options'].append(row); seen_hours.add(row['start_at'])
        if 'start_at' not in row['relaxed_fields'] and row['resource_id'] not in seen_resources:
            result['resource_options'].append(row); seen_resources.add(row['resource_id'])
    result['time_options'].sort(key=lambda row:row['start_at'])
    feasible=[row for row in pool if not row['relaxed_fields']]
    # <=59 official resources *14 legal slots, never truncate away later hours.
    result['options']=feasible[:826]
    result['options_truncated']=len(feasible)>826
    result['available_hours']=sorted({row['start_at'] for row in feasible})
    result['alternative_hours']=sorted({row['start_at'] for row in pool})
    if feasible:
        selected=_diverse(feasible,max(1,min(limit,12)))
        result['primary']=selected[0]; result['alternatives']=selected[1:]
        return done('proposed')
    if requested_before_class_end:
        result['alternatives']=_diverse(pool,max(1,min(limit,12)))
        return done('conflict','before_class_end')
    if requested_busy:
        result['alternatives']=_diverse(pool,max(1,min(limit,12)))
        return done('conflict','personal_schedule_conflict')
    if pool and (exact or requested):
        result['alternatives']=_diverse(pool,max(1,min(limit,12)))
        return done('conflict','requested_choice_unavailable')
    return done('no_availability','no_slots_in_constraints')


def suggest_slots(queries, resources, now, *, day=None, kind=None, floor=None, capacity=None,
                  minute=None, part=None, exact_resource=None, limit=3):
    """Compatibility facade; suggestions still come from the common planner."""
    from .home_fields import slot_timestamp
    goal={'date':day,'resource_kind':kind,'floor':floor,'capacity':capacity,
          'day_parts':[part] if part in PARTS else []}
    if exact_resource: goal['resource_id']=exact_resource
    if minute is not None and day: goal['start_at']=slot_timestamp(day,minute)
    result=plan_booking_goal(queries,resources,now,constraints=goal,limit=limit)
    return ([result['primary']] if result['primary'] else [])+result['alternatives']


def recommendations_for(plan, raw, fields, uncertain, text, queries, now, resources, context, *, actor=None, context_date=None, window=None, invalid_clock=False):
    """Every valid booking goal is planned, independently of model action labels."""
    if plan['status'] in ('invalid_input','out_of_scope'): return plan
    contextual=context is not None and context.intent=='booking' and raw.action=='correct'
    previous=context.fields if contextual else {}
    previous_sources=context.field_sources if contextual else {}
    stored=getattr(context,'booking_goal',None) if contextual else None
    goal=stored.model_dump(exclude_none=True) if stored else {}
    # A newer explicit form selection can coexist with the last NLP goal. Its
    # source is not authorization, but it is the current unsubmitted constraint.
    for key in ('date','resource_kind','resource_id','start_at'):
        if previous_sources.get(key)=='manual' and previous.get(key): goal[key]=previous[key]
    if previous_sources.get('day_part')=='manual' and previous.get('day_part') in PARTS:
        goal['day_parts']=[previous['day_part']]
    output=plan['fields']; sources=plan['field_sources']
    from .home_fields import clock_fields,local_dates,slot_timestamp
    from .unify import temporal_text
    literal_minute,bad_clock=clock_fields(temporal_text(text),previous)
    new_clock=literal_minute is not None and not bad_clock
    def old_hard(key):
        return previous.get(key) if previous_sources.get(key)!='recommendation' else None
    kind=output.get('resource_kind') or fields.get('resource_kind') or goal.get('resource_kind') or previous.get('resource_kind')
    if kind: goal['resource_kind']=kind
    goal['date']=output.get('date') or goal.get('date') or previous.get('date')
    if after_class_requested(text) or fields.get('after_class')=='true':
        goal['after_class']=True
        date_hint,date_bad=literal_journey_date(text,now.astimezone(BEIJING).date())
        if date_hint and not output.get('date'):
            goal['date']=date_hint
            sources['date']='text'
        if not goal.get('date') and context_date and not date_bad:
            goal['date']=context_date
            sources['date']='server_lookup'
        course, ambiguous=after_class_course(text,queries,actor) if actor else (None,False)
        if ambiguous:
            plan['planning']={'state':'needs_clarification','constraints':goal,'primary':None,
                'alternatives':[],'options':[],'available_hours':[],'reason':'after_class_ambiguous'}
            plan['status']='needs_review'
            return plan
        named = fields.get('course_name')
        if course or named:
            goal['after_class_course']=course or named
    if fields.get('floor'): goal['floor']=int(fields['floor'])
    elif not stored and str(previous.get('floor') or '').isdigit(): goal['floor']=int(previous['floor'])
    if fields.get('capacity'): goal['capacity']=int(fields['capacity'])
    elif not stored and str(previous.get('capacity') or '').isdigit(): goal['capacity']=int(previous['capacity'])
    if output.get('resource_id'): goal['resource_id']=output['resource_id']
    elif fields.get('relative_time') and previous.get('resource_id'):
        goal['resource_id']=previous['resource_id']
    elif not stored and old_hard('resource_id'): goal['resource_id']=old_hard('resource_id')
    exact_start=output.get('requested_start_at') or output.get('start_at')
    if window and not exact_start:
        goal.pop('start_at',None)
    elif exact_start: goal['start_at']=exact_start
    elif not stored and old_hard('requested_start_at'): goal['start_at']=old_hard('requested_start_at')
    elif not stored and old_hard('start_at'): goal['start_at']=old_hard('start_at')
    if new_clock or window or fields.get('relative_time'):
        goal.pop('after_start_at',None); goal.pop('before_start_at',None)
    if output.get('date') and goal.get('start_at'):
        old_start=_instant(goal['start_at'])
        if old_start and old_start.date().isoformat()!=output['date']:
            goal['start_at']=slot_timestamp(output['date'],old_start.hour*60+old_start.minute)
    if output.get('resource_id'): sources['resource_id']='text'
    if contextual and fields.get('floor') or contextual and fields.get('capacity'):
        if not output.get('resource_id'): goal.pop('resource_id',None)
    old_parts=goal.get('day_parts') or ([previous['day_part']] if previous.get('day_part') in PARTS else [])
    new_part=output.get('day_part') or fields.get('day_part')
    if window:
        goal['window_start_minute'],goal['window_end_minute']=window
        if not new_part: old_parts=[]
    elif new_clock or new_part or fields.get('relative_time'):
        goal.pop('window_start_minute',None); goal.pop('window_end_minute',None)
    changed=[]
    if new_part:
        goal['day_parts']=list(dict.fromkeys([*old_parts,new_part])) if fields.get('window_mode')=='extend' else [new_part]
        changed+=['day_part','start_at','end_at']
        # A newly stated period replaces a stale exact recommended clock. An
        # explicit new clock, when present, is still retained and validated.
        if not new_clock and not window and not fields.get('relative_time'):
            goal.pop('start_at',None); output.pop('start_at',None); output.pop('end_at',None); output.pop('requested_start_at',None)
            if fields.get('window_mode')!='extend':
                goal.pop('after_start_at',None); goal.pop('before_start_at',None)
    else: goal['day_parts']=old_parts
    if fields.get('time_preference') in ('later','earlier'):
        prior=previous.get('start_at') or previous.get('requested_start_at')
        if _instant(prior):
            goal['after_start_at' if fields['time_preference']=='later' else 'before_start_at']=prior; goal.pop('start_at',None)
            output.pop('start_at',None); output.pop('end_at',None); output.pop('requested_start_at',None)
            changed+=['start_at','end_at']
        else:
            plan['uncertain_fields']=sorted(set(plan['uncertain_fields'])|{'start_at'})
    # Invalid / unknown explicit constraints are never converted to suggestions.
    blockers=set(plan['uncertain_fields'])-{'resource_id','start_at'}
    if plan.get('resource_ambiguity')=='multiple_explicit': blockers.add('resource_id')
    if 'resource_id' in plan['uncertain_fields'] and not plan.get('resource_candidates') and not goal.get('resource_id'): blockers.add('resource_id')
    if 'start_at' in plan['uncertain_fields'] and not goal.get('start_at') and not window: blockers.add('start_at')
    if invalid_clock:
        blockers.add('start_at')
        goal.pop('start_at',None)
    if fields.get('exclude_resource_name'):
        from .unify import resource_choices
        excluded,_=resource_choices(fields['exclude_resource_name'],resources,fields['exclude_resource_name'])
        if not excluded: blockers.add('exclude_resource_name')
        else: goal['exclude_resource_ids']=list(dict.fromkeys([*goal.get('exclude_resource_ids',[]),*(row['id'] for row in excluded)]))
    if blockers:
        if 'date' in blockers:
            goal.pop('date',None)
        plan['planning']={'state':'needs_clarification','constraints':goal,'primary':None,'alternatives':[],'options':[],'available_hours':[],'reason':'uncertain_constraints','uncertain_fields':sorted(blockers)}
        return plan
    try:
        planning=plan_booking_goal(queries,resources,now,constraints=goal,field_sources={**previous_sources,**sources},actor=actor)
    except ValidationError:
        plan['planning']={'state':'needs_clarification','constraints':{},'primary':None,'alternatives':[],'options':[],
                          'available_hours':[],'time_options':[],'resource_options':[],'reason':'invalid_constraints'}
        plan['status']='needs_review'
        return plan
    plan['planning']=planning
    suggestions=([planning['primary']] if planning['primary'] else [])+planning['alternatives']
    plan['recommendations']=suggestions
    plan['selection_origin']='recommendation' if planning['primary'] and any(planning['primary']['field_sources'].get(key)=='recommendation' for key in ('resource_id','date','start_at')) else 'explicit'
    plan['explicit_changed_fields']=list(dict.fromkeys(changed))
    for key in ('floor','capacity'):
        if goal.get(key) is not None: output[key]=str(goal[key]); sources[key]='text' if fields.get(key) else previous_sources.get(key,'manual')
    if new_part:
        sources['day_part']='text'
        if len(goal.get('day_parts',[]))>1: output['day_part']=''
    if planning['primary']:
        choice=planning['primary']
        for key,value in (('resource_kind',choice['kind']),('resource_id',choice['resource_id']),('date',choice['date']),('start_at',choice['start_at']),('end_at',choice['end_at'])):
            hard=key in planning['constraints'] and planning['constraints'].get(key) is not None
            if key=='end_at': hard=bool(planning['constraints'].get('start_at'))
            inherited_hard=contextual and hard and key not in output and (
                key in ('resource_id','resource_kind') and not fields.get('resource_name') and not fields.get('resource_kind')
                or key=='date' and not fields.get('date_text') and not output.get('date'))
            if inherited_hard: continue
            output[key]=value
            if not hard: sources[key]='recommendation'
            elif key in ('start_at','end_at') and contextual and not new_clock and not fields.get('relative_time'):
                sources[key]=previous_sources.get(key,'manual')
            else: sources[key]=sources.get(key,'text') if sources.get(key)!='recommendation' else 'text'
        if planning.get('recommended_date'): sources['date']='recommendation'
        plan['uncertain_fields']=[key for key in plan['uncertain_fields'] if key not in ('resource_id','start_at')]
        plan['missing_fields']=[key for key in plan['missing_fields'] if not output.get(key)]
        plan['resource_candidates']=[]
        plan['messages']=[message for message in plan['messages'] if message!='请从实际目录选择一个具体场地；没有自动选第一项。']
        plan['status']='needs_review' if any(sources.get(key)=='recommendation' for key in ('resource_id','date','start_at')) else 'ready'
        result={'resource_id':choice['resource_id'],'date':choice['date'],'timezone':'Asia/Shanghai',
                'slots':[{'start_at':row['start_at'],'end_at':row['end_at'],'available':True,'past':False} for row in planning['options'] if row['resource_id']==choice['resource_id']]}
        # Legacy per-resource slots remain usable, but cannot escape the goal's
        # period. available_plans joins each hour with its actual resource.
        allowed=set(planning['available_hours'])
        plan['query_result']={**result,'slots':[slot for slot in result.get('slots',[]) if slot['start_at'] in allowed],
                              'planning':planning,'available_plans':planning['options'],'available_hours':planning['available_hours']}
    elif planning['state'] in ('no_availability','conflict'):
        plan['status']='needs_review'
        plan['query_result']={**(plan.get('query_result') or {}),'kind':'recommendations','planning':planning,'recommendations':suggestions,'available_hours':planning['available_hours']}
    elif planning['state']=='needs_clarification': plan['status']='needs_review'
    return plan
