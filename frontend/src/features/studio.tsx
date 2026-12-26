'use client';
import { useState, useEffect, useRef } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { Bell, Plus, Lock, Users, ChevronRight, Clock, Search, ArrowRight, LogOut } from 'lucide-react';
import { Button as B } from '@/components/ui/button';
import { Avatar, Brand, Cover } from '@/components/brand';
import {
  act,
  api,
  cache,
  clock,
  dataAt,
  date,
  Group,
  Lesson,
  Person,
  Preferences,
  refresh,
  setAccess,
  showError,
  subscribe,
  sync,
  User,
} from '@/lib/api';
import Auth from './auth';
import {
  Modal,
  Editor,
  Requests,
  Reports,
  Students,
  Activity,
  Connections,
  Profile,
} from './management';
import { join, Live, People, Prepare, Session } from './classroom';

export default function Studio() {
  const [signed, set] = useState<boolean>(),
    [notice, tell] = useState('');
  useEffect(() => {
    const message = (e: Event) => tell((e as CustomEvent).detail),
      out = () => set(false);
    window.addEventListener('notice', message);
    window.addEventListener('signed-out', out);
    void refresh()
      .then(() => set(true))
      .catch(() => set(false));
    return () => {
      window.removeEventListener('notice', message);
      window.removeEventListener('signed-out', out);
    };
  }, []);
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => tell(''), 6000);
      return () => clearTimeout(t);
    }
  }, [notice]);
  useEffect(() => {
    if (!signed) return;
    const timer = setInterval(
      () =>
        void refresh().catch(() => {
          if (navigator.onLine) showError('Could not renew session. Reconnecting…');
        }),
      780000,
    );
    return () => clearInterval(timer);
  }, [signed]);
  return (
    <QueryClientProvider client={cache}>
      {signed === undefined ? (
        <div className="splash">
          <Brand />
        </div>
      ) : signed ? (
        <Home
          out={() => {
            setAccess('');
            set(false);
            history.replaceState(null, '', '/login');
          }}
        />
      ) : (
        <Auth onLogin={() => set(true)} />
      )}
      {notice && (
        <button role="status" className="notice" onClick={() => tell('')}>
          {notice}
        </button>
      )}
    </QueryClientProvider>
  );
}
function Countdown({ m }: { m: Lesson }) {
  const [time, set] = useState(clock);
  useEffect(() => {
    const t = setInterval(() => set(clock()), 1000);
    return () => clearInterval(t);
  }, []);
  if (m.status === 'ACTIVE')
    return (
      <span className="pill">
        {m.teachers.length
          ? 'Teaching'
          : m.independentPracticeEnabled
            ? 'Independent practice'
            : 'Awaiting teacher'}
      </span>
    );
  const seconds = Math.max(0, Math.ceil((Date.parse(m.startTime) - time) / 1000));
  return (
    <span className="pill">
      <Clock size={14} />{' '}
      {seconds
        ? 'Starts in ' +
          [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
            .map((n) => String(n).padStart(2, '0'))
            .join(':')
        : 'Waiting for teacher'}
    </span>
  );
}
type Note = { id: string; text: string; readAt?: string; createdAt: string };
type Editing = { group?: Group; lesson?: Lesson; schedule: boolean };
function Home({ out }: { out: () => void }) {
  const me = dataAt<User>('/users/me');
  const groups = dataAt<Group[]>('/groups'),
    lessons = dataAt<Lesson[]>('/meetings');
  const notes = dataAt<Note[]>('/notifications'),
    preferences = dataAt<Preferences>('/users/me/preferences');
  dataAt('/health/live');
  const user = me.data,
    admin = user?.role === 'ADMIN';
  const { data: stats } = dataAt<{ students: number }>('/admin/dashboard', admin);
  const [tab, select] = useState('Classrooms'),
    [selected, pick] = useState(''),
    [filter, search] = useState(''),
    [category, choose] = useState('');
  const [editing, edit] = useState<Editing>(),
    [preparing, prepare] = useState<Lesson>();
  const [session, setSession] = useState<Session>(),
    [connecting, wait] = useState(false),
    [silent, silence] = useState(false);
  const current = useRef<Session | undefined>(undefined);
  const all = lessons.data || [],
    live = all.find((m) => m.id === session?.id && m.status === 'ACTIVE');
  const prefs = preferences.data || { music: false, echo: true, silent: false };
  const available =
    groups.data?.filter(
      (g) =>
        (!category || g.category === category) && g.name.toLowerCase().includes(filter.toLowerCase()),
    ) || [];
  const group = available.find((g) => g.id === selected) || (!admin ? available[0] : undefined);
  const pending = all.reduce((n, m) => n + m.pending, 0),
    alerts = all.reduce((n, m) => n + m.alerts, 0);
  const unread = notes.data?.filter((n) => !n.readAt).length || 0;
  const nav = admin ? ['Classrooms', 'Requests', 'Students', 'Reports', 'Activity'] : ['Classrooms'];
  async function leave() {
    const s = current.current;
    current.current = undefined;
    setSession(undefined);
    subscribe('');
    silence(false);
    if (s) {
      await s.room.disconnect(true);
      await act('/meetings/' + s.id + '/leave');
    }
  }
  useEffect(
    () => () => {
      void current.current?.room.disconnect(true);
    },
    [],
  );
  useEffect(() => {
    if (session && lessons.data && !live) void leave();
  }, [live, session, lessons.data]);
  useEffect(() => {
    if (!user) return;
    function restore() {
      const [, role, slug, id] = location.pathname.split('/');
      const tabs = [
        'Classrooms',
        'Notifications',
        'Profile',
        ...(user?.role === 'ADMIN' ? ['Requests', 'Students', 'Reports', 'Activity'] : []),
      ];
      const target = tabs.find((t) => t.toLowerCase() === slug);
      select(target || 'Classrooms');
      pick(slug === 'groups' && id ? id : '');
      search('');
      choose('');
      if (role !== user?.role.toLowerCase())
        history.replaceState(null, '', '/' + user?.role.toLowerCase() + '/dashboard');
    }
    restore();
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [user?.role]);
  if (me.error || groups.error || lessons.error)
    return (
      <div className="splash">
        <p>Unable to reach the classroom.</p>
        <B onClick={() => sync()}>Retry</B>
        <B onClick={out}>Sign out</B>
      </div>
    );
  if (!user || !groups.data || !lessons.data)
    return (
      <div className="splash">
        <Brand />
      </div>
    );
  const prefix = '/' + user.role.toLowerCase() + '/';
  function open(tab: string) {
    select(tab);
    pick('');
    search('');
    choose('');
    history.pushState(null, '', prefix + (tab === 'Classrooms' ? 'dashboard' : tab.toLowerCase()));
  }
  function view(id: string) {
    pick(id);
    history.pushState(null, '', prefix + (id ? 'groups/' + id : 'dashboard'));
  }
  const signOut = async () => {
    await leave();
    await act('/auth/logout');
    out();
  };
  const first = (g: Group) =>
    all.find((m) => m.groupId === g.id && m.status === 'ACTIVE') || all.find((m) => m.groupId === g.id);
  return (
    <>
      <header>
        <div className="bar">
          <Brand />
          <nav>
            {nav.map((name) => (
              <button
                key={name}
                aria-current={tab === name ? 'page' : undefined}
                onClick={() => open(name)}
              >
                {name}
                {name === 'Requests' && pending
                  ? ' (' + pending + ')'
                  : name === 'Reports' && alerts
                    ? ' (' + alerts + ')'
                    : ''}
              </button>
            ))}
          </nav>
          <div className="actions">
            <B
              size="icon"
              variant="ghost"
              aria-label={'Notifications, ' + unread + ' unread'}
              onClick={() => open('Notifications')}
            >
              <Bell size={20} />
              {unread > 0 && <sup>{unread}</sup>}
            </B>
            <button className="avatar" aria-label="Profile" onClick={() => open('Profile')}>
              <Avatar file={user.profileImageKey} name={user.fullName} />
            </button>
            <B variant="ghost" size="icon" aria-label="Sign out" onClick={signOut}>
              <LogOut size={18} />
            </B>
          </div>
        </div>
      </header>
      <main className="wrap">
        {admin && alerts > 0 && (
          <button className="alert" onClick={() => open('Reports')}>
            {alerts} open safety or assistance {alerts === 1 ? 'request' : 'requests'} · Review
          </button>
        )}
        {session && live && (
          <Live
            session={session}
            user={user}
            m={live}
            leave={leave}
            prefs={prefs}
            silenced={silent}
            silence={() => silence(!silent)}
          />
        )}
        {connecting && <p role="status">Connecting to the classroom…</p>}
        <div className="heading">
          <div>
            <p className="eyebrow">
              {admin ? 'Administrator' : 'Student'} · {user.fullName}
            </p>
            <h1>
              {tab !== 'Classrooms' ? tab : admin ? group?.name || 'Classrooms' : 'Explore lessons'}
            </h1>
          </div>
          {admin && tab === 'Classrooms' && (
            <div className="actions">
              {group ? (
                <>
                  <B variant="outline" onClick={() => view('')}>
                    All classrooms
                  </B>
                  <B onClick={() => edit({ group, schedule: false })}>Edit group</B>
                </>
              ) : (
                <B onClick={() => edit({ schedule: false })}>
                  <Plus size={17} />
                  New group
                </B>
              )}
            </div>
          )}
        </div>
        {tab === 'Classrooms' ? (
          <>
            {admin && !group && (
              <section className="stats">
                {[
                  ['Students', stats?.students ?? '–'],
                  ['Groups', groups.data.length],
                  ['Active', all.filter((m) => m.status === 'ACTIVE').length],
                  ['Pending', pending],
                ].map(([label, value]) => (
                  <div key={label}>
                    <small>{label}</small>
                    <strong>{value}</strong>
                  </div>
                ))}
              </section>
            )}
            {(!admin || !group) && (
              <div className="filters">
                <label>
                  <Search size={17} />
                  <input
                    aria-label="Search groups"
                    value={filter}
                    placeholder="Search groups"
                    onChange={(e) => {
                      pick('');
                      search(e.target.value);
                    }}
                  />
                </label>
                <select
                  value={category}
                  aria-label="Filter by category"
                  onChange={(e) => {
                    pick('');
                    choose(e.target.value);
                  }}
                >
                  <option value="">All categories</option>
                  {[...new Set(groups.data.map((g) => g.category))].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </div>
            )}
            {!available.length && <p>No matching groups.</p>}
            {admin && !group ? (
              <section className="cards">
                {available.map((g) => {
                  const m = first(g);
                  return (
                    <article key={g.id}>
                      <Cover name={g.name} file={g.coverImageKey} />
                      <div className="p-5">
                        <small>{g.category}</small>
                        <h2>{g.name}</h2>
                        {m ? (
                          <>
                            <Countdown m={m} />
                            <p className="mt-3">
                              {m.teachers.join(', ') || 'No administrator'} ·{' '}
                              {session?.id === m.id
                                ? silent
                                  ? 'Silenced'
                                  : 'Audio on'
                                : 'Disconnected'}
                            </p>
                            <div className="actions text-sm my-3">
                              <Users size={16} />
                              {m.participants} present · {m.pending} pending{' '}
                              {m.isGroupMuted && (
                                <>
                                  <Lock size={14} />
                                  Locked
                                </>
                              )}
                              {m.alerts > 0 && <b>{m.alerts} alerts</b>}
                            </div>
                          </>
                        ) : (
                          <p className="my-4">
                            {g.status === 'ACTIVE' ? 'No meeting scheduled' : 'Inactive'} · 0 present ·
                            0 pending
                          </p>
                        )}
                        <div className="actions mt-auto">
                          <B variant="outline" size="sm" onClick={() => view(g.id)}>
                            Manage <ChevronRight size={15} />
                          </B>
                          {!m && g.status === 'ACTIVE' && (
                            <B size="sm" onClick={() => edit({ group: g, schedule: true })}>
                              Schedule
                            </B>
                          )}
                          {m?.status === 'ACTIVE' && session?.id !== m.id && (
                            <B size="sm" disabled={connecting} onClick={() => prepare(m)}>
                              Enter
                            </B>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </section>
            ) : (
              group && (
                <div className={admin ? '' : 'browse'}>
                  {!admin && (
                    <aside>
                      {available.map((g) => (
                        <button
                          key={g.id}
                          aria-current={group.id === g.id ? 'page' : undefined}
                          onClick={() => view(g.id)}
                        >
                          {g.name}
                          <ChevronRight size={16} />
                        </button>
                      ))}
                    </aside>
                  )}
                  <section>
                    <article className="intro">
                      <Cover file={group.coverImageKey} name={group.name} />
                      <div className="p-6">
                        <small>{group.category}</small>
                        <h2>{group.name}</h2>
                        <b>{group.introduction}</b>
                        <p>{group.description}</p>
                      </div>
                    </article>
                    <div className="heading mt-7">
                      <h2>Lesson schedule</h2>
                      {admin && group.status === 'ACTIVE' && (
                        <B onClick={() => edit({ group, schedule: true })}>
                          <Plus size={16} />
                          Schedule
                        </B>
                      )}
                    </div>
                    {!all.some((m) => m.groupId === group.id) && <p>No lessons scheduled.</p>}
                    {all
                      .filter((m) => m.groupId === group.id)
                      .map((m) => (
                        <LessonRow
                          key={m.id}
                          m={m}
                          user={user}
                          edit={() => edit({ group, lesson: m, schedule: true })}
                          enter={() => prepare(m)}
                          disabled={connecting || session?.id === m.id}
                        />
                      ))}
                  </section>
                </div>
              )
            )}
          </>
        ) : (
          <div className="panel">
            {admin && tab === 'Requests' && <Requests />}
            {admin && tab === 'Students' && <Students />}
            {admin && tab === 'Reports' && <Reports />}
            {admin && tab === 'Activity' && <Activity />}
            {tab === 'Profile' && <Profile user={user} logout={signOut} />}
            {tab === 'Notifications' && (
              <>
                <B variant="outline" onClick={() => act('/notifications/read-all', {}, 'PATCH')}>
                  Mark all read
                </B>
                {notes.data?.map((n) => (
                  <div key={n.id} className="line">
                    <div>
                      <p>{n.text}</p>
                      <small>{date(n.createdAt)}</small>
                    </div>
                    {!n.readAt && (
                      <B size="sm" onClick={() => act('/notifications/' + n.id + '/read', {}, 'PATCH')}>
                        Mark read
                      </B>
                    )}
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </main>
      {editing && <Editor {...editing} close={() => edit(undefined)} />}
      {preparing && (
        <Prepare
          lesson={preparing}
          prefs={prefs}
          close={() => prepare(undefined)}
          enter={async (d) => {
            prepare(undefined);
            wait(true);
            try {
              await leave();
              const next = await join(preparing.id, d, () => {
                setSession(undefined);
                current.current = undefined;
                showError('Disconnected. Rejoin from the lesson schedule.');
              });
              current.current = next;
              setSession(next);
              window.scrollTo({ top: 0 });
              void act(
                '/users/me/preferences',
                { music: d.music, echo: d.echo, silent: prefs.silent },
                'PATCH',
              );
            } catch (err) {
              showError(err);
            } finally {
              wait(false);
            }
          }}
        />
      )}
    </>
  );
}
function LessonRow({
  m,
  user,
  edit,
  enter,
  disabled,
}: {
  m: Lesson;
  user: User;
  edit: () => void;
  enter: () => void;
  disabled: boolean;
}) {
  const admin = user.role === 'ADMIN',
    active = m.status === 'ACTIVE',
    path = '/admin/meetings/' + m.id + '/',
    r = m.request;
  const people = dataAt<Person[]>('/meetings/' + m.id + '/participants', admin && active);
  return (
    <article className="panel mb-4">
      <div className="line">
        <div>
          <h3>{m.title}</h3>
          <p>
            {date(m.startTime)} – {date(m.endTime)}
          </p>
        </div>
        <Countdown m={m} />
      </div>
      <p>{m.description}</p>
      <p className="sub">
        {m.status === 'UPCOMING'
          ? 'Requests open ' + date(m.admissionOpensAt)
          : m.status === 'OPEN'
            ? 'Admission open'
            : m.teachers.length
              ? 'Teaching · ' + m.teachers.join(', ')
              : 'No administrator present'}
      </p>
      <div className="actions mt-4">
        {admin ? (
          <>
            <B variant="outline" onClick={edit}>
              Edit
            </B>
            {!active ? (
              <>
                <B onClick={() => act(path + 'start')}>Start lesson</B>
                <B
                  variant="outline"
                  onClick={() => {
                    if (confirm('Cancel this lesson?')) void act('/meetings/' + m.id + '/cancel');
                  }}
                >
                  Cancel lesson
                </B>
              </>
            ) : (
              <>
                <B onClick={enter} disabled={disabled}>
                  Enter classroom
                </B>
                <B
                  variant="outline"
                  onClick={() => act(path + (m.isGroupMuted ? 'unmute-all' : 'mute-all'))}
                >
                  {m.isGroupMuted ? 'Release microphones' : 'Lock microphones'}
                </B>
                <B variant="outline" onClick={() => act(path + 'extend', { minutes: 15 })}>
                  Extend 15 min
                </B>
                <B
                  variant="danger"
                  onClick={() => {
                    if (confirm('End this lesson for everyone?')) void act(path + 'end');
                  }}
                >
                  End lesson
                </B>
              </>
            )}
          </>
        ) : (
          <>
            {r && <b className="capitalize">{r.status.toLowerCase()}</b>}
            {(!r || r.status === 'CANCELLED') && (
              <B
                disabled={m.status === 'UPCOMING'}
                onClick={() => act('/meetings/' + m.id + '/requests')}
              >
                Request admission
              </B>
            )}
            {r?.status === 'PENDING' && (
              <B variant="outline" onClick={() => act('/requests/' + r.id, {}, 'DELETE')}>
                Cancel request
              </B>
            )}
            {r?.status === 'APPROVED' && (
              <B
                disabled={disabled || !active || (!m.independentPracticeEnabled && !m.teachers.length)}
                onClick={enter}
              >
                Join classroom
                <ArrowRight size={16} />
              </B>
            )}
          </>
        )}
      </div>
      {admin && m.status !== 'UPCOMING' && (
        <details className="mt-4">
          <summary>Manage participants · {m.pending} pending</summary>
          <Requests id={m.id} />
          {active && (
            <>
              <People people={people.data || []} m={m} admin user={user} />
              <Connections id={m.id} />
            </>
          )}
        </details>
      )}
    </article>
  );
}
