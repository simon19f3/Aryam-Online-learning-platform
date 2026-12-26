// Exercise the actual classroom input settings with Chromium's synthetic devices.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { constraints } from '../src/lib/capture.ts';
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({
  timeout: 300000,
  channel: process.env.BROWSER_CHANNEL,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
try {
  const page = await browser.newPage();
  await page.goto(new URL('./media-preview.html', import.meta.url).href, {
    timeout: 150000, waitUntil: 'domcontentloaded',
  });
  for (const [music, echo] of [
    [false, false],
    [true, false],
    [true, true],
  ]) {
    const audio = constraints({ audio: '', music, echo });
    const result = await page.evaluate(async (audio) => {
      const stream = await navigator.mediaDevices.getUserMedia({ audio, video: true });
      const [track] = stream.getAudioTracks();
      const { autoGainControl, noiseSuppression, echoCancellation, channelCount } = track.getSettings();
      const video = document.querySelector('video');
      video.srcObject = stream;
      await video.play();
      const width = video.videoWidth;
      const sender = new RTCPeerConnection({ iceServers: [] });
      const receiver = new RTCPeerConnection({ iceServers: [] });
      let received = {};
      try {
        for (const t of stream.getTracks()) sender.addTrack(t, stream);
        for (const [src, dst] of [
          [sender, receiver],
          [receiver, sender],
        ]) {
          await src.setLocalDescription();
          if (src.iceGatheringState !== 'complete')
            await Promise.race([
              new Promise(
                (resolve) =>
                  (src.onicegatheringstatechange = () => {
                    if (src.iceGatheringState === 'complete') resolve();
                  }),
              ),
              new Promise((resolve) => setTimeout(resolve, 3000)),
            ]);
          await dst.setRemoteDescription(src.localDescription);
        }
        for (let attempt = 0; attempt < 50; attempt++) {
          await new Promise((resolve) => setTimeout(resolve, 150));
          for (const stat of (await receiver.getStats()).values()) {
            if (stat.type === 'inbound-rtp') received[stat.kind] = stat.bytesReceived;
          }
          if (received.audio > 0 && received.video > 0) break;
        }
      } finally {
        sender.close();
        receiver.close();
        stream.getTracks().forEach((t) => t.stop());
        video.srcObject = null;
      }
      return {
        autoGainControl,
        noiseSuppression,
        echoCancellation,
        channelCount,
        width,
        received,
        stopped: stream.getTracks().every((t) => t.readyState === 'ended'),
      };
    }, audio);
    console.log({ music, echo, ...result });
    assert.ok(result.width > 0 && result.stopped);
    for (const k of ['autoGainControl', 'noiseSuppression', 'echoCancellation']) {
      if (result[k] !== undefined) assert.equal(result[k], audio[k], k);
    }
    assert.ok(
      result.received.audio > 0 && result.received.video > 0,
      'WebRTC audio and video must both arrive',
    );
  }
} finally {
  await browser.close();
}
