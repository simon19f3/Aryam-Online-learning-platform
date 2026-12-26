import { useQuery, QueryClient } from '@tanstack/react-query';
import { io, Socket } from 'socket.io-client';

export const base = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';
export const cache = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: 'always', staleTime: 5000 } },
});
let access = '',
  renewing: Promise<void> | undefined,
  socket: Socket | undefined,
  room = '',
  offset = 0;
export const clock = () => Date.now() + offset;
export const showError = (err: unknown) =>
  window.dispatchEvent(
    new CustomEvent('notice', { detail: err instanceof Error ? err.message : String(err) }),
  );
export const sync = () => cache.invalidateQueries();
export function subscribe(id: string) {
  room = id;
  if (id) socket?.emit('subscribe', id);
}
export function setAccess(token: string) {
  access = token;
  socket?.removeAllListeners();
  socket?.disconnect();
  if (!token) {
    cache.clear();
    room = '';
    return;
  }
  socket = io(process.env.NEXT_PUBLIC_WEBSOCKET_URL || new URL(base).origin, {
    auth: { token },
    transports: ['websocket'],
  });
  socket.on('connect', () => {
    subscribe(room);
    void sync();
  });
  socket.onAny((name: string, data: { meetingId?: string }) => {
    if (name === 'chat.message' && data.meetingId === room) window.dispatchEvent(new Event('new-chat'));
    if (name === 'participant.joined') subscribe(room);
    if (name !== 'notification.created') void sync();
  });
  socket.on('disconnect', (reason) => {
    if (reason === 'io server disconnect') void refresh().catch(expire);
  });
}
function expire() {
  setAccess('');
  window.dispatchEvent(new Event('signed-out'));
}
export function refresh() {
  if (!renewing)
    renewing = api<{ accessToken: string }>('/auth/refresh', 'POST', {}, false)
      .then((r) => setAccess(r.accessToken))
      .finally(() => {
        renewing = undefined;
      });
  return renewing;
}
export async function api<T = unknown>(
  path: string,
  method = 'GET',
  body?: unknown,
  retry = true,
): Promise<T> {
  const started = Date.now();
  const res = await fetch(base + path, {
    method,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Aryam': '1',
      ...(access ? { Authorization: 'Bearer ' + access } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401 && access && retry && !path.startsWith('/auth/')) {
    try {
      await refresh();
    } catch {
      expire();
      throw Error('Please sign in again');
    }
    return api<T>(path, method, body, false);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Error(data?.message || 'Request failed. Please try again.');
  if (data?.serverTime) offset = Date.parse(data.serverTime) - (Date.now() + started) / 2;
  return data;
}
export function dataAt<T>(path: string, enabled = true, interval = 30000) {
  return useQuery({
    queryKey: [path],
    queryFn: () => api<T>(path),
    enabled,
    refetchInterval: interval,
  });
}
export async function act(path: string, body: unknown = {}, method = 'POST') {
  try {
    await api(path, method, body);
    void sync();
    return true;
  } catch (e) {
    showError(e);
    return false;
  }
}
export async function upload(file: File) {
  const { url, key } = await api<{ url: string; key: string }>('/uploads/presign', 'POST', {
    mime: file.type,
    size: file.size,
  });
  if (!(await fetch(url, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file })).ok)
    throw Error('Upload failed');
  await api('/uploads/complete', 'POST', { key });
  return key;
}
export async function image(key: string) {
  const res = await fetch(base + '/uploads/' + key, { headers: { Authorization: 'Bearer ' + access } });
  if (!res.ok) throw Error('Image unavailable');
  return URL.createObjectURL(await res.blob());
}
export type User = {
  id: string;
  role: 'ADMIN' | 'STUDENT';
  fullName: string;
  profileImageKey?: string;
  email: string;
  ageCategory: string;
  accountStatus: string;
};
export type Group = {
  id: string;
  name: string;
  category: string;
  description: string;
  introduction: string;
  status: string;
  coverImageKey?: string;
};
export type Lesson = {
  id: string;
  groupId: string;
  title: string;
  description: string;
  capacity: number;
  seriesId?: string;
  status: string;
  startTime: string;
  endTime: string;
  admissionOpensAt: string;
  isGroupMuted: boolean;
  independentPracticeEnabled: boolean;
  participants: number;
  pending: number;
  teachers: string[];
  alerts: number;
  request?: { id: string; status: string };
};
export type Person = { id: string; userId: string; userIdRef: User; isMicrophoneLocked: boolean };
export type Preferences = { music: boolean; echo: boolean; silent: boolean };
export const date = (s: string) =>
  new Date(s).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Nairobi',
  }) + ' EAT';
