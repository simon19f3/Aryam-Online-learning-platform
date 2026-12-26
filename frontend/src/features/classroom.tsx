import { useEffect, useRef, useState } from 'react';
import {
  Room,
  RoomEvent,
  Track,
  Participant,
  AudioPresets,
  ConnectionState,
  DisconnectReason,
} from 'livekit-client';
import { Camera, Mic, MonitorUp, Volume2, VolumeX, Music2, LogOut } from 'lucide-react';
import { Button as B } from '@/components/ui/button';
import {
  act,
  api,
  Lesson,
  Person,
  User,
  dataAt,
  Preferences,
  showError,
  subscribe,
  sync,
  date,
} from '@/lib/api';
import { Modal, Requests } from './management';

import { constraints, type Devices } from '@/lib/capture';
export function Prepare({
  lesson,
  close,
  enter,
  prefs,
}: {
  lesson: Lesson;
  close: () => void;
  enter: (d: Devices) => void;
  prefs: Preferences;
}) {
  const [d, set] = useState<Devices>({
    audio: '',
    video: '',
    output: '',
    mic: false,
    camera: false,
    ...prefs,
  });
  const [devices, list] = useState<MediaDeviceInfo[]>([]),
    [status, note] = useState('Devices off. Enable a device to preview it.');
  const preview = useRef<HTMLVideoElement>(null),
    meter = useRef<HTMLMeterElement>(null);
  useEffect(() => {
    let active = true,
      stream: MediaStream | undefined,
      context: AudioContext | undefined,
      frame = 0;
    async function run() {
      if (!navigator.mediaDevices) {
        note('Use HTTPS or localhost to access devices.');
        return;
      }
      if (d.mic || d.camera) {
        note('Waiting for device permission…');
        stream = await navigator.mediaDevices.getUserMedia({
          audio: d.mic ? constraints(d) : false,
          video: d.camera ? { deviceId: d.video || undefined } : false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (preview.current) preview.current.srcObject = stream;
        if (d.mic) {
          context = new AudioContext();
          const analyser = context.createAnalyser();
          context.createMediaStreamSource(stream).connect(analyser);
          const buf = new Uint8Array(analyser.frequencyBinCount);
          function tick() {
            analyser.getByteFrequencyData(buf);
            if (meter.current) meter.current.value = Math.max(...buf);
            frame = requestAnimationFrame(tick);
          }
          tick();
        }
        note('Permission granted. Play a note to check the input level.');
      } else note('Devices off. Enable a device to preview it.');
      list(await navigator.mediaDevices.enumerateDevices());
    }
    void run().catch((e) => {
      if (active) note('Device unavailable. Check your browser permissions. ' + e.message);
    });
    return () => {
      active = false;
      stream?.getTracks().forEach((t) => t.stop());
      cancelAnimationFrame(frame);
      void context?.close();
    };
  }, [d]);
  return (
    <Modal title={'Join ' + lesson.title} close={close}>
      <div className="space-y-4">
        <video
          className="w-full rounded-xl bg-[#183732] aspect-video"
          ref={preview}
          muted
          autoPlay
          playsInline
        />
        <p className="sub">
          {navigator.onLine ? 'Online' : 'Offline'} · {status}
        </p>
        <meter className="w-full" aria-label="Microphone input" max="255" ref={meter} />
        {(['audio', 'video', 'output'] as const).map((k, i) =>
          k === 'output' && !('setSinkId' in HTMLMediaElement.prototype) ? null : (
            <label className="block" key={k}>
              {['Microphone', 'Camera', 'Speaker'][i]}
              <select value={d[k]} onChange={(e) => set({ ...d, [k]: e.target.value })}>
                <option value="">System default</option>
                {devices
                  .filter(
                    (v) => v.kind === ['audioinput', 'videoinput', 'audiooutput'][i] && v.deviceId,
                  )
                  .map((v, j) => (
                    <option key={v.deviceId} value={v.deviceId}>
                      {v.label || 'Device ' + (j + 1)}
                    </option>
                  ))}
              </select>
            </label>
          ),
        )}
        {(['mic', 'camera', 'music', 'echo'] as const).map((k, i) =>
          k === 'echo' && !d.music ? null : (
            <label key={k} className="block">
              <input type="checkbox" checked={d[k]} onChange={() => set({ ...d, [k]: !d[k] })} />{' '}
              {
                [
                  'Microphone on',
                  'Camera on',
                  'Music mode · headphones recommended',
                  'Echo cancellation',
                ][i]
              }
            </label>
          ),
        )}
        <B className="w-full" disabled={!navigator.onLine} onClick={() => enter(d)}>
          Join classroom
        </B>
      </div>
    </Modal>
  );
}
function Tile({
  participant: p,
  muted,
  output,
  screen = false,
}: {
  participant: Participant;
  muted: boolean;
  output: string;
  screen?: boolean;
}) {
  const video = useRef<HTMLVideoElement>(null),
    audio = useRef<HTMLAudioElement>(null);
  const v = p.getTrackPublication(screen ? Track.Source.ScreenShare : Track.Source.Camera);
  const a = p.getTrackPublication(screen ? Track.Source.ScreenShareAudio : Track.Source.Microphone);
  const vt = v?.track,
    at = a?.track;
  useEffect(() => {
    const el = video.current;
    if (!el || !vt) return;
    vt.attach(el);
    return () => {
      vt.detach(el);
    };
  }, [vt]);
  useEffect(() => {
    const el = audio.current;
    if (!el || !at || p.isLocal) return;
    at.attach(el);
    if (output && el.setSinkId) void el.setSinkId(output).catch(showError);
    return () => {
      at.detach(el);
    };
  }, [at, p, output]);
  return (
    <div
      data-local={p.isLocal}
      className={'tile ' + (p.isSpeaking ? 'speaking ' : '') + (screen ? 'screen' : '')}
    >
      <video ref={video} muted autoPlay playsInline className={!vt || v?.isMuted ? 'invisible' : ''} />
      {(!vt || v?.isMuted) && <strong>{p.name?.slice(0, 1)}</strong>}
      <audio ref={audio} autoPlay muted={muted || p.isLocal} />
      <small>
        {p.name} {p.isLocal ? '(you)' : ''} · {a?.isMuted || !at ? 'Muted' : 'Audio on'} ·{' '}
        {p.connectionQuality}
      </small>
    </div>
  );
}
type Message = {
  id: string;
  message: string;
  createdAt: string;
  senderIdRef: User;
  messageType: string;
};
function Chat({ m, admin, prefs }: { m: Lesson; admin: boolean; prefs: Preferences }) {
  const path = '/meetings/' + m.id + '/messages';
  const messages = dataAt<Message[]>(path, true, 5000);
  const [broadcast, toggle] = useState(false),
    [silent, mute] = useState(prefs.silent),
    [unread, set] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function incoming() {
      set((n) => n + 1);
      if (!silent) {
        const ctx = new AudioContext(),
          osc = ctx.createOscillator(),
          gain = ctx.createGain();
        gain.gain.value = 0.035;
        osc.connect(gain).connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.1);
        osc.onended = () => void ctx.close();
      }
    }
    window.addEventListener('new-chat', incoming);
    return () => window.removeEventListener('new-chat', incoming);
  }, [silent]);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [messages.data]);
  return (
    <section onFocus={() => set(0)}>
      <h3>Class chat {unread > 0 ? '(' + unread + ')' : ''}</h3>
      <label>
        <input
          type="checkbox"
          checked={silent}
          onChange={() => {
            mute(!silent);
            void act(
              '/users/me/preferences',
              { music: prefs.music, echo: prefs.echo, silent: !silent },
              'PATCH',
            );
          }}
        />{' '}
        Silence chat sounds
      </label>
      <div className="chat" ref={box}>
        {messages.data?.map((row) => (
          <div key={row.id} className={row.messageType === 'ANNOUNCEMENT' ? 'announcement' : ''}>
            <b>{row.senderIdRef.fullName}</b> <small>{date(row.createdAt)}</small>
            <p>{row.message}</p>
            {admin && (
              <button className="link" onClick={() => act('/messages/' + row.id, {}, 'DELETE')}>
                Remove message
              </button>
            )}
          </div>
        ))}
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const message = new FormData(form).get('message');
          if (await act(broadcast ? '/admin/meetings/' + m.id + '/broadcast' : path, { message }))
            form.reset();
        }}
      >
        <input
          aria-label="Class message"
          placeholder="Message everyone"
          name="message"
          required
          maxLength={2000}
        />
        {admin && (
          <label>
            <input checked={broadcast} type="checkbox" onChange={() => toggle(!broadcast)} />{' '}
            Announcement
          </label>
        )}
        <B size="sm" disabled={messages.isError}>
          Send
        </B>
      </form>
    </section>
  );
}
export type Session = { room: Room; id: string; devices: Devices };
export async function join(id: string, d: Devices, onExit: () => void) {
  const room = new Room({
    adaptiveStream: true,
    dynacast: true,
    audioCaptureDefaults: constraints(d),
    videoCaptureDefaults: { deviceId: d.video || undefined },
    publishDefaults: {
      audioPreset: d.music ? AudioPresets.musicHighQualityStereo : AudioPresets.speech,
      forceStereo: d.music,
      dtx: !d.music,
    },
  });
  const { token } = await api<{ token: string }>('/meetings/' + id + '/token', 'POST', {});
  try {
    await room.connect(process.env.NEXT_PUBLIC_LIVEKIT_URL || 'ws://localhost:7880', token);
    room.once(RoomEvent.Disconnected, (reason) => {
      if (reason !== DisconnectReason.CLIENT_INITIATED) onExit();
    });
    if (d.mic) await room.localParticipant.setMicrophoneEnabled(true).catch(showError);
    if (d.camera) await room.localParticipant.setCameraEnabled(true).catch(showError);
    subscribe(id);
    void sync();
    return { id, room, devices: d };
  } catch (e) {
    await room.disconnect(true);
    await act('/meetings/' + id + '/leave');
    throw e;
  }
}
export function Live({
  session,
  user,
  m,
  leave,
  prefs,
  silenced,
  silence,
}: {
  session: Session;
  user: User;
  m: Lesson;
  leave: () => void;
  prefs: Preferences;
  silenced: boolean;
  silence: () => void;
}) {
  const { room, devices } = session,
    local = room.localParticipant,
    admin = user.role === 'ADMIN';
  const [, redraw] = useState(0),
    [music, setMusic] = useState(devices.music);
  const participants = dataAt<Person[]>('/meetings/' + m.id + '/participants', true, 5000);
  useEffect(() => {
    const update = () => redraw((n) => n + 1);
    const events = [
      RoomEvent.ParticipantConnected,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.TrackSubscribed,
      RoomEvent.TrackUnsubscribed,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished,
      RoomEvent.ActiveSpeakersChanged,
      RoomEvent.ConnectionQualityChanged,
      RoomEvent.ConnectionStateChanged,
      RoomEvent.ParticipantPermissionsChanged,
      RoomEvent.AudioPlaybackStatusChanged,
    ];
    for (const event of events) room.on(event, update);
    const retry = setInterval(() => {
      if (!participants.data) subscribe(m.id);
    }, 2000);
    return () => {
      for (const event of events) room.off(event, update);
      clearInterval(retry);
    };
  }, [room, m.id, participants.data]);
  const role = (p: Participant) => {
    try {
      return JSON.parse(p.metadata || '{}').role === 'ADMIN';
    } catch {
      return false;
    }
  };
  const people: Participant[] = [local, ...room.remoteParticipants.values()].sort(
    (a, b) => Number(role(b)) - Number(role(a)),
  );
  const locked =
    !admin &&
    (m.isGroupMuted || participants.data?.some((p) => p.userId === user.id && p.isMicrophoneLocked));
  async function mode() {
    const next = !music;
    try {
      const wasOn = local.isMicrophoneEnabled;
      devices.music = next;
      // Muting alone retains the old capture constraints and encoder settings.
      const previous = local.getTrackPublication(Track.Source.Microphone)?.track;
      if (previous) await local.unpublishTrack(previous, true);
      setMusic(next);
      if (wasOn)
        await local.setMicrophoneEnabled(true, constraints({ ...devices, music: next }), {
          audioPreset: next ? AudioPresets.musicHighQualityStereo : AudioPresets.speech,
          forceStereo: next,
          dtx: !next,
        });
      await act(
        '/users/me/preferences',
        { music: next, echo: devices.echo, silent: prefs.silent },
        'PATCH',
      );
    } catch (e) {
      showError(e);
    }
  }
  return (
    <section className="panel mb-6">
      <div className="line">
        <div>
          <h2>{m.title}</h2>
          <p>
            {room.state === ConnectionState.Connected ? 'Connected' : room.state} ·{' '}
            {people.some(role) ? 'Administrator present' : 'No administrator present'} ·{' '}
            {m.isGroupMuted ? 'Microphones restricted' : 'Open microphones'}
          </p>
        </div>
        <B variant="danger" onClick={leave}>
          <LogOut size={16} />
          Leave
        </B>
      </div>
      <div className="live">
        <div>
          <div className="tiles">
            {people
              .filter((p) => p.isScreenShareEnabled)
              .map((p) => (
                <Tile
                  key={'s' + p.identity}
                  screen
                  participant={p}
                  output={devices.output}
                  muted={silenced}
                />
              ))}
            {people.map((p) => (
              <Tile key={p.sid} participant={p} output={devices.output} muted={silenced} />
            ))}
          </div>
          <div className="actions my-4">
            <B
              disabled={locked}
              onClick={() =>
                local
                  .setMicrophoneEnabled(
                    !local.isMicrophoneEnabled,
                    constraints({ ...devices, music }),
                    {
                      audioPreset: music ? AudioPresets.musicHighQualityStereo : AudioPresets.speech,
                      forceStereo: music,
                      dtx: !music,
                    },
                  )
                  .catch(showError)
              }
            >
              <Mic size={16} />
              {locked ? 'Locked' : local.isMicrophoneEnabled ? 'Mute' : 'Unmute'}
            </B>
            <B onClick={() => local.setCameraEnabled(!local.isCameraEnabled).catch(showError)}>
              <Camera size={16} />
              {local.isCameraEnabled ? 'Stop camera' : 'Camera'}
            </B>
            <B variant="outline" aria-pressed={music} onClick={mode}>
              <Music2 size={16} />
              {music ? 'Music mode' : 'Speech mode'}
            </B>
            {!room.canPlaybackAudio && <B onClick={() => room.startAudio()}>Enable playback</B>}
            {admin ? (
              <>
                <B variant="outline" onClick={silence}>
                  {silenced ? <VolumeX size={16} /> : <Volume2 size={16} />}
                  {silenced ? 'Restore sound' : 'Silence room'}
                </B>
                <B
                  variant="outline"
                  onClick={() =>
                    local.setScreenShareEnabled(!local.isScreenShareEnabled).catch(showError)
                  }
                >
                  <MonitorUp size={16} />
                  {local.isScreenShareEnabled ? 'Stop sharing' : 'Share screen'}
                </B>
              </>
            ) : (
              <B
                variant="outline"
                onClick={async () => {
                  if (await act('/meetings/' + m.id + '/request-assistance'))
                    showError('Administrators notified');
                }}
              >
                Request help
              </B>
            )}
          </div>
          <People people={participants.data || []} admin={admin} m={m} user={user} />
          {admin && <Requests id={m.id} />}
        </div>
        <Chat m={m} admin={admin} prefs={prefs} />
      </div>
    </section>
  );
}
export function People({
  people,
  admin,
  m,
  user,
}: {
  people: Person[];
  admin: boolean;
  m: Lesson;
  user: User;
}) {
  return (
    <section>
      <h3>Participants</h3>
      {people.map((p) => (
        <div key={p.id} className="line">
          <b>
            {p.userIdRef.fullName} {p.userIdRef.role === 'ADMIN' ? '· Administrator' : ''}
          </b>
          {admin &&
            p.userIdRef.role === 'STUDENT' &&
            [
              'mute',
              p.isMicrophoneLocked ? 'release-mute' : 'lock-microphone',
              'request-unmute',
              'remove',
            ].map((action) => (
              <B
                size="sm"
                variant="outline"
                key={action}
                onClick={() => {
                  if (action !== 'remove' || confirm('Remove this participant and revoke approval?'))
                    void act('/admin/participants/' + p.id + '/' + action);
                }}
              >
                {action.replaceAll('-', ' ')}
              </B>
            ))}
          {!admin && p.userId !== user.id && (
            <B
              variant="outline"
              size="sm"
              onClick={async () => {
                const description = prompt('Describe the concern for administrators');
                if (
                  description &&
                  (await act('/meetings/' + m.id + '/reports', {
                    description,
                    reportedParticipantId: p.id,
                  }))
                )
                  showError('Report sent to administrators');
              }}
            >
              Report
            </B>
          )}
        </div>
      ))}
    </section>
  );
}
