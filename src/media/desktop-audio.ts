import playbackUrl from './pcm-playback.js?url&no-inline';

interface DesktopBridge {
  isolatedAudio: boolean;
  update?(): Promise<string | undefined>;
  prepareAudio(): Promise<string>;
  hasAudio(id: string): Promise<boolean>;
  stopAudio(id: string): void;
  onAudio(id: string, chunk: (samples: Uint8Array) => void, ended: () => void): () => void;
}

declare global {
  interface Window { streamlineDesktop?: DesktopBridge }
}

export function desktopBridge() {
  return typeof window !== 'undefined' ? window.streamlineDesktop : undefined;
}

export async function captureWindowAudio(videoOptions: DisplayMediaStreamOptions['video']) {
  const bridge = desktopBridge();
  if (!bridge?.isolatedAudio) throw new Error('Áudio da janela indisponível nesta versão do Windows.');

  const context = new AudioContext({ sampleRate: 48000 });
  const playback = context.audioWorklet.addModule(playbackUrl).then(() => true, () => false);
  let id: string | undefined;
  let disposeListener: (() => void) | undefined;
  let stream: MediaStream | undefined;
  let node: AudioWorkletNode | undefined;
  let audio: MediaStreamTrack | undefined;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (id) bridge.stopAudio(id);
    disposeListener?.();
    node?.port.close();
    node?.disconnect();
    audio?.stop();
    void context.close().catch(() => {});
  };

  try {
    id = await bridge.prepareAudio();
    stream = await navigator.mediaDevices.getDisplayMedia({ video: videoOptions, audio: false });
    const video = stream.getVideoTracks()[0];
    if (!video || video.getSettings().displaySurface !== 'window' || !(await bridge.hasAudio(id)) || !(await playback))
      throw new Error('O áudio desta janela está indisponível. Escolha outra janela.');

    for (const track of stream.getAudioTracks()) {
      track.stop();
      stream.removeTrack(track);
    }
    const output = context.createMediaStreamDestination();
    audio = output.stream.getAudioTracks()[0];
    const playbackNode = new AudioWorkletNode(context, 'streamline-pcm', { numberOfInputs: 0, outputChannelCount: [2] });
    node = playbackNode;
    node.connect(output);
    const end = () => {
      dispose();
      if (video.readyState === 'live') {
        video.stop();
        video.dispatchEvent(new Event('ended'));
      }
    };
    disposeListener = bridge.onAudio(id, chunk => {
      const samples = new Uint8Array(chunk);
      playbackNode.port.postMessage(samples, [samples.buffer]);
    }, end);
    if (video.readyState === 'ended' || !(await bridge.hasAudio(id))) throw new Error('A janela foi fechada durante a captura.');
    video.addEventListener('ended', dispose, { once: true });
    stream.addTrack(audio);
    return { stream, dispose };
  } catch (error) {
    dispose();
    stream?.getTracks().forEach(track => track.stop());
    throw error;
  }
}
