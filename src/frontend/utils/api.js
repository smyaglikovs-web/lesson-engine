export function getAuthToken() {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem('auth_jwt') || localStorage.getItem('teacher_jwt') || '';
}

export function getAuthHeaders(extra = {}) {
  const token = getAuthToken();
  const headers = {
    'Content-Type': 'application/json',
    ...extra
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

export async function apiFetch(url, options = {}) {
  const { headers: customHeaders = {}, ...rest } = options;
  const res = await fetch(url, {
    ...rest,
    headers: getAuthHeaders(customHeaders)
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const message = data?.error || data?.message || `Request failed (${res.status})`;
    const error = new Error(message);
    error.status = res.status;
    error.data = data;
    throw error;
  }

  return data;
}
