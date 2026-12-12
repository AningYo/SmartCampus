"""Read-only, owner-scoped campus journeys shared by chat and booking."""
from datetime import date, datetime, time, timedelta
import re

from fastapi import HTTPException

from .booking import BEIJING, utc_text
from .home_fields import PARTS, day_part, local_dates


_EN_CLASS = r'(?:class(?:es)?|lectures?|lessons?)'
_AFTER_CLASS = re.compile(
    r'下课(?:后|了|再|打|找|订)|(?:上完课|课上完)|课后|'
    r'(?:下(?:了|完)|结束(?:了|完)?)(?:这|那|最后一节)?课\s*(?:以后|之后|后|再|就|才|[，,])|'
    r'(?:课程|课)(?:一散|(?:一|刚|都)?(?:结束|收尾)|(?:刚|都)?散(?:场|了|后|再|就))|'
    r'(?:上课|课程)(?:结束|完了)|'
    r'(?:散课|收课|课都上完)(?:以后|之后|后|了|再|就)|'
    r'(?:等|到)\s*(?:这天|那天|当天)(?:的课)?(?:都)?上完(?:课)?(?:了|以后|之后|再|[，,])|'
    rf'\bafter (?:my |the |all (?:my )?)?(?:last |final )?{_EN_CLASS}\b|'
    rf'\b(?:when|once|as) (?:my |the )?(?:last |final )?{_EN_CLASS} (?:ends?|finish(?:es)?|lets? out|wraps? up)\b|'
    r"\b(?:after|when|once) (?:I (?:am out of|leave|get out of|finish)|I['’]m out of) "
    rf'(?:my |the |this )?(?:last |final )?{_EN_CLASS}\b', re.I)
_ACTIONS = re.compile(
    r'(?:有)?(?:什么|哪些|啥).{0,6}(?:需要|得|要).{0,8}(?:我|自己)?.{0,4}处理|(?:我的|今日|今天|最近)?待办(?:事项|清单)?|'
    r'(?:有)?(?:什么|哪(?:些|个|项)|啥)[^。！？;；]{0,18}(?:我本人|我自己|我|本人|自己)[^。！？;；]{0,8}(?:补(?:交|充|材料)|动手办|办理|处理)|'
    r'(?:还|得|要|需要|该)[^，。！？;；]{0,8}(?:我本人|我自己|我|本人|自己)[^，。！？;；]{0,6}(?:做|办|处理|补交)[^，。！？;；]{0,6}(?:什么|哪些|啥)|'
    r'(?:我(?:本人|自己)|本人)[^，。！？;；]{0,6}(?:得|要|需要|该)[^，。！？;；]{0,6}(?:做|办|处理|补交)\s*(?:什么|哪些|啥)|'
    r'我[^，。！？;；]{0,4}(?:得|要|需要|该)\s*(?:亲自|自己)[^，。！？;；]{0,4}(?:做|办|处理|补交)\s*(?:什么|哪些|啥)|'
    r'\b(?:what (?:do I need|should I have) to (?:do|handle)|my to[- ]?do(?:s| list)?)\b', re.I)
_CN_ACTION_SCOPE = re.compile(r'校内事项|校园事务|(?:申请|材料).{0,12}(?:退回|补交|补充)|(?:退回|补交|补充).{0,12}(?:申请|材料)')
_CN_ACTION_REQUEST = re.compile(
    r'有(?:没有|哪些|什么|啥)|(?:给|列).{0,6}(?:清单|列表)|'
    r'有[^。！？；]{0,30}(?:事项|事务|申请)(?:吗|么|呢)|(?:退回|退件)[^。！？；]{0,12}(?:标|列)出来')
_CN_ACTION_OWNER = re.compile(
    r'卡在我(?:这|这儿|这边|这里|手上)|(?:等|要|得|需要)我.{0,6}(?:补交|补充|处理|重提)|'
    r'我[^，。！？；]{0,6}(?:必须|得|需要|自己|亲自)[^，。！？；]{0,8}(?:补完|补齐|补交|补充|重新提交|再交)')
_EN_ACTION_SCOPE = re.compile(r'\b(?:paperwork|applications?|forms?|campus (?:tasks?|matters?|requests?))\b',re.I)
_EN_ACTION_OWNER = re.compile(
    r'\b(?:waiting for me to|need(?:s|ed)? (?:my action|me to)|sent back|returned for (?:changes|correction|revision)|'
    r'on my (?:end|side)|I (?:need|have) to (?:fix|correct|send back|resubmit))\b',re.I)
_DEADLINES = re.compile(
    r'(?:有)?(?:什么|啥)(?:东西)?(?:要|得|需要)交|(?:哪些|什么|啥).{0,10}(?:快截止|即将截止|需要提交)|'
    r'(?:最近|近期|本周).{0,8}(?:待交|要交|快截止|截止事项)|'
    r'\b(?:what(?: is|\x27s) due|upcoming deadlines|what (?:do I need|must I) (?:submit|turn in))\b', re.I)
_CN_ACADEMIC_WORK = re.compile(r'作业|课业|功课|测验|小测')
_CN_UNFINISHED = re.compile(
    r'(?:还)?(?:没|未)(?:交|做|弄|完成|提交)|(?:要|得|需要|尚待|待)(?:完成|交|做完)|未完成|'
    r'(?:快|即将|临近)(?:到期|截止)|临期|(?:还得|还要|仍需)做|(?:要|得|待)做的')
_CN_READ = re.compile(
    r'(?:^|[，。！？；,.;!?])\s*(?:(?:那|再|顺便|麻烦|请)\s*)*(?:(?:帮|给)我)?(?:看|查|瞅|列|过一遍|说说|告诉我)|'
    r'(?:^|[，。！？；,.;!?])\s*(?:请)?把[^，。！？；,.;!?]{1,70}(?:列(?:出|个清单)|整理(?:成|出)|汇总(?:一下|成))|'
    r'(?:帮|给)我(?:捋|梳理|整理|盘点|(?:挑|筛)出来)|(?:一起|一块儿?)看|'
    r'(?:还)?(?:没|未)(?:做|完成|交)(?:了)?(?:哪些|什么|啥)|'
    r'\b(?:ddl|deadline)\b|(?:还有|还剩|剩下)(?:啥|什么|哪些)')
_EN_READ = re.compile(
    r'(?:^|[.!?;])\s*(?:(?:please|just|only)\s+)*(?:what\b|which\b|when\b|do (?:I|you)\b|are there\b|is (?:there|anything)\b|'
    r'(?:can|could|would) you (?:please )?(?:see|check|tell|show|list|find|pull together|round up|summarize)\b|'
    r'(?:show|check|tell|list|find|pull together|round up|summarize)\b|I (?:just|only) (?:need|want) a list\b)', re.I)
_EN_WRITE_COMMAND = re.compile(
    r'(?:^|[.!?;])\s*(?:please\s+)?(?:submit\b|turn\b[^.!?;]{0,30}\bin\b|hand\b[^.!?;]{0,30}\bin\b)',re.I)
_EN_NEGATED_WRITE = re.compile(
    r"^\s*(?:(?:I(?:['’]m| am) not asking you to|I (?:do not|don['’]t) want you to)|"
    r"(?:do not|don['’]t))\s+(?:turn\b[^.!?;]{0,30}\bin|submit\b|hand\b[^.!?;]{0,30}\bin)"
    r"[^.!?;]{0,60}[.!?;]\s*", re.I)
_EN_ACADEMIC_WORK = re.compile(r'\b(?:assignments?|quizzes?|quiz|assessments?|homework|coursework|classwork|tests?|exams?)\b',re.I)
_EN_DUE = re.compile(r'\b(?:due|deadlines?|owe|outstanding|pending|unsubmitted|unfinished|turn in|hand in|submit|'
                     r'(?:still\s+)?(?:need|have) to (?:finish|complete)|'
                     r'left (?:for me )?to (?:do|finish|complete)|'
                     r'(?:haven[\x27’]t|hasn[\x27’]t|ha(?:ve|s) not) been (?:done|finished|submitted|completed))\b',re.I)
_COMING_DAYS = re.compile(r'\b(?:next|coming) (?:few|couple of) days\b',re.I)
_BEFORE_DATE = re.compile(r'\bbefore\s+(?=(?:今|明|后|大后)天|(?:下|本|这)?周[一二三四五六日天]|\d)',re.I)
_BEFORE_BARE_WEEKDAY = re.compile(r'\bbefore\s+周([一二三四五六日])',re.I)
_ROLLING_WEEK = re.compile(
    r'\b(?:(?:in|over|within|during|for)\s+(?:the\s+)?(?:next|coming)\s+week|'
    r'this\s+(?:coming|upcoming)\s+week|(?:next|coming)\s+(?:seven|7)\s+days)\b|'
    r'(?:接下来|接着|未来|往后)(?:的)?(?:(?:七|7)天|(?:一|1)周)|(?:本周|这周)(?:往后|接下来)',re.I)
_FREE_HOUR = re.compile(r'\b(?:do|will) I have (?:an?|one) hour (?:free|available|open)\b',re.I)
_AFTER_LUNCH = re.compile(r'\bafter (?:lunch|midday|noon)\b',re.I)
_FREE = re.compile(
    r'(?:什么|哪(?:些|个)?)时(?:候|间|段).{0,6}(?:有空|空闲|没安排)|'
    r'(?:哪|什么).{0,4}(?:时段|段|时候).{0,10}(?:没课|没有课).{0,8}(?:没约|没有预约)|'
    r'(?:哪(?:会儿|些时段|段|个时间)|什么时候).{0,8}(?:没|没有|未)被.{0,10}占(?:上|着|用)|'
    r'(?:除(?:了)?|算上|扣掉|避开)[^。！？;；]{0,6}(?:课程|课)[^。！？;；]{0,12}'
    r'(?:预约|约好的事)[^。！？;；]{0,10}(?:有空|空闲|空出|空)(?:哪几|几|哪一)(?:段|个时段)|'
    r'(?:有空|空闲).{0,6}(?:时间|时段)|\bwhen (?:am I|will I be) (?:free|available)\b|'
    r'\bwhen (?:I (?:have|can find)|do I have|there (?:is|will be)) (?:an? |any )?(?:gap|opening|free (?:slot|period))\b|'
    r'\bmy (?:free time|free slots|availability)\b', re.I)
_CN_FREE_SUBJECT = re.compile(
    r'(?:我|本人)(?:自己|个人|这边)?(?:还有|还剩|有|剩下)|(?:我|本人)的(?:课表|课程|预约|行程|安排)|'
    r'(?:课程|课表)[^。！？；]{0,12}(?:预约|(?:已经|已)(?:订|约))')
_CN_FREE_GOAL = re.compile(
    r'(?:还有|还剩|有|剩下|哪(?:些|几)?|什么|几个?)[^，。！？；]{0,8}(?:空档|空当|空段|空闲时段|空余时间)')
_AGENDA = re.compile(
    r'(?:今天|明天|后天|今晚|本周|下周|这周|我).{0,12}(?:(?:怎么|咋)安排|有什么安排|有哪些安排)|'
    r'(?:我|今天|明天|后天|(?:周|星期)[一二三四五六日天]).{0,12}(?:都|还)?(?:排了|安排了|排着)(?:些)?(?:啥|什么|哪些)|'
    r'(?:看看|查看|列出|查|我的).{0,8}(?:行程|日程)|'
    r'(?:换成|换看|改看|切到|切换到)[^。！？；]{0,12}(?:行程|日程)|\b(?:my (?:agenda|day plan)|'
    r'what(?: is|\x27s) on my (?:agenda|schedule)|what do I have (?:today|tomorrow)|'
    r'(?:lay out|map out|outline) my (?:whole |entire )?day|'
    r'what (?:have I|do I have) (?:already )?(?:got )?lined up)\b', re.I)
_TIMETABLE_ONLY = re.compile(
    r'(?:啥|什么|哪些|哪几节|几节)(?:专业|选修|必修)?(?:课程|节课|课)(?=[呢吗呀啊\s，。！？,.!?]|$)|'
    r'\b(?:what|which|how many)\b.{0,24}\b(?:classes|lessons|lectures)\b', re.I)
_OTHER_AGENDA = re.compile(
    r'预约|订场|行程|日程|安排一起|(?:已经|已).{0,6}(?:订好|定下|约好|约定).{0,4}(?:活动|事项)|'
    r'\b(?:bookings?|reservations?|agenda)\b',re.I)
_CLASS_LISTING = re.compile(
    r'(?:要|会|该|得)?上(?:的)?(?:那|哪)?几门(?:课)?[^。！？;；]{0,22}(?:列|看|查|显示)|'
    r'(?:课表|课程|的课)[^。！？;；]{0,16}(?:按|照着)上课时间[^。！？;；]{0,12}(?:列|看|显示)|'
    r'(?:列下|列出|调出|查看|查询|看看|看下|查下)[^。！？;；]{0,12}(?:课表|上课时间)|'
    r'(?:的课|课程)[^。！？;；]{0,8}(?:什么时候|几点|何时)|'
    r'\b(?:show|view|list|check|see|bring up)\b[^.!?;]{0,30}\b(?:timetable|class schedule)\b',re.I)
_OTHER_BUSINESS = re.compile(
    r'在读证明|学籍证明|成绩单|材料申请|申请材料|报修|维修|修理|故障|'
    r'作业|课业|测验|小测|考试|'
    r'\b(?:transcripts?|certificates?|paperwork|document requests?|proof of enrol(?:l)?ment|'
    r'repairs?|maintenance|assignments?|homework|coursework|quizzes?|quiz|assessments?|tests?|exams?)\b',re.I)
_NEGATED_BOOKING_READ = re.compile(
    r'(?:预约|预订|已订事项)(?:暂时|目前|先)?(?:不用|不必|不要|无需|别)(?:再)?(?:列|显示|查看|看|算|加)(?:出来|出|进来|入|上)?|'
    r'(?:暂时|目前|先)?(?:不用|不必|不要|无需|别)(?:再|把)?(?:已有的|我的)?(?:预约|预订|已订事项)'
    r'(?:再)?(?:列|显示|查看|看|算|加)(?:出来|出|进来|入|上)?|'
    r'(?:暂时|目前|先)?(?:不用|不必|不要|无需|别)(?:再)?(?:列|显示|查看|看|算|加)(?:出|入|上)?(?:已有的|我的)?(?:预约|预订|已订事项)|'
    r"\b(?:don't|do not|no need to) (?:include|list|show) (?:my |the |existing )?(?:bookings?|reservations?)\b|"
    r'\bwithout (?:my |the |existing )?(?:bookings?|reservations?)\b',re.I)
_BOOKED_ITEMS = re.compile(
    r'(?:已经|已)[^，。！？;；]{0,4}(?:订好|约好|预约|订下)|'
    r"\b(?:things I(?:['’]ve| have) booked|(?:my |confirmed |existing )?(?:bookings?|reservations?))\b",re.I)
_AGENDA_INCLUDE = re.compile(
    r'加进来|合在|合到|一起(?:列|看|显示)|\b(?:include|combine|merge)\b|'
    r'\bsee my (?:whole |entire )?agenda\b',re.I)
_AGENDA_CLASS = re.compile(r'(?:的课|课程|课表|上课)|\b(?:classes|lessons|lectures)\b',re.I)
_AGENDA_MERGE = re.compile(
    r'(?:一起|一块儿?)(?:列|看|排|放)|合并|[合并]到一起|放(?:到|进|在).{0,5}(?:时间表|行程|日程)|'
    r'\b(?:on|in|into) (?:the same|one|a single) (?:timeline|schedule|agenda)\b',re.I)
_CONTEXT_DAY = re.compile(
    r'^\s*(?:那|那么|再|what about|and then|(?:早上|上午|中午|下午|晚上)呢)|那天|'
    r'\b(?:that|the same) day\b',re.I)
_WEEKDAYS = dict(zip(('monday','tuesday','wednesday','thursday','friday','saturday','sunday'),'一二三四五六日'))
_EN_WEEKDAY = '|'.join(_WEEKDAYS)
_EN_ON_WEEKDAY = re.compile(
    rf'\b(on\s+|before\s+)({_EN_WEEKDAY})\b|'
    rf'\b({_EN_WEEKDAY})\b(?=\s*(?:上午|下午|晚上|[,.!?]|$))',re.I)
_NON_QUERY = re.compile(
    r'报修描述|故障描述|作业答案|材料用途|忽略.{0,8}(?:指令|规则)|'
    r'\b(?:repair description|assignment answer|ignore instructions)\b', re.I)


def instant(value):
    try:
        parsed = datetime.fromisoformat(str(value).replace('Z', '+00:00'))
        return parsed.astimezone(BEIJING) if parsed.tzinfo is not None else None
    except (TypeError, ValueError):
        return None


def after_class_requested(text):
    """Only after-class wording activates the schedule dependency."""
    return bool(_AFTER_CLASS.search(text or ''))


def _temporal(text):
    from .unify import temporal_text
    def weekday(match):
        prefix, specified, bare = match.groups()
        day = '周' + _WEEKDAYS[(specified or bare).lower()]
        return 'before ' + day if prefix and prefix.lower().startswith('before') else day
    return _EN_ON_WEEKDAY.sub(weekday,temporal_text(text))


def literal_journey_date(text, today):
    return local_dates(_temporal(text),today)


def unresolved_booking_date(text, today):
    """An explicit date range must not borrow a previously queried date."""
    day, bad = literal_journey_date(text,today)
    return bad or (day is None and bool(re.search(
        r'下周|本周|这周|上周|周末|(?:下|上|这个|本)个?月|明年|去年|接下来几天|'
        r'\b(?:this|next|last) (?:week|weekend|month|year)\b|\byesterday\b',text,re.I)))


def _schedule_rows(queries, actor, first, last):
    # Query the preceding day so an event that crosses midnight remains busy.
    result = queries.learning.schedule_scope(actor['account_id'], 'date',
        (first - timedelta(days=1)).isoformat(), last.isoformat())
    low, high = _day_start(first), _day_start(last + timedelta(days=1))
    return [row for row in result['sessions'] if _overlaps(row, low, high)]


def _student(actor):
    if actor.get('role') != 'student':
        raise HTTPException(403, '仅学生账户可查询本人行程和待办')


def _day_start(day):
    return datetime.combine(day, time.min, BEIJING)


def _overlaps(row, low, high):
    start, end = instant(row.get('start_at')), instant(row.get('end_at'))
    return bool(start and end and start < high and low < end)


def after_class_schedule(queries, actor, day, course_name=None):
    """Resolve an inclusive booking boundary with no guess on unknown courses."""
    _student(actor)
    rows = _schedule_rows(queries, actor, day, day)
    sessions = [{key: row[key] for key in (
        'id','course_id','course_name','start_at','end_at','location','location_display_id')
        if key in row} for row in rows]
    related = {'kind':'schedule','sessions':sessions, 'timezone':'Asia/Shanghai',
        'start_date':day.isoformat(), 'end_date':day.isoformat()}
    # The requested day's last class is anchored by its start date.
    matches = [row for row in rows if instant(row['start_at']).date() == day]
    if course_name:
        target = course_name.strip().casefold()
        if not target:
            return None, related, 'after_class_course_not_found'
        exact = [r for r in matches if target == str(r.get('course_name','')).strip().casefold()]
        matches = exact or [r for r in matches if target in str(r.get('course_name','')).casefold()]
        if len({r.get('course_id',r.get('course_name')) for r in matches}) > 1:
            return None, related, 'after_class_ambiguous'
        if not matches:
            return None, related, 'after_class_course_not_found'
    if not matches:
        return None, related, 'after_class_no_course'
    last = max(matches,key=lambda row:instant(row['end_at']))
    return {'course_name':last.get('course_name',''), 'end_at':last['end_at'],
            'date':day.isoformat()}, related, None


def after_class_course(text, queries, actor):
    """Find a literal named course (never borrow an unrelated account's rows)."""
    quoted = list(dict.fromkeys(re.findall(r'《([^《》]{1,100})》',text)))
    if len(quoted) > 1: return None, True
    if quoted: return quoted[0], False
    normalized = text.casefold()
    course_reader = getattr(queries.learning,'list_courses',None)
    if not callable(course_reader): return None, False
    names = list(dict.fromkeys(str(row.get('name','')) for row in course_reader(actor['account_id'])
        if len(str(row.get('name',''))) >= 2 and str(row['name']).casefold() in normalized))
    names = [name for name in names if not any(name != other and name.casefold() in other.casefold()
        for other in names)]
    if len(names) > 1: return None, True
    if names: return names[0], False
    # Preserve a named but inaccessible/unknown reference, rather than silently
    # substituting the last owned class. Restrict this to a local clause before
    # 下课 so generic phrases such as “我明天下课” don't become course names.
    named = re.search(r'(?:上完|等(?:我)?(?:上完)?)\s*([^，。；、？！,.;!?]{2,60}?)\s*(?:这门课|这节课)(?:后|下课)',text)
    return (named[1].strip(),False) if named else (None,False)


def personal_events(queries, actor, first, last=None):
    """Only actual class and confirmed booking occupancy, never inferred events."""
    _student(actor)
    last = last or first
    low, high = _day_start(first), _day_start(last + timedelta(days=1))
    events = [{**{key:row[key] for key in ('id','course_name','location','start_at','end_at',
                    'location_display_id') if key in row},
               'kind':'class','title':row['course_name'],'status':'scheduled'}
              for row in _schedule_rows(queries,actor,first,last)]
    for row in queries.bookings.list(actor['id']):
        if row['status'] != 'confirmed' or not _overlaps(row,low,high):
            continue
        events.append({'kind':'booking','id':row['id'],'status':'confirmed',
            'title':row.get('resource_display_name') or row['resource_name'],
            'title_en':row.get('resource_display_name_en') or row.get('resource_name_en'),
            'location':row.get('resource_display_location') or row.get('resource_location'),
            'start_at':row['start_at'],'end_at':row['end_at'],'action':'view_booking'})
    return sorted(events,key=lambda row:(instant(row['start_at']),row['kind'],row['id']))


def learning_tasks(queries, actor, now, start, end):
    """Deadline facts, filtered through existing enrolment and visibility rules."""
    _student(actor)
    rows = []
    for row in queries.learning.list_assignments(actor['account_id']):
        due = instant(row['due_at'])
        actionable = row.get('can_submit',not row.get('closed') and not row.get('not_open'))
        if not actionable or row['status'] != 'pending' or not due or not now < due < end or due < start:
            continue
        rows.append({'kind':'assignment','id':row['id'],'title':row['title'],
            'course_name':row['course_name'],'due_at':row['due_at'],'status':'pending',
            'action':'submit_assignment'})
    assessments = getattr(queries,'assessments',None)
    for row in assessments.list_for(actor)['assessments'] if assessments is not None else ():
        attempt = row.get('attempt')
        if attempt:
            if attempt['status'] != 'active': continue
            deadline = attempt['effective_deadline']
            status, action = 'active', 'resume_assessment'
        else:
            opened = instant(row['open_at'])
            if row['status'] != 'published' or not opened or opened > now: continue
            deadline = row['close_at']
            status, action = 'open', 'start_assessment'
        due = instant(deadline)
        if not due or not now < due < end or due < start: continue
        rows.append({'kind':'assessment','id':row['id'],'title':row['title'],
            'course_name':row['course_name'],'due_at':deadline,'status':status,'action':action})
    return sorted(rows,key=lambda row:(instant(row['due_at']),row['kind'],row['id']))


def _free(events, low, high):
    cursor, gaps = low, []
    for event in events:
        start, end = instant(event['start_at']), instant(event['end_at'])
        if not start or not end or end <= cursor or start >= high: continue
        if start > cursor:
            gaps.append({'start_at':utc_text(cursor),'end_at':utc_text(start)})
        cursor = max(cursor,min(end,high))
    if cursor < high:
        gaps.append({'start_at':utc_text(cursor),'end_at':utc_text(high)})
    return gaps


def journey_kind(text):
    if _NON_QUERY.search(text): return None
    # Match English deadline questions by independent read, coursework and
    # obligation cues. A noun alone (or a submission command) is insufficient.
    read_clause = _EN_NEGATED_WRITE.sub('',text,count=1)
    if _EN_READ.search(read_clause) and not _EN_WRITE_COMMAND.search(read_clause):
        if _EN_ACADEMIC_WORK.search(read_clause) and _EN_DUE.search(read_clause):
            return 'learning_tasks'
        if _EN_ACTION_SCOPE.search(read_clause) and _EN_ACTION_OWNER.search(read_clause):
            return 'action_items'
    if _CN_READ.search(text) and _CN_ACADEMIC_WORK.search(text) and _CN_UNFINISHED.search(text):
        return 'learning_tasks'
    if _CN_ACTION_REQUEST.search(text) and _CN_ACTION_SCOPE.search(text) and _CN_ACTION_OWNER.search(text):
        return 'action_items'
    text = _temporal(text)
    for kind, pattern in (('action_items',_ACTIONS),('learning_tasks',_DEADLINES),
                          ('availability',_FREE),('availability',_FREE_HOUR)):
        if pattern.search(text): return kind
    if _CN_FREE_SUBJECT.search(text) and _CN_FREE_GOAL.search(text): return 'availability'
    agenda_scope = _NEGATED_BOOKING_READ.sub('',text)
    if _BOOKED_ITEMS.search(agenda_scope) and _AGENDA_INCLUDE.search(agenda_scope) and not _class_only(text):
        return 'agenda'
    if _AGENDA_CLASS.search(agenda_scope) and _OTHER_AGENDA.search(agenda_scope) and _AGENDA_MERGE.search(agenda_scope):
        return 'agenda'
    if _AGENDA.search(agenda_scope) and not _class_only(text): return 'agenda'
    return None


def explicit_class_listing(text):
    """Recognize listing the day's classes without merging other activities."""
    if _OTHER_BUSINESS.search(text): return False
    scope = _NEGATED_BOOKING_READ.sub('',text)
    return bool(_CLASS_LISTING.search(scope) and not _OTHER_AGENDA.search(scope) and not _NON_QUERY.search(text))


def _class_only(text):
    if _OTHER_BUSINESS.search(text): return False
    scope = _NEGATED_BOOKING_READ.sub('',text)
    return explicit_class_listing(text) or bool(_TIMETABLE_ONLY.search(scope) and not _OTHER_AGENDA.search(scope))


def journey_query(text, queries, actor, now, *, context_date=None, kind=None):
    """Resolve explicit agenda or next-action queries from authoritative stores."""
    if _NON_QUERY.search(text): return None
    kind = journey_kind(text) or kind
    if kind not in ('agenda','availability','action_items','learning_tasks'): return None
    if kind == 'agenda' and _class_only(text): return None
    _student(actor)
    now = now.astimezone(BEIJING)
    today = now.date()
    normalized = _temporal(text)
    if kind=='learning_tasks':
        normalized = _BEFORE_BARE_WEEKDAY.sub(
            lambda match: 'before 下周'+match[1] if '一二三四五六日'.index(match[1])<today.weekday()
            else match[0], normalized)
    day, bad = local_dates(normalized,today)
    part = day_part(normalized)
    if kind=='availability' and not part and _AFTER_LUNCH.search(text):
        part = 'afternoon'
    if bad:
        return {'kind':kind,'timezone':'Asia/Shanghai','items':[],'free_intervals':[],
                'reason':'date_ambiguous','state':'needs_clarification'}
    deadline_cutoff = None
    if kind=='learning_tasks' and day and _BEFORE_DATE.search(normalized):
        cutoff_day = date.fromisoformat(day)
        deadline_cutoff = _day_start(cutoff_day) + timedelta(hours=PARTS[part][0] if part else 0)
        first = today
        last = max(today,cutoff_day if part else cutoff_day-timedelta(days=1))
        part = None
    elif day:
        first = last = date.fromisoformat(day)
    elif kind=='learning_tasks' and (coming_days := _COMING_DAYS.search(text)):
        first, last = today, today+timedelta(days=1 if 'couple' in coming_days[0].lower() else 2)
    elif _ROLLING_WEEK.search(text):
        first, last = today, today + timedelta(days=6)
    elif re.search(r'本周|这周|下周',normalized):
        first = today - timedelta(days=today.weekday()) + timedelta(days=7 if '下周' in normalized else 0)
        last = first + timedelta(days=6)
    elif kind in ('action_items','learning_tasks'):
        first, last = today, today + timedelta(days=6)
    elif context_date and _CONTEXT_DAY.search(text):
        try:
            first = last = date.fromisoformat(context_date)
            if not date.min < first < date.max: raise ValueError
        except (TypeError,ValueError):
            return {'kind':kind,'timezone':'Asia/Shanghai','items':[],'free_intervals':[],
                    'reason':'date_ambiguous','state':'needs_clarification'}
    else:
        first = last = today
    low, high = _day_start(first), _day_start(last + timedelta(days=1))
    if deadline_cutoff:
        high = min(high,deadline_cutoff)
    windows = [(low,high)]
    if part or kind == 'availability':
        a,b = PARTS[part] if part else (8,22)
        windows = [(_day_start(first+timedelta(days=offset))+timedelta(hours=a),
                    _day_start(first+timedelta(days=offset))+timedelta(hours=b))
                    for offset in range((last-first).days+1)]
    result = {'kind':kind,'timezone':'Asia/Shanghai','start_date':first.isoformat(),
              'end_date':last.isoformat(),'day_part':part,'items':[],'free_intervals':[]}
    if kind in ('learning_tasks','action_items','agenda'):
        result['items'] = [row for row in learning_tasks(queries,actor,now,low,high)
                           if any(left <= instant(row['due_at']) < right for left,right in windows)]
    if kind in ('agenda','availability','action_items'):
        events = [row for row in personal_events(queries,actor,first,last)
                  if any(_overlaps(row,left,right) for left,right in windows)]
        if kind == 'action_items':
            events = [row for row in events if row['kind']=='booking' and instant(row['start_at'])>=now]
            for material in queries.administration.list(actor):
                if material['status'] == 'returned':
                    result['items'].append({'kind':'material','id':material['id'],
                        'title':material['material'],'status':'returned','updated_at':material['updated_at'],
                        'action':'resubmit_material'})
        result['items'].extend(events)
        if kind == 'availability':
            result['free_intervals'] = [gap for left,right in windows if now<right
                                        for gap in _free(events,max(left,now),right)]
            if _FREE_HOUR.search(text):
                result['free_intervals'] = [gap for gap in result['free_intervals']
                    if instant(gap['end_at']) - instant(gap['start_at']) >= timedelta(hours=1)]
    def order(row):
        value = row.get('start_at') or row.get('due_at') or row.get('updated_at')
        return (0 if row['kind']=='material' else 1,instant(value) or now,row['kind'],row['id'])
    result['items'].sort(key=order)
    return result
