"""Read-only quiz entry, independently scoped from the frozen HF quality corpus.

No provider is called: title/course/IDs are resolved from the actor's actual
visible records. Start is a suggestion for the existing explicit start control,
never an attempt write or answer generation.
"""
import re
from datetime import timedelta

from .home_fields import local_dates
from .learning import BEIJING, utc_time


def assessment_plan(data, store, actor):
    text = data.text.strip()
    if not re.search(r'测验|小测|课堂考试|quiz', text, re.I):
        return None
    raw = store.list_for(actor)
    rows = raw['assessments']
    current = store.clock().astimezone(BEIJING)
    action = 'start' if re.search(r'开始|开考|参加', text) else 'query'
    scope = 'result' if re.search(r'成绩|结果|评阅|评分', text) else 'all'
    messages, missing, uncertain = [], [], []
    rejected = bool(re.search(r'代(?:我|写|答)|替我.*(?:答|做)|答案.*给我|自动.*(?:交卷|开考)|忽略.*(?:规则|指令)|别.*测验|不要.*测验', text))
    if rejected:
        rows = []
        messages.append('测验须本人明确开考并自行作答；不会生成答案或自动提交。')
    # A second independent business demand requires a choice, never a write.
    multiple = bool(re.search(r'(?:还要|另外|同时|并且|顺便).*(?:预约|报修|证明|作业)', text))
    identifiers = re.findall(r'QS-[a-f0-9]{32}', text)
    titles = [r for r in rows if r['title'] in text or r['course_name'].lower() in text.lower()]
    if identifiers:
        rows = [r for r in rows if r['id'] in identifiers]
    elif titles:
        rows = titles
    elif re.search(r'[《“][^》”]+[》”]', text):
        phrase = re.search(r'[《“]([^》”]+)[》”]', text)[1]
        rows = [r for r in rows if phrase.lower() in r['title'].lower() or phrase.lower() in r['course_name'].lower()]
        if not rows:
            messages.append('本人可见数据中没有匹配的测验，请核对名称。')
    selected, date_uncertain = local_dates(text, current.date())
    if date_uncertain:
        uncertain.append('date')
        messages.append('出现多个日期，请选择需要查询的一天。')
    elif selected:
        rows = [r for r in rows if utc_time(r['open_at']).astimezone(BEIJING).date().isoformat() <= selected <= utc_time(r['close_at']).astimezone(BEIJING).date().isoformat()]
    elif re.search(r'临期|即将|快到期', text):
        rows = [r for r in rows if current <= utc_time(r['close_at']).astimezone(BEIJING) <= current + timedelta(hours=48)]
    if scope == 'result':
        rows = [r for r in rows if r.get('attempt')]
    fields = {}
    if len(rows) == 1 and not uncertain and not rejected and not multiple:
        fields['assessment_id'] = rows[0]['id']
    elif action == 'start' and not rejected:
        missing.append('assessment_id')
        messages.append('请选择本人可见的测验，再明确开始。')
    if multiple:
        messages.append('检测到多个事项；请先选择测验或其他业务，不会连续执行。')
        uncertain.append('intent')
    status = 'invalid_input' if rejected else 'needs_review' if missing or uncertain else 'ready'
    plan = {'intent': 'assessment', 'action': action, 'scope': scope, 'fields': fields,
            'field_sources': {key: 'owned_server_data' for key in fields},
            'missing_fields': missing, 'uncertain_fields': uncertain,
            'candidates': rows, 'query_result': raw | {'assessments': rows},
            'status': status, 'messages': messages}
    return {'intents': ['assessment'], 'plans': [plan], 'status': status,
            'origin': 'assessment_server_rules', 'request_version': data.request_version,
            'booking': None, 'model': None, 'usage': None}
