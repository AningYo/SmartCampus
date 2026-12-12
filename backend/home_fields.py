"""Grounded homepage fields. Pure helpers; no profile, store, model or writes."""
import re
from datetime import date, datetime, time, timedelta

from .booking import BEIJING, utc_text
from .repair_ai import explicit_location, location_ambiguous, redact_contacts

PARTS = {'morning': (8, 12), 'afternoon': (12, 18), 'evening': (18, 22)}
CN = {'零': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5,
      '六': 6, '七': 7, '八': 8, '九': 9, '十': 10, '十一': 11, '十二': 12}


def private_text(text):
    """No contacts, precise dorm address or answer content reaches the model."""
    value = redact_contacts(text)
    # Explicitly labeled credentials are user data, never model context. Keep
    # their labels so the remaining business request stays understandable.
    value = re.sub(r'((?:密码|口令|\bpassword\b)\s*(?:[:：=]|是|为|\bis\b)?\s*)[^\s，,。；;\r\n]+',r'\1[凭据已省略]',value,flags=re.I)
    value = re.sub(r'((?:\bCookie\b|\bAuthorization\b)\s*[:：=]\s*)[^\r\n。；]+',r'\1[凭据已省略]',value,flags=re.I)
    place = explicit_location(value)
    if place:
        value = value.replace(place, '[寝室地点已省略]')
    # Multiple/ambiguous addresses must be masked as well, not just the one that
    # explicit_location could safely normalize. Raw text remains server-side.
    value = re.sub(r'(?:[南北东西](?:区|湖)?\s*)?\d+\s*(?:栋|幢|号楼)\s*\d{3,4}(?:室|号)?|(?:[南北东西](?:区|湖)?\s*)?\d+\s*[-－]\s*\d{3,4}(?:室|号)?', '[寝室地点已省略]', value)
    value = re.sub(r'(?:[南北东西](?:区|湖)?\s*)?[零一二两三四五六七八九十\d]+\s*(?:栋|幢|号楼|楼)\s*[零一二两三四五六七八九十\d]{3,4}(?:室|号)?|(?:\bdorm(?:itory)?|\broom)\s*#?\d{3,4}\b', '[寝室地点已省略]', value, flags=re.I)
    return re.sub(r'((?:内容|答案|回答|正文|\banswer\b|\bcontent\b)\s*(?:[:：]|是|为|\bis\b)\s*).+$', r'\1[本人答案已省略]', value, flags=re.I|re.S)


def valid_profile_contacts(profile=None):
    """Profile text is not automatically a valid telephone or dorm address."""
    profile = profile or {}
    phone = str(profile.get('phone') or '').strip()
    location = str(profile.get('dorm') or '').strip()
    from .repair_ai import normalize_location
    place = normalize_location(location, location) if location else None
    return {'phone': phone if re.fullmatch(r'1\d{10}', phone) else '', 'location': place or ''}


def complete_contacts(text, profile=None, *, context=None, correct=False, use_profile=None):
    """Explicit text, current edited draft, valid profile, then missing.

    An explicit profile instruction changes only the named contact. Conflict or
    invalid explicit text always wins over a default by requiring clarification.
    Context is draft data only; it never establishes identity or permissions.
    """
    explicit, uncertain = contact_fields(text)
    uncertain = set(uncertain)
    available = valid_profile_contacts(profile)
    current = context.fields if context else {}
    previous_sources = getattr(context, 'field_sources', {}) if context else {}
    values, sources = {}, {}
    requested = {'phone', 'location'} if use_profile == 'both' else {use_profile} if use_profile in ('phone', 'location') else set()
    if requested and not re.search(r'资料|档案|本人信息|\bprofile\b|\bsaved details\b', text, re.I):
        requested = set()
    for key in ('phone', 'location'):
        if key in uncertain:
            sources[key] = 'missing'
            continue
        if key in explicit:
            values[key], sources[key] = explicit[key], 'text'
        elif key in requested:
            if available[key]: values[key], sources[key] = available[key], 'profile'
            else: sources[key] = 'missing'
        elif not correct:
            candidate = current.get(key)
            validated = valid_profile_contacts({'phone': candidate} if key == 'phone' else {'dorm': candidate})[key] if candidate else ''
            if validated:
                values[key] = validated
                sources[key] = previous_sources.get(key) if previous_sources.get(key) in ('text', 'profile', 'manual') else 'manual'
            elif available[key]: values[key], sources[key] = available[key], 'profile'
            else: sources[key] = 'missing'
    return values, sources, uncertain


def complete_contact_fields(text, profile=None, *, context=None, correct=False, use_profile=None):
    values, sources, uncertain = complete_contacts(text, profile, context=context, correct=correct, use_profile=use_profile)
    requested = {'phone', 'location'} if use_profile == 'both' else {use_profile} if use_profile in ('phone', 'location') else set()
    if not re.search(r'资料|档案|本人信息|\bprofile\b|\bsaved details\b', text, re.I): requested = set()
    return {'fields':values, 'field_sources':sources, 'uncertain_fields':sorted(uncertain),
            'explicit_profile_fields':sorted(key for key in requested if key not in uncertain and key not in contact_fields(text)[0])}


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
    if not phones and re.search(r'(?:电话|手机|联系电话|\bphone\b|\btel\b)\s*(?:改成|改为|是|为|:|：)?\s*\+?[\d -]{4,}', text, re.I):
        uncertain.append('phone')
    if re.search(r'(?:不要|不用|不能用|不是我的).*?(?:电话|手机号|联系号码)', text):
        result.pop('phone', None); uncertain.append('phone')
    if re.search(r'(?:电话|手机号|联系号码).{0,6}(?:不确定|不知道|记不清|不要用|不能用)|(?:室友|同学|朋友|别人)(?:的)?.{0,4}(?:电话|手机号)',text):
        result.pop('phone', None); uncertain.append('phone')
    if re.search(r'(?:不要|不用|不能用|不是我的).*?(?:邮箱|邮件地址)', text):
        result.pop('email', None); uncertain.append('email')
    if location_ambiguous(text) or re.search(r'(?:不是|不要用|不用|不在|不知道|不住).*?(?:栋|寝室|宿舍)|(?:寝室|宿舍).{0,6}(?:不确定|不知道|记不清|不要用|不能用)|(?:室友|同学|朋友|别人)(?:的)?.{0,4}(?:寝室|宿舍)', text):
        uncertain.append('location')
    else:
        place = explicit_location(text)
        if place:
            if re.search(r'室友的|同学的|朋友的|别人', text): uncertain.append('location')
            else: result['location'] = place
        elif re.search(r'(?:寝室|宿舍|\bdorm\b|\broom\b)\s*(?:是|在|为|:|：)\s*\S+', text, re.I):
            uncertain.append('location')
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


BOOKING_CLOCK = r'(\d{1,2}|[零一二两三四五六七八九十]+)\s*(?:[:：](\d{2})|[点时](半|\d{1,2}分?)?)'


def written_clocks(text):
    matches = re.finditer(rf'(?<![\d零一二两三四五六七八九十]){BOOKING_CLOCK}',text)
    return [match for match in matches if not (match[0]=='一点' and re.search(
        r'(?:清楚|详细|具体|明确|简单|直接|[快慢早晚远近])$',text[:match.start()]))]


def booking_time_range(text, context=None):
    """Resolve a same-day window only when exactly one interpretation fits."""
    matches = written_clocks(text)
    match = re.search(
        rf'(?<![\d零一二两三四五六七八九十]){BOOKING_CLOCK}\s*(?:到|至|[-–—])\s*{BOOKING_CLOCK}',
        text,
    )
    part = day_part(text)
    if part is None and re.search(r'上午|早上|下午|午后|晚上|晚间|今晚', text):
        return None
    lower, upper = PARTS[part] if part else (8, 22)
    if len(matches) == 1:
        clock = matches[0]
        prefix, suffix = text[:clock.start()], text[clock.end():]
        boundary, invalid = clock_fields(text, context, range_endpoint=True)
        if invalid or boundary is None:
            return None
        if re.match(r'\s*(?:以后|之后|起)', suffix) or re.search(r'\b(?:after|from)\s*(?:上午|下午|晚上)?$', prefix, re.I):
            return (boundary, upper * 60) if lower * 60 <= boundary < upper * 60 else None
        if re.match(r'\s*(?:以前|之前|前)', suffix) or re.search(r'\bbefore\s*(?:上午|下午|晚上)?$', prefix, re.I):
            return (lower * 60, boundary) if lower * 60 < boundary <= upper * 60 else None
        return None
    if not match or len(matches) != 2:
        return None
    def minutes(groups):
        digits, colon, suffix = groups
        hour = int(digits) if digits.isdigit() else chinese_hour(digits)
        minute = int(colon) if colon else 30 if suffix == '半' else int((suffix or '0').rstrip('分'))
        if hour is None or hour > 23 or minute > 59:
            return []
        hours = (hour, hour + 12) if not colon and 1 <= hour < 12 else (hour,)
        return [h * 60 + minute for h in hours if lower * 60 <= h * 60 + minute <= upper * 60]
    windows = [(start, end) for start in minutes(match.groups()[:3])
               for end in minutes(match.groups()[3:]) if start < end]
    return windows[0] if len(windows) == 1 else None


def clock_fields(text, context=None, *, range_endpoint=False):
    """A bare 四点 is ambiguous without a previously explicit day-part or hour."""
    # Consume the whole numeral: 十三 must never fall through to its trailing 三.
    clocks = written_clocks(text)
    if not clocks:
        return None, False
    if len(clocks) > 1:
        # A repeated literal clock is a reinforcement unless the user gave a range.
        range_given = len(clocks) == 2 and re.fullmatch(r'\s*(?:到|至|[-–—])\s*',
            text[clocks[0].end():clocks[1].start()])
        if range_given:
            # Range checked below using the actual common part, not guessed hours.
            values = []
            for index, clock in enumerate(clocks):
                value, bad = clock_fields(({'morning':'上午','afternoon':'下午','evening':'晚上'}.get(day_part(text), '') + clock[0]), context, range_endpoint=index == 1)
                if bad or value is None: return None, True
                values.append(value)
            return (values[0], False) if values[1] - values[0] == 60 else (None, True)
        if len({clock[0] for clock in clocks}) > 1:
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
