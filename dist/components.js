export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
// Compact 16-unit silhouettes keep small controls legible at 12–18 CSS pixels.
const compactPaths = {
  'language-zh':'M7 1h2v2h-2ZM1 3h2v2h-2ZM3 3h2v2h-2ZM5 3h2v2h-2ZM7 3h2v2h-2ZM9 3h2v2h-2ZM11 3h2v2h-2ZM13 3h2v2h-2ZM3 5h2v2h-2ZM11 5h2v2h-2ZM5 7h2v2h-2ZM9 7h2v2h-2ZM7 9h2v2h-2ZM5 11h2v2h-2ZM9 11h2v2h-2ZM1 13h2v2h-2ZM3 13h2v2h-2ZM11 13h2v2h-2ZM13 13h2v2h-2Z',
  'language-en':'M1 3h2v2h-2ZM3 3h2v2h-2ZM5 3h2v2h-2ZM1 5h2v2h-2ZM1 7h2v2h-2ZM3 7h2v2h-2ZM1 9h2v2h-2ZM1 11h2v2h-2ZM3 11h2v2h-2ZM5 11h2v2h-2ZM9 5h2v2h-2ZM11 5h2v2h-2ZM9 7h2v2h-2ZM13 7h2v2h-2ZM9 9h2v2h-2ZM13 9h2v2h-2ZM9 11h2v2h-2ZM13 11h2v2h-2Z',
  badminton:'M4 1h6v2h2v6h-2v2H4V9H2V3h2Zm1 2v1H4v4h1v1h4V8h1V4H9V3Zm3 8h2v4H8ZM13 1h2v4h-2Zm-1 4h4v2h-4Z',
  discussion:'M2 2h12v6h-4v2H8V8H2Zm2 2v2h8V4ZM1 11h14v2H1Zm2 2h2v3H3Zm8 0h2v3h-2Z',
  classroom:'M1 1h14v8H1Zm2 2v4h10V3ZM7 4h5v1H7ZM3 11h4v2H3Zm6 0h4v2H9ZM2 13h2v3H2Zm4 0h2v3H6Zm2 0h2v3H8Zm4 0h2v3h-2Z',
  'close-small':'M2 2h2v2H2Zm8 0h2v2h-2ZM4 4h2v2H4Zm4 0h2v2H8ZM6 6h2v2H6ZM4 8h2v2H4Zm4 0h2v2H8ZM2 10h2v2H2Zm8 0h2v2h-2Z',
  'refresh-small':'M4 2h6v2H4ZM2 4h2v4H2Zm8 0h2V2h2v6H8V6h2ZM2 10h2v2h6v2H2Zm8-2h2v4h-2Z',
  male:'M8 2h6v6h-2V6l-2 2H8l4-4H8ZM2 8h2V6h4v2H4v4h4V8h2v4H8v2H4v-2H2Z',
  female:'M4 1h6v2H4ZM2 3h2v4h6V3h2v4h-2v2H8v2h3v2H8v3H6v-3H3v-2h3V9H4V7H2Z',
  arrow:'M5 2h2v2h2v2h2v2h2v2h-2v2H9v2H7v2H5Z',
  chevron:'M5 2h2v2h2v2h2v2h2v2h-2v2H9v2H7v2H5Z',
  back:'M11 2H9v2H7v2H5v2H3v2h2v2h2v2h2v2h2Z',
  down:'M2 5h12v2h-2v2h-2v2H6V9H4V7H2Z',
  check:'M1 7h2v2h2v2h2V9h2V7h2V5h2V3h2v4h-2v2h-2v2H9v2H7v2H5v-2H3v-2H1Z',
  close:'M2 2h2v2h2v2h4V4h2V2h2v2h-2v2h-2v4h2v2h2v2h-2v-2h-2v-2H6v2H4v2H2v-2h2v-2h2V6H4V4H2Z',
  book:'M1 3h6v1h2V3h6v10H9v1H7v-1H1Zm2 2v6h4V5Zm6 0v6h4V5Z',
  tool:'M5 2h6v3h4v9H1V5h4Zm2 2v1h2V4ZM3 7v2h4V8h2v1h4V7Zm0 4v1h10v-1H9v1H7v-1Z',
  file:'M3 1h6v2h2v2h2v10H3Zm2 2v10h6V7H7V3Zm4 2v1h1V5ZM6 8h4v2H6Zm0 3h4v1H6Z',
  clock:'M4 1h8v2h2v2h1v7h-2v2h-2v1H4v-2H2v-2H1V4h2V2h1Zm0 3v1H3v6h1v2h7v-1h2V5h-1V3H5v1Zm3 1h2v4h3v2H7Z',
  shield:'M2 2h12v7h-2v3h-2v2H6v-2H4V9H2Zm2 2v5h2v3h4V9h2V4Z',
  sun:'M7 0h2v3H7Zm0 13h2v3H7ZM0 7h3v2H0Zm13 0h3v2h-3ZM2 2h2v2H2Zm10 0h2v2h-2ZM2 12h2v2H2Zm10 0h2v2h-2ZM5 4h6v1h1v6h-1v1H5v-1H4V5h1Zm1 2v4h4V6Z',
  alert:'M7 1h2v3h2v3h2v3h2v5H1v-5h2V7h2V4h2Zm0 5v3H5v3H3v1h10v-1h-2V9H9V6Zm0 1h2v3H7Zm0 4h2v2H7Z',
  refresh:'M4 1h7v2h2V1h2v6H9V5h3V4h-2V3H4v2H2v2H0V4h2V2h2ZM1 9h6v2H4v1h2v1h6v-2h2V9h2v3h-2v2h-2v1H5v-2H3v2H1Z',
  users:'M4 1h5v2h2v4H9v2H4V7H2V3h2Zm1 2v4h3V3Zm7 0h3v2h1v3h-2V5h-2ZM2 10h9v2h2v4h-2v-4H2v4H0v-4h2Zm12 0h2v6h-2Z',
  search:'M3 1h6v2h2v6H9v2h2v2h2v2h2v1h-3v-2h-2v-2H8v-1H3V9H1V3h2Zm1 2v1H3v4h1v1h4V8h1V4H8V3Z',
  info:'M4 1h8v2h2v2h1v7h-2v2h-2v1H4v-2H2v-2H1V4h2V2h1Zm0 3v1H3v6h1v2h7v-1h2V5h-1V3H5v1Zm3 1h2v2H7Zm0 3h2v4H7Z',
  inbox:'M3 2h10v4h2v8H1V6h2Zm2 2v4H3v1h3v2h4V9h3V8h-2V4Zm-2 7v1h10v-1h-2v1H5v-1Z',
  download:'M7 1h2v7h2V6h2v3h-2v2H9v2H7v-2H5V9H3V6h2v2h2ZM1 12h2v2h10v-2h2v4H1Z'
};
export const icon = name => name === 'spark'
  ? '<svg class="icon pixel-spark" viewBox="0 0 16 16" aria-hidden="true" shape-rendering="crispEdges"><path d="M6 2h2v3h2v2h3v2h-3v2H8v3H6v-3H4V9H1V7h3V5h2Z"/><path d="M13 1h1v1h1v1h-1v1h-1V3h-1V2h1Z" opacity=".65"/><rect x="12" y="12" width="1" height="1" opacity=".35"/></svg>'
  : '<svg class="icon pixel-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false" shape-rendering="crispEdges"><path fill-rule="evenodd" d="' + (compactPaths[name] || compactPaths.info) + '"/></svg>';
export const ai = label => '<span class="ai-badge">' + icon('spark') + 'AI' + (label ? ' · ' + label : '') + '</span>';
export const refreshButton = (label, action, attrs = '') => '<button type="button" class="quiet-refresh" data-action="' + action + '" aria-label="' + escapeHTML(label) + '" title="' + escapeHTML(label) + '" ' + attrs + '>' + icon('refresh-small') + '</button>';
const readRefreshActions = new Set(['booking-refresh','adm-refresh','adm-detail-refresh']);
export const button = (label, action, classes = 'secondary', attrs = '') => readRefreshActions.has(action) ? refreshButton(label,action,attrs) : '<button class="btn ' + classes + '" data-action="' + action + '" ' + attrs + '>' + label + '</button>';
export const statusBadge = (status, states) => '<span class="badge ' + ({ pending:'amber', working:'blue', done:'green', review:'blue', approved:'green', returned:'amber' }[status] || '') + '">' + (['done','approved'].includes(status) ? icon('check') : '') + states[status] + '</span>';

// labelHTML accepts controlled component copy, never request text.
export const aiIdentity = (labelHTML='校园助手') => '<span class="intent-signature" aria-hidden="true"><svg viewBox="0 0 24 24" shape-rendering="crispEdges"><path d="M10 4h3v4h3v3h4v3h-4v3h-3v4h-3v-4H7v-3H3v-3h4V8h3Z" fill="currentColor"/><path class="signature-grain" d="M19 3h2v2h-2Zm2 4h1v1h-1ZM3 19h2v2H3Z" fill="currentColor" opacity=".25"/></svg></span><div class="intent-name"><strong>'+labelHTML+' <span>AI</span></strong></div>';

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
