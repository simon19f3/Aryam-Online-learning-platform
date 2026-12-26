import { useState, ReactNode } from 'react';
import { Button as B } from '@/components/ui/button';
import { act, api, dataAt, date, Group, Lesson, User, showError, sync, upload } from '@/lib/api';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

export function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/40 z-30" />
        <Dialog.Content className="modal">
          <div className="flex justify-between gap-4 items-center mb-5">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close aria-label="Close">
              <X />
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">{title}</Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
const inputTime = (s: string) => new Date(Date.parse(s) + 10800000).toISOString().slice(0, 16);
export function Editor({
  group,
  lesson,
  schedule,
  close,
}: {
  group?: Group;
  lesson?: Lesson;
  schedule: boolean;
  close: () => void;
}) {
  const [saving, set] = useState(false),
    [error, fail] = useState('');
  const initial = new Date(Date.now() + 3600000);
  return (
    <Modal
      title={
        schedule
          ? lesson
            ? 'Edit lesson'
            : 'Schedule lesson'
          : group
            ? 'Edit group'
            : 'New music group'
      }
      close={close}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          set(true);
          try {
            const body: Record<string, unknown> = Object.fromEntries(data);
            let path = '/groups' + (group ? '/' + group.id : ''),
              method = group ? 'PATCH' : 'POST';
            if (schedule) {
              const weeks = Number(body.weeks || 1);
              delete body.weeks;
              for (const k of ['startTime', 'endTime'])
                if (body[k]) body[k] = new Date(body[k] + ':00+03:00').toISOString();
              body.capacity = Number(body.capacity);
              body.independentPracticeEnabled = data.has('independentPracticeEnabled');
              path = lesson
                ? body.series
                  ? '/admin/meeting-series/' + lesson.seriesId
                  : '/meetings/' + lesson.id
                : weeks > 1
                  ? '/admin/meeting-series'
                  : '/meetings';
              delete body.series;
              if (!lesson) {
                body.groupId = group!.id;
                if (weeks > 1) body.weeks = weeks;
              }
              method = lesson ? 'PATCH' : 'POST';
            } else {
              const file = data.get('cover') as File;
              delete body.cover;
              if (file.size) body.coverImageKey = await upload(file);
            }
            await api(path, method, body);
            void sync();
            close();
          } catch (err) {
            fail((err as Error).message);
          } finally {
            set(false);
          }
        }}
      >
        {schedule ? (
          <>
            <label>
              Lesson title
              <input name="title" required defaultValue={lesson?.title || group?.name + ' lesson'} />
            </label>
            {lesson?.status !== 'ACTIVE' && (
              <>
                <label>
                  Start · Nairobi time
                  <input
                    type="datetime-local"
                    required
                    name="startTime"
                    defaultValue={inputTime(lesson?.startTime || initial.toISOString())}
                  />
                </label>
                <label>
                  End · Nairobi time
                  <input
                    type="datetime-local"
                    required
                    name="endTime"
                    defaultValue={inputTime(
                      lesson?.endTime || new Date(+initial + 3600000).toISOString(),
                    )}
                  />
                </label>
              </>
            )}
            <label>
              Student capacity
              <input
                type="number"
                required
                name="capacity"
                min={1}
                max={1000}
                defaultValue={lesson?.capacity || 30}
              />
            </label>
            {!lesson && (
              <label>
                Weekly lessons (1 for a single lesson)
                <input type="number" required name="weeks" defaultValue={1} min={1} max={52} />
              </label>
            )}
            <label>
              <input
                type="checkbox"
                name="independentPracticeEnabled"
                defaultChecked={lesson?.independentPracticeEnabled ?? true}
              />{' '}
              Allow independent practice
            </label>
            {lesson?.seriesId && lesson.status === 'UPCOMING' && (
              <label>
                <input type="checkbox" name="series" /> Apply to all upcoming lessons in series,
                starting at this date
              </label>
            )}
          </>
        ) : (
          <>
            <label>
              Group name
              <input name="name" required defaultValue={group?.name} />
            </label>
            <label>
              Category
              <input name="category" required defaultValue={group?.category} />
            </label>
            <label>
              Introduction
              <textarea name="introduction" required defaultValue={group?.introduction} />
            </label>
            <label>
              Cover image
              <input name="cover" type="file" accept="image/jpeg,image/png,image/webp" />
            </label>
            <label>
              Status
              <select name="status" defaultValue={group?.status}>
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
              </select>
            </label>
          </>
        )}
        <label>
          Description
          <textarea
            name="description"
            required={!schedule}
            defaultValue={schedule ? lesson?.description : group?.description}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <B disabled={saving}>Save</B>
      </form>
      {!schedule && group && (
        <B
          className="mt-4"
          variant="danger"
          onClick={async () => {
            if (confirm('Archive this group?') && (await act('/groups/' + group.id, {}, 'DELETE')))
              close();
          }}
        >
          Archive group
        </B>
      )}
    </Modal>
  );
}
type Admission = {
  id: string;
  status: string;
  meetingId: string;
  userIdRef: User;
  meetingIdRef: { title: string };
};
export function Requests({ id }: { id?: string }) {
  const { data } = dataAt<Admission[]>('/admin/requests');
  const rows = data?.filter((r) => !id || id === r.meetingId);
  return (
    <section>
      <h3>Admission requests</h3>
      {!rows?.length && <p className="sub">No requests yet.</p>}
      {rows?.map((r) => (
        <div className="line" key={r.id}>
          <div>
            <b>{r.userIdRef.fullName}</b>
            <p>
              {r.meetingIdRef.title} · {r.status.toLowerCase()}
            </p>
          </div>
          {(r.status === 'PENDING'
            ? ['approve', 'reject']
            : r.status === 'APPROVED'
              ? ['revoke']
              : ['reopen']
          ).map((action) => (
            <B
              key={action}
              size="sm"
              className="capitalize"
              variant={action === 'approve' ? 'default' : 'outline'}
              onClick={() => act('/admin/requests/' + r.id + '/' + action)}
            >
              {action}
            </B>
          ))}
        </div>
      ))}
    </section>
  );
}
type Report = {
  id: string;
  reportedByRef: User;
  reportedParticipantIdRef?: { userIdRef: User };
  meetingIdRef: { title: string };
  description: string;
  status: string;
  createdAt: string;
};
export function Reports() {
  const { data } = dataAt<Report[]>('/admin/reports');
  return (
    <>
      <h3>Safety & assistance</h3>
      {!data?.length && <p>No reports.</p>}
      {data?.map((r) => (
        <div className="line" key={r.id}>
          <div>
            <b>
              {r.meetingIdRef.title} · {r.status}
            </b>
            <p>
              {date(r.createdAt)} · {r.reportedByRef.fullName}{' '}
              {r.reportedParticipantIdRef &&
                'reported ' + r.reportedParticipantIdRef.userIdRef.fullName}
            </p>
            <p>{r.description}</p>
          </div>
          <B
            size="sm"
            onClick={() =>
              act(
                '/admin/reports/' + r.id,
                {
                  status:
                    r.status === 'OPEN' ? 'REVIEWING' : r.status === 'REVIEWING' ? 'RESOLVED' : 'OPEN',
                },
                'PATCH',
              )
            }
          >
            {r.status === 'OPEN' ? 'Review' : r.status === 'REVIEWING' ? 'Resolve' : 'Reopen'}
          </B>
        </div>
      ))}
    </>
  );
}
export function Students() {
  const { data } = dataAt<User[]>('/admin/students');
  const [id, select] = useState('');
  const { data: consents } = dataAt<{ id: string; status: string; policyVersion: string }[]>(
    '/admin/students/' + id + '/consents',
    !!id,
  );
  return (
    <>
      <h3>Students</h3>
      {data?.map((s) => {
        const path = '/admin/students/' + s.id;
        return (
          <div key={s.id} className="line">
            <div>
              <b>{s.fullName}</b>
              <p>
                {s.email} · {s.ageCategory} · {s.accountStatus}
              </p>
            </div>
            <B
              variant="outline"
              size="sm"
              onClick={() => {
                const fullName = prompt('Student name', s.fullName);
                if (fullName) void act(path, { fullName }, 'PATCH');
              }}
            >
              Rename
            </B>
            <B
              variant="outline"
              size="sm"
              onClick={() => act(path + (s.accountStatus === 'ACTIVE' ? '/suspend' : '/reactivate'))}
            >
              {s.accountStatus === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
            </B>
            {s.ageCategory === 'MINOR' && (
              <B size="sm" onClick={() => select(s.id)}>
                Consent
              </B>
            )}
            <B
              variant="danger"
              size="sm"
              onClick={() => {
                if (confirm('Permanently anonymize ' + s.fullName + ' and erase their messages?'))
                  void act(path, {}, 'DELETE');
              }}
            >
              Anonymize
            </B>
          </div>
        );
      })}
      {id && (
        <Modal title="Guardian authorization" close={() => select('')}>
          {consents?.map((c) => (
            <p key={c.id}>
              {c.policyVersion} · {c.status}
            </p>
          ))}
          <p>Record verification only after checking the school’s authorization records.</p>
          <div className="actions">
            {['VERIFIED', 'REVOKED'].map((status) => (
              <B
                key={status}
                onClick={() => {
                  const policyVersion = prompt('School policy version');
                  if (policyVersion)
                    void act('/admin/students/' + id + '/consents', { status, policyVersion });
                }}
              >
                {status === 'VERIFIED' ? 'Verify' : 'Revoke'}
              </B>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}
export function Activity() {
  const { data } =
    dataAt<{ id: string; actorIdRef?: User; action: string; createdAt: string; target: string }[]>(
      '/admin/activity',
    );
  const { data: history } = dataAt<Lesson[]>('/admin/history');
  const [id, set] = useState('');
  return (
    <>
      <h3>Connection records</h3>
      <select value={id} onChange={(e) => set(e.target.value)}>
        <option value="">Choose an ended lesson</option>
        {history?.map((m) => (
          <option key={m.id} value={m.id}>
            {m.title} · {date(m.startTime)}
          </option>
        ))}
      </select>
      {id && <Connections id={id} />}
      <h3 className="mt-6">Administrative activity</h3>
      {data?.map((a) => (
        <div className="line" key={a.id}>
          <div>
            <b>
              {a.actorIdRef?.fullName || 'System'} · {a.action}
            </b>
            <p>
              {date(a.createdAt)} · {a.target}
            </p>
          </div>
        </div>
      ))}
    </>
  );
}
export function Connections({ id }: { id: string }) {
  const { data } = dataAt<
    {
      id: string;
      participantIdRef: { userIdRef: User };
      joinedAt: string;
      leftAt?: string;
      disconnectReason?: string;
    }[]
  >('/admin/meetings/' + id + '/connections');
  return (
    <>
      {data?.map((r) => (
        <p key={r.id}>
          {r.participantIdRef.userIdRef.fullName} · {date(r.joinedAt)} –{' '}
          {r.leftAt ? date(r.leftAt) : 'connected'} {r.disconnectReason}
        </p>
      ))}
    </>
  );
}
export function Profile({ user, logout }: { user: User; logout: () => void }) {
  return (
    <>
      <h3>Profile</h3>
      <p>{user.email}</p>
      <form
        className="my-6"
        onSubmit={async (e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget),
            file = data.get('photo') as File;
          try {
            if (
              await act(
                '/users/me',
                {
                  fullName: data.get('fullName'),
                  profileImageKey: file.size ? await upload(file) : undefined,
                },
                'PATCH',
              )
            )
              showError('Profile saved');
          } catch (err) {
            showError(err);
          }
        }}
      >
        <label>
          Display name
          <input name="fullName" required defaultValue={user.fullName} />
        </label>
        <label>
          Photo
          <input type="file" name="photo" accept="image/jpeg,image/png,image/webp" />
        </label>
        <B>Save profile</B>
      </form>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await act('/users/me/password', Object.fromEntries(new FormData(e.currentTarget)), 'PATCH')
          )
            logout();
        }}
      >
        <label>
          Current password
          <input type="password" name="currentPassword" required />
        </label>
        <label>
          New password
          <input type="password" name="password" minLength={12} required />
        </label>
        <B>Change password</B>
      </form>
      <B
        variant="outline"
        className="mt-5"
        onClick={async () => {
          if (await act('/auth/logout-all')) logout();
        }}
      >
        Sign out everywhere
      </B>
    </>
  );
}
