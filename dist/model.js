// All data is fictitious. Domain changes are deterministic and user-confirmed.
export const STORAGE_KEY = 'smartcampus-calm-v1';
export const student = { name: '林同学', number: '2023010528', major: '计算机科学与技术', dorm: '南湖 3 栋 512', phone: '13800138000' };
export const services = [
  { id: 'enrollment', name: '在读证明', code: '01', description: '证明当前在校就读情况', usage: '签证、实习或其他就读证明需求' },
  { id: 'transcript', name: '成绩单', code: '02', description: '提供已修课程的成绩记录', usage: '升学、交流或实习材料' },
  { id: 'status', name: '学籍证明', code: '03', description: '证明当前学籍登记状态', usage: '学籍核验或资格审核' }
];
export const courses = [
  { id: 'db', name: '数据库系统', code: 'CS304', score: 58, quiz: [65, 52], schedule: '周一 · 3–4 节', advice: '先完成 Assignment 3，再复习关系代数与 SQL 查询。' },
  { id: 'net', name: '计算机网络', code: 'CS302', score: 78, quiz: [76, 80], schedule: '周二 · 5–6 节', advice: '留出时间整理 Lab Report 2 的实验结果。' },
  { id: 'se', name: '软件工程', code: 'SE301', score: 82, quiz: [81, 83], schedule: '周三 · 1–2 节', advice: '课堂展示已准备好，保持当前节奏。' },
  { id: 'ai', name: '人工智能导论', code: 'CS310', score: 85, quiz: [84, 86], schedule: '周四 · 3–4 节', advice: '本周测验已完成，可回顾错题。' }
];
export const states = { pending: '待受理', working: '维修中', done: '已完成', review: '待审核', approved: '已批准', returned: '待补充' };
const event = (label, note, time = '10月09日 · 09:12') => ({ label, note, time });
export function initialState() {
  return {
    version: 1, counter: 25,
    tasks: [
      { id: 't1', course: 'db', title: 'Assignment 3', deadline: '10月10日 · 23:59', relative: '明天截止', urgent: true, done: false, description: '完成关系代数与 SQL 查询练习，整理为 PDF 后提交。', source: '数据库系统 · 第 6 周' },
      { id: 't2', course: 'net', title: 'Lab Report 2', deadline: '10月12日 · 23:59', relative: '3 天后截止', urgent: false, done: false, description: '整理 TCP 连接实验记录，附抓包截图与分析结论。', source: '计算机网络 · 第 6 周' },
      { id: 't3', course: 'se', title: 'Sprint Review', deadline: '10月09日 · 14:00', relative: '今天', urgent: false, done: true, description: '小组迭代展示，汇报已完成内容和下一步计划。', source: '软件工程 · 第 6 周' },
      { id: 't4', course: 'ai', title: 'Reading Quiz', deadline: '10月08日 · 23:59', relative: '昨天', urgent: false, done: true, description: '完成启发式搜索章节的阅读测验。', source: '人工智能导论 · 第 6 周' }
    ],
    records: [
      { id: 'A2041', kind: 'admin', title: '在读证明', service: 'enrollment', purpose: '实习申请', language: '中文', status: 'review', created: '10月09日 · 09:12', history: [event('申请已提交', '申请信息已确认，等待工作人员审核。')] },
      { id: 'R1018', kind: 'repair', title: '网络 · 寝室网络连接不稳定', device: '网络', location: student.dorm, description: '寝室网络连接不稳定，晚间频繁断线。', phone: student.phone, status: 'working', created: '10月08日 · 16:42', history: [event('工单已提交', '学生确认报修信息。', '10月08日 · 16:42'), event('维修中', '已受理，正在排查宿舍网络端口。', '10月09日 · 08:30')] },
      { id: 'A2034', kind: 'admin', title: '成绩单', service: 'transcript', purpose: '交换申请', language: '英文', status: 'approved', created: '10月06日 · 10:20', history: [event('申请已提交', '等待审核。', '10月06日 · 10:20'), event('工作人员已批准', '材料信息完整，审核通过。仅为演示结果。', '10月07日 · 11:00')] }
    ]
  };
}
export function loadState(storage) {
  const fresh = initialState();
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY));
    if (parsed?.version === 1 && Array.isArray(parsed.tasks) && Array.isArray(parsed.records)) return parsed;
    const old = JSON.parse(storage.getItem('smartcampus-demo'));
    if (old) {
      if (old.tasks) fresh.tasks.forEach((t, i) => { t.done = Boolean(old.tasks[i]?.done ?? t.done); });
      if (old.repairSubmitted) fresh.records.unshift({ id: old.repairId || 'R1025', kind: 'repair', title: '空调 · 不制冷', device: '空调', location: student.dorm, description: '空调不制冷', phone: student.phone, status: 'pending', created: '10月09日 · 10:00', history: [event('旧版演示工单已保留', '来自上一版原型的模拟记录。')] });
      for (const id of old.adminSubmitted || []) {
        const service = services.find(s => s.id === id);
        if (service) fresh.records.unshift({ id: 'A' + (2100 + fresh.counter++), kind: 'admin', title: service.name, service: service.id, purpose: '旧版演示申请', language: '中文', status: 'review', created: '10月09日 · 10:00', history: [event('旧版演示申请已保留', '等待工作人员审核。')] });
      }
    }
  } catch { /* A blocked or invalid local store must not prevent a usable prototype. */ }
  return fresh;
}
export function persist(state, storage) {
  try { storage.setItem(STORAGE_KEY, JSON.stringify(state)); return true; } catch { return false; }
}
export function courseRisk(course, tasks) {
  return { risk: course.score < 60, urgent: tasks.some(t => t.course === course.id && t.urgent && !t.done), rule: '当前成绩低于 60 分时提醒关注；未完成且 48 小时内截止的任务标记临期。' };
}
export function createRecord(state, kind, values) {
  const seq = ++state.counter;
  const record = {
    ...values, id: (kind === 'repair' ? 'R' : 'A') + (kind === 'repair' ? 1100 + seq : 2100 + seq),
    kind, status: kind === 'repair' ? 'pending' : 'review', created: '10月09日 · 演示刚刚',
    history: [event(kind === 'repair' ? '工单已提交' : '申请已提交', '学生确认信息后提交；当前为本地模拟记录。', '10月09日 · 演示刚刚')]
  };
  state.records.unshift(record);
  return record;
}
export function updateRecord(record, action, note) {
  const transitions = record.kind === 'repair' ? { pending: ['working'], working: ['done'], done: [] } : { review: ['approved', 'returned'], returned: ['review'], approved: [] };
  if (!transitions[record.status]?.includes(action)) throw new Error('当前状态不支持此操作。');
  if (!note.trim()) throw new Error('请填写处理备注或退回原因。');
  record.status = action;
  record.history.push(event(states[action], note.trim(), '10月09日 · 演示刚刚'));
}
export function precheck(record) {
  const missing = ['purpose', 'language', 'service'].filter(k => !record[k]?.trim());
  return { ok: missing.length === 0, text: missing.length ? '缺少必要申请信息，请核对后退回补充。' : '必填信息完整，材料类型在支持范围内。用途是否符合要求仍需工作人员核验。' };
}
