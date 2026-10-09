// This is a finite, testable mock intent router, not a language model.
import { services, courses } from './model.js';
export const devices = ['空调', '照明', '水电', '网络', '其他'];
export function recognize(raw) {
  const text = raw.trim();
  if (!text) return { type: 'empty' };
  if (/选课|退费|缴费|奖学金|订餐|论文|图书预约|体育馆|教室预约|自动批准|自动审批/.test(text)) return { type: 'unsupported' };
  const repair = /报修|维修|坏|故障|不制冷|漏水|断电|断网|不亮|断线|空调|水龙头|照明|网速|灯|插座|水电|网络/.test(text);
  const progress = /进度|状态|结果|审核|审批|到哪|处理.*(吗|了)|办好|修好/.test(text);
  const course = courses.find(c => text.includes(c.name) || (c.id === 'db' && /数据库/.test(text)));
  if (repair && progress) return { type: 'repairStatus' };
  if (/申请|证明|材料|成绩单|签证|行政/.test(text) && progress) return { type: 'adminStatus' };
  // Specific administrative material matching must precede generic "成绩" matching.
  const service = services.find(s => text.includes(s.name));
  if (service) return { type: 'admin', service: service.id, purpose: extractPurpose(text) };
  if (/签证/.test(text)) return { type: 'recommend', services: ['enrollment', 'transcript'] };
  if (/能办|可办|有哪些|支持什么/.test(text) && /服务|材料|证明|行政/.test(text)) return { type: 'services' };
  if (/证明|材料|行政|申请/.test(text)) return { type: 'clarifyAdmin' };
  if (repair) {
    if (/教室|实验室|图书馆|办公室|教学楼|食堂|体育馆|校外/.test(text)) return { type: 'unsupported', reason: '目前仅支持学生寝室设施报修。' };
    const device = /空调/.test(text) ? '空调' : /照明|灯|不亮/.test(text) ? '照明' : /水|漏|电|插座/.test(text) ? '水电' : /网|断线/.test(text) ? '网络' : /其他/.test(text) ? '其他' : '';
    if (!device) return { type: 'clarifyRepair' };
    const location = text.match(/(?:南湖\s*)?\d+\s*栋\s*\d{3,4}(?:室|寝室)?/)?.[0];
    const hasFault = /坏|不制冷|故障|漏水|断电|断网|不亮|断线|不稳定|异常|无法|不能|损坏|慢/.test(text);
    return { type: 'repair', device, location, description: hasFault ? text : '', needDescription: !hasFault };
  }
  if (course || /课程|成绩|风险|学业|学习.*情况/.test(text)) return { type: 'course', course: course?.id };
  if (/作业|任务|待办|没交|未交|未完成/.test(text)) return { type: 'tasks', filter: /没交|未交|未完成|没完成|未提交|没提交|没做/.test(text) ? 'pending' : 'all' };
  if (/工单/.test(text)) return { type: 'repairStatus' };
  return { type: 'unsupported' };
}
function extractPurpose(text) {
  if (/实习/.test(text)) return '实习申请';
  if (/签证/.test(text)) return '签证材料';
  if (/交换|交流/.test(text)) return '交换申请';
  if (/升学/.test(text)) return '升学申请';
  return '';
}
