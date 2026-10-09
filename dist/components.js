export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const paths = {
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  book: '<path d="M12 5c-4-3-8-2-9-1v15c3-2 6-2 9 0 3-2 6-2 9 0V4c-1-1-5-2-9 1Zm0 0v14"/>',
  tool: '<path d="M14.5 6.5a5 5 0 0 0-6.9 6.9L3 18l3 3 4.6-4.6a5 5 0 0 0 6.9-6.9l-3.2 3.2-3-3Z"/>',
  file: '<path d="M14 3H5v18h14V8Zm0 0v5h5M8 12h8M8 16h6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  shield: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z"/><path d="m8 12 3 3 5-6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/>',
  alert: '<path d="M12 3 2 21h20Z"/><path d="M12 9v5m0 3v.1"/>',
  refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5 7a8 8 0 0 1 14-1l1 6M4 12l1 6a8 8 0 0 0 14-1"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3m1-16a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 4v2"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>',
  inbox: '<path d="m5 4-3 12v4h20v-4L19 4Zm-3 12h6l2 3h4l2-3h6"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>'
};
export const icon = name => name === 'spark'
  ? '<svg class="icon pixel-spark" viewBox="0 0 16 16" aria-hidden="true" shape-rendering="crispEdges"><path d="M6 2h2v3h2v2h3v2h-3v2H8v3H6v-3H4V9H1V7h3V5h2Z"/><path d="M13 1h1v1h1v1h-1v1h-1V3h-1V2h1Z" opacity=".65"/><rect x="12" y="12" width="1" height="1" opacity=".35"/></svg>'
  : '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' + (paths[name] || paths.info) + '</svg>';
export const ai = label => '<span class="ai-badge">' + icon('spark') + 'AI' + (label ? ' · ' + label : '') + '</span>';
export const button = (label, action, classes = 'secondary', attrs = '') => '<button class="btn ' + classes + '" data-action="' + action + '" ' + attrs + '>' + label + '</button>';
export const statusBadge = (status, states) => '<span class="badge ' + ({ pending:'amber', working:'blue', done:'green', review:'blue', approved:'green', returned:'amber' }[status] || '') + '">' + (['done','approved'].includes(status) ? icon('check') : '') + states[status] + '</span>';

export const aiIdentity = () => '<span class="intent-signature" aria-hidden="true"><svg viewBox="0 0 24 24" shape-rendering="crispEdges"><path d="M10 4h3v4h3v3h4v3h-4v3h-3v4h-3v-4H7v-3H3v-3h4V8h3Z" fill="currentColor"/><path class="signature-grain" d="M19 3h2v2h-2Zm2 4h1v1h-1ZM3 19h2v2H3Z" fill="currentColor" opacity=".25"/></svg></span><div class="intent-name"><strong>SmartCampus <span>AI</span></strong><small>从你的目标开始</small></div><span class="intent-mode">校园助手</span>';

export const filterTabs = (items, selected, action, label) => '<div class="tabs" aria-label="' + escapeHTML(label) + '">' + items.map(([id, text]) => '<button class="tab ' + (id === selected ? 'active' : '') + '" data-action="' + escapeHTML(action) + '" data-value="' + escapeHTML(id) + '" aria-pressed="' + (id === selected) + '">' + escapeHTML(text) + '</button>').join('') + '</div>';

export function emptyState(symbol, title, text) {
  const detail = symbol === 'check' ? '<path d="M14 12h2v2h2v-2h2v-2h2v2h-2v2h-2v2h-2v-2h-2Z" fill="currentColor"/>' : '<path d="M15 12h2v2h-2Zm4 0h2v2h-2Z" fill="currentColor"/>';
  return '<div class="empty"><svg class="pixel-cloud" viewBox="0 0 36 28" aria-hidden="true" shape-rendering="crispEdges"><path d="M10 6h4V4h8v2h4v4h4v10H6V10h4Z" fill="currentColor" opacity=".13"/><path d="M10 6h4V4h8v2h4v4h4v10H6V10h4Z" fill="none" stroke="currentColor" stroke-width="1" opacity=".5"/>' + detail + '<path d="M2 4h2v2H2Zm29 20h2v2h-2Z" fill="currentColor" opacity=".3"/></svg><h3>' + title + '</h3><p>' + text + '</p></div>';
}

export function taskRow(task, course, { compact = false, variant = 'default' } = {}) {
  const learning = variant === 'learning';
  const leading = learning
    ? '<span class="service-icon task-symbol ' + (task.done ? 'done' : '') + '">' + icon(task.done ? 'check' : 'book') + '</span>'
    : '<span class="task-indicator ' + (task.done ? 'done' : '') + '">' + (task.done ? icon('check') : '') + '</span>';
  return '<button class="task-row ' + (task.done ? 'done' : '') + '" data-action="task" data-id="' + escapeHTML(task.id) + '">' + leading +
    '<span class="row-copy"><span class="row-title">' + escapeHTML(task.title) + '</span><span class="row-subtitle" style="display:block">' + escapeHTML(course.name) + '</span></span>' +
    '<span class="task-meta"><span class="badge ' + (task.done ? 'green' : task.urgent ? 'amber' : '') + '">' + (task.done ? '已完成' : task.urgent ? '即将截止' : '未完成') + '</span><time>' + escapeHTML(compact ? task.relative : task.deadline) + '</time></span></button>';
}
