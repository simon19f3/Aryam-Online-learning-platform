export type Devices = {
  audio: string;
  video: string;
  output: string;
  mic: boolean;
  camera: boolean;
  music: boolean;
  echo: boolean;
};
export function constraints(d: Pick<Devices, 'audio' | 'music' | 'echo'>) {
  return {
    deviceId: d.audio || undefined,
    noiseSuppression: !d.music,
    autoGainControl: !d.music,
    echoCancellation: !d.music || d.echo,
    channelCount: d.music ? 2 : 1,
  };
}
