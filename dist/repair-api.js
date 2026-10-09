// API adapter owns no localStorage and never falls back to Mock writes.
export async function pilotRequest(path, { body, fetcher = globalThis.fetch, signal } = {}) {
  let response;
  try {
    response = await fetcher(path, {
      method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store', signal,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
  } catch {
    throw new Error('无法连接报修服务，输入已保留。请恢复连接后用原信息重试，不会转为 Mock 提交。');
  }
  let data;
  try { data = await response.json(); } catch { throw new Error('服务响应无效，输入已保留，请刷新会话后重试。'); }
  if (!response.ok) {
    const message = typeof data.detail === 'string' ? data.detail
      : Array.isArray(data.detail) ? data.detail.map(e => `${e.loc?.at(-1) || '字段'}：${e.msg}`).join('；') : '报修请求未完成';
    const error = new Error(message);
    error.status = response.status;
    error.fields = Array.isArray(data.detail) ? data.detail.map(e => e.loc?.at(-1)).filter(Boolean) : [];
    throw error;
  }
  return data;
}
