export const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';

export const apiFetch = async (path, opts = {}) => {
  const res = await fetch(API + path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw data;
  return data;
};
