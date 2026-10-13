"""Grounded homepage fields. Pure helpers; no profile, store, model or writes."""
import re
from datetime import date, datetime, time, timedelta

from .booking import BEIJING, utc_text
from .repair_ai import explicit_location, location_ambiguous, redact_contacts

PARTS = {'morning': (8, 12), 'afternoon': (12, 18), 'evening': (18, 22)}
CN = {'零': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5,
      '六': 6, '七': 7, '八': 8, '九': 9, '十': 10, '十一': 11, '十二': 12}


def private_text(text):
    """Contacts never reach the model, including models supplied by test adapters."""
    return redact_contacts(text)


def contact_fields(text):
    result, uncertain = {}, []
    phones = set(re.findall(r'(?<!\d)1\d{10}(?!\d)', text))
    emails = set(re.findall(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', text))
    for field, values in [('phone', phones), ('email', emails)]:
        if values:
            if len(values) != 1 or re.search(r'室友|同学的|朋友的|不是我的|不是.*(?:电话|邮箱)|不要用', text):
                uncertain.append(field)
            else:
                result[field] = next(iter(values))
    if re.search(r'(?:不要|不用|不能用|不是我的).*?(?:电话|手机号|联系号码)', text):
        result.pop('phone', None); uncertain.append('phone')
    if re.search(r'(?:不要|不用|不能用|不是我的).*?(?:邮箱|邮件地址)', text):
        result.pop('email', None); uncertain.append('email')
    if location_ambiguous(text) or re.search(r'(?:不是|不要用|不用|不在|不知道|不住).*?(?:栋|寝室|宿舍)', text):
        uncertain.append('location')
    else:
        place = explicit_location(text)
        if place:
            if re.search(r'室友的|同学的|朋友的|别人', text): uncertain.append('location')
            else: result['location'] = place
    return result, list(dict.fromkeys(uncertain))


def local_dates(text, today):
    values, invalid = [], False
    for word, offset in [('今天', 0), ('明天', 1), ('后天', 2), ('大后天', 3)]:
        if re.search(('(?<!大)' if word == '后天' else '') + word, text):
            values.append(today + timedelta(days=offset))
    for match in re.finditer(r'(?<![\d零一二两三四五六七八九十])(\d{1,3}|[零一二两三四五六七八九十]+)(?:天|日)(?:之|以)?后', text):
        count = int(match[1]) if match[1].isdigit() else chinese_hour(match[1])
        if count is None: invalid = True
        else: values.append(today + timedelta(days=count))
    if re.search(r'下下周', text): invalid = True
    for match in re.finditer(r'(?<!\d)(?:(20\d{2})[-/年])?(\d{1,2})[-/月](\d{1,2})(?:日)?(?!\d)', text):
        try:
            values.append(date(int(match[1] or today.year), int(match[2]), int(match[3])))
        except ValueError:
            invalid = True
    monday = today - timedelta(days=today.weekday())
    for match in re.finditer(r'(下|本|这)?(?:星期|周)([一二三四五六日天])', text):
        index = '一二三四五六日'.index(match[2].replace('天', '日'))
        target = monday + timedelta(days=index + (7 if match[1] == '下' else 0))
        # A bare past weekday must be clarified rather than moved to next week.
        if not match[1] and target < today:
            invalid = True
        values.append(target)
    unique = set(values)
    return (next(iter(unique)).isoformat() if len(unique) == 1 and not invalid else None,
            len(unique) > 1 or invalid)


def day_part(text):
    choices = [key for key, pattern in [('morning', r'上午|早上'), ('afternoon', r'下午|午后'),
                                      ('evening', r'晚上|晚间|今晚')] if re.search(pattern, text)]
    return choices[0] if len(choices) == 1 else None


def chinese_hour(value):
    if value in CN: return CN[value]
    pieces = value.split('十')
    if len(pieces) != 2: return None
    tens, ones = pieces
    if tens and (len(tens) != 1 or tens not in CN or not 1 <= CN[tens] <= 9): return None
    if ones and (len(ones) != 1 or ones not in CN or not 1 <= CN[ones] <= 9): return None
    return (CN[tens] if tens else 1) * 10 + (CN[ones] if ones else 0)


def clock_fields(text, context=None, *, range_endpoint=False):
    """A bare 四点 is ambiguous without a previously explicit day-part or hour."""
    # Consume the whole numeral: 十三 must never fall through to its trailing 三.
    clocks = list(re.finditer(r'(?<![\d零一二两三四五六七八九十])([\d]{1,2}|[零一二两三四五六七八九十]+)(?:[:：](\d{2})|[点时](半|\d{1,2}分?)?)', text))
    if not clocks:
        return None, False
    if len(clocks) > 1:
        # Explicit adjacent full-hour range is allowed only if exactly 60 minutes.
        if len(clocks) == 2 and re.search(r'到|至|[-–—]', text[clocks[0].end():clocks[1].start()]):
            # Range checked below using the actual common part, not guessed hours.
            values = []
            for index, clock in enumerate(clocks):
                value, bad = clock_fields(({'morning':'上午','afternoon':'下午','evening':'晚上'}.get(day_part(text), '') + clock[0]), context, range_endpoint=index == 1)
                if bad or value is None: return None, True
                values.append(value)
            return (values[0], False) if values[1] - values[0] == 60 else (None, True)
        return None, True
    match = clocks[0]
    hour = int(match[1]) if match[1].isdigit() else chinese_hour(match[1])
    if hour is None: return None, True
    minute = int(match[2]) if match[2] else 30 if match[3] == '半' else int((match[3] or '0').rstrip('分'))
    part = day_part(text)
    if part is None and re.search(r'上午|早上|下午|午后|晚上|晚间|今晚', text): return None, True
    if part is None and context:
        part = context.get('day_part') if context.get('day_part') in PARTS else None
        if not part and context.get('start_at'):
            try:
                old_start = datetime.fromisoformat(context['start_at'].replace('Z', '+00:00'))
                if old_start.tzinfo is None: raise ValueError('Ambiguous contextual timezone')
                old_hour = old_start.astimezone(BEIJING).hour
                part = 'afternoon' if 12 <= old_hour < 18 else 'evening' if old_hour >= 18 else 'morning'
            except (ValueError, TypeError): pass
    if 1 <= hour < 12:
        if part in ('afternoon', 'evening'): hour += 12
        elif part != 'morning': return None, True
    if hour > 23 or minute > 59: return None, True
    value = hour * 60 + minute
    if part:
        lower, upper = PARTS[part]
        if not lower * 60 <= value < upper * 60 and not (range_endpoint and value == upper * 60):
            return None, True
    return value, False


def time_fields(text, today, context=None):
    day, bad_date = local_dates(text, today)
    part = day_part(text)
    minute, bad_time = clock_fields(text, context)
    duration = re.search(r'(\d+|两|二|一)\s*(?:个)?小时', text)
    invalid_duration = bool(duration and duration[1] not in ('1', '一'))
    fields = {'date': day} if day else {}
    if part: fields['day_part'] = part
    if minute is not None: fields['minute_of_day'] = minute
    uncertain = (['date'] if bad_date else []) + (['start_at'] if bad_time else [])
    messages = ['时间与日段不一致或有歧义，请明确整点时间。'] if bad_time else []
    if invalid_duration: messages.append('仅支持60分钟固定时段，不能自动拆分。')
    if invalid_duration: uncertain.append('start_at')
    if minute is not None and (minute % 60 or not 8 * 60 <= minute <= 21 * 60):
        uncertain.append('start_at'); messages.append('请选择08:00–22:00之间整点开始的60分钟时段。')
    return fields, list(dict.fromkeys(uncertain)), messages


def slot_timestamp(day, minute):
    return utc_text(datetime.combine(date.fromisoformat(day), time(minute // 60, minute % 60), BEIJING))


def query_window(text, today, fields):
    """Return inclusive dates and Beijing half-open period for schedule filtering."""
    if fields.get('date'):
        start = end = date.fromisoformat(fields['date'])
    elif re.search(r'本周|这周', text):
        start = today - timedelta(days=today.weekday()); end = start + timedelta(days=6)
    else:
        start = end = today
    return {'start_date': start.isoformat(), 'end_date': end.isoformat(),
            'day_part': fields.get('day_part'), 'timezone': 'Asia/Shanghai'}
