/**
 * Thin wrapper around fetch for the JSON API. Throws an ApiError carrying the
 * HTTP status and any per-field validation messages returned by the server.
 */
export class ApiError extends Error {
  constructor(message, status, data = {}) {
    super(message);
    this.status = status;
    this.data = data;
    this.fields = data.fields || {};
  }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = fn => { onUnauthorized = fn; };

export async function api(path, { method = 'GET', body, signal } = {}) {
  let response;
  // Never leave a button spinning forever: give up after 30 seconds.
  const timeout = AbortSignal.timeout(30000);
  try {
    response = await fetch(path, {
      method,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  } catch (error) {
    if (error.name === 'TimeoutError') throw new ApiError('The server took too long to respond. Please try again.', 0);
    if (error.name === 'AbortError') throw error;
    throw new ApiError('Network error. Check your connection and try again.', 0);
  }
  let data = {};
  try { data = await response.json(); } catch { /* empty body */ }
  if (!response.ok) {
    // A 401 on a protected route means the session expired: send the user back to login.
    if (response.status === 401 && !path.startsWith('/api/auth/') && path !== '/api/account') onUnauthorized();
    throw new ApiError(data.error || `Request failed (${response.status}).`, response.status, data);
  }
  return data;
}

export const get = (path, opts) => api(path, opts);
export const post = (path, body) => api(path, { method: 'POST', body: body || {} });
export const put = (path, body) => api(path, { method: 'PUT', body });
export const patch = (path, body) => api(path, { method: 'PATCH', body });
export const del = (path, body) => api(path, { method: 'DELETE', body: body || {} });
