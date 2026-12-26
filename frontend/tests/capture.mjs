import assert from 'node:assert/strict';
import { test } from 'node:test';
import { constraints } from '../src/lib/capture.ts';

test('speech mode requests speech processing even if music echo was disabled', () => {
  assert.deepEqual(constraints({ music: false, echo: false, audio: '' }), {
    deviceId: undefined,
    noiseSuppression: true,
    autoGainControl: true,
    echoCancellation: true,
    channelCount: 1,
  });
});
for (const echo of [true, false]) {
  test('music mode respects echo choice ' + echo + ' and the selected input', () => {
    assert.deepEqual(constraints({ music: true, echo, audio: 'instrument' }), {
      deviceId: 'instrument',
      noiseSuppression: false,
      autoGainControl: false,
      echoCancellation: echo,
      channelCount: 2,
    });
  });
}
