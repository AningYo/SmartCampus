export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const paths = {
  arrow: '<path d="M2 10h16V8h-2V6h-2V4h2v2h2v2h2v2h2v4h-2v2h-2v2h-2v2h-2v-2h2v-2h2v-2H2Z"/>',
  chevron: '<path d="M8 4h2v2h2v2h2v2h2v4h-2v2h-2v2h-2v2H8v-4h2v-2h2v-4h-2V8H8Z"/>',
  down: '<path d="M4 8h2v2h2v2h2v2h4v-2h2v-2h2V8h2v4h-2v2h-2v2h-2v2h-4v-2H8v-2H6v-2H4Z"/>',
  back: '<path d="M2 10h2V8h2V6h2V4h2v2H8v2H6v2h16v4H6v2h2v2h2v2H8v-2H6v-2H4v-2H2Z"/>',
  check: '<path d="M2 12h2v2h2v2h2v-2h2v-2h2v-2h2V8h2V6h2V4h4v4h-2v2h-2v2h-2v2h-2v2h-2v2h-2v2H6v-2H4v-2H2Z"/>',
  close: '<path d="M4 4h4v2h2v2h4V6h2V4h4v4h-2v2h-2v4h2v2h2v4h-4v-2h-2v-2h-4v2H8v2H4v-4h2v-2h2v-4H6V8H4Z"/>',
  book: '<path fill-rule="evenodd" d="M2 4h8v2h4V4h8v16h-8v2h-4v-2H2Zm2 2v12h6v2h1V8h-1V6Zm9 2v12h1v-2h6V6h-6v2Z"/>',
  tool: '<path d="M12 2h6v2h-4v2h-2v4h4V8h2V4h2v8h-2v2h-4v2h-2v2h-2v2H8v2H4v-2H2v-4h2v-2h2v-2h2v-2H6V6h2V4h4ZM6 16H4v2h2Z"/>',
  file: '<path fill-rule="evenodd" d="M4 2h10v2h2v2h2v2h2v14H4Zm2 2v16h12V10h-6V4Zm8 2v2h2V6ZM8 12h8v2H8Zm0 4h6v2H8Z"/>',
  clock: '<path fill-rule="evenodd" d="M6 2h12v2h2v2h2v12h-2v2h-2v2H6v-2H4v-2H2V6h2V4h2Zm2 2H6v2H4v12h2v2h12v-2h2V6h-2V4Zm3 2h2v6h4v2h-6Z"/>',
  shield: '<path fill-rule="evenodd" d="M10 2h4v2h6v2h2v8h-2v4h-2v2h-4v2h-4v-2H6v-2H4v-4H2V6h2V4h6Zm0 4H4v8h2v4h4v2h4v-2h4v-4h2V6h-6V4h-4Zm-4 4h2v2h2v2h2v-2h2v-2h2V8h2v4h-2v2h-2v2h-4v-2H8v-2H6Z"/>',
  sun: '<path fill-rule="evenodd" d="M10 2h4v2h-4Zm0 18h4v2h-4ZM2 10h2v4H2Zm18 0h2v4h-2ZM4 4h4v2H6v2H4Zm12 0h4v4h-2V6h-2ZM4 16h2v2h2v2H4Zm14 0h2v4h-4v-2h2ZM8 6h8v2h2v8h-2v2H8v-2H6V8h2Zm0 2v8h8V8Z"/>',
  alert: '<path fill-rule="evenodd" d="M10 2h4v4h2v4h2v4h2v4h2v4H2v-4h2v-4h2v-4h2V6h2Zm0 6v4H8v4H6v4h12v-4h-2v-4h-2V8Zm1 2h2v6h-2Zm0 8h2v2h-2Z"/>',
  refresh: '<path d="M6 2h10v2h4V2h2v8h-8V8h4V6h-2V4H6v2H4v4H2V6h2V4h2Zm-4 12h8v2H6v2h2v2h10v-2h2v-4h2v4h-2v2h-2v2H8v-2H4v2H2Z"/>',
  users: '<path fill-rule="evenodd" d="M6 2h6v2h2v6h-2v2H6v-2H4V4h2Zm0 2v6h6V4Zm10 0h4v2h2v4h-2v2h-4v-2h4V6h-4ZM4 14h10v2h2v6h-2v-6H4v6H2v-6h2Zm14 0h2v2h2v6h-2v-6h-2Z"/>',
  search: '<path fill-rule="evenodd" d="M6 2h8v2h2v2h2v8h-2v2h2v2h2v2h2v2h-4v-2h-2v-2h-2v-2H6v-2H4v-2H2V6h2V4h2Zm0 4H4v6h2v2h8v-2h2V6h-2V4H6Z"/>',
  info: '<path fill-rule="evenodd" d="M6 2h12v2h2v2h2v12h-2v2h-2v2H6v-2H4v-2H2V6h2V4h2Zm0 4H4v12h2v2h12v-2h2V6h-2V4H6Zm4 0h4v2h-4Zm0 4h4v8h-4Z"/>',
  inbox: '<path fill-rule="evenodd" d="M6 2h12v2h2v6h2v12H2V10h2V4h2Zm0 2v6H4v4h4v2h8v-2h4v-4h-2V4ZM4 16v4h16v-4h-2v2H6v-2Z"/>',
  download: '<path d="M10 2h4v10h2v-2h2V8h2v4h-2v2h-2v2h-2v2h-4v-2H8v-2H6v-2H4V8h2v2h2v2h2ZM2 18h2v2h16v-2h2v4H2Z"/>'
};
export const icon = name => name === 'spark'
  ? '<svg class="icon pixel-spark" viewBox="0 0 16 16" aria-hidden="true" shape-rendering="crispEdges"><path d="M6 2h2v3h2v2h3v2h-3v2H8v3H6v-3H4V9H1V7h3V5h2Z"/><path d="M13 1h1v1h1v1h-1v1h-1V3h-1V2h1Z" opacity=".65"/><rect x="12" y="12" width="1" height="1" opacity=".35"/></svg>'
  : '<svg class="icon pixel-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" shape-rendering="crispEdges">' + (paths[name] || paths.info) + '</svg>';
export const ai = label => '<span class="ai-badge">' + icon('spark') + 'AI' + (label ? ' · ' + label : '') + '</span>';
export const button = (label, action, classes = 'secondary', attrs = '') => '<button class="btn ' + classes + '" data-action="' + action + '" ' + attrs + '>' + label + '</button>';
export const statusBadge = (status, states) => '<span class="badge ' + ({ pending:'amber', working:'blue', done:'green', review:'blue', approved:'green', returned:'amber' }[status] || '') + '">' + (['done','approved'].includes(status) ? icon('check') : '') + states[status] + '</span>';

export const aiIdentity = () => '<span class="intent-signature" aria-hidden="true"><svg viewBox="0 0 24 24" shape-rendering="crispEdges"><path d="M10 4h3v4h3v3h4v3h-4v3h-3v4h-3v-4H7v-3H3v-3h4V8h3Z" fill="currentColor"/><path class="signature-grain" d="M19 3h2v2h-2Zm2 4h1v1h-1ZM3 19h2v2H3Z" fill="currentColor" opacity=".25"/></svg></span><div class="intent-name"><strong>校园助手 <span>AI</span></strong></div>';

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
