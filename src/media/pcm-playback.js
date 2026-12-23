// WASAPI supplies signed 16-bit interleaved stereo at 48 kHz. Buffer briefly
// to absorb IPC scheduling jitter and keep the silence between audio packets.
class StreamLinePcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Int16Array(12000 * 2);
    this.read = 0;
    this.queued = 0;
    this.playing = false;
    this.port.onmessage = ({ data }) => {
      const pcm = new Int16Array(data.buffer, data.byteOffset, Math.floor(data.byteLength / 4) * 2);
      for (let index = Math.max(0, pcm.length - this.samples.length); index < pcm.length; index++) {
        if (this.queued === this.samples.length) {
          this.read = (this.read + 2) % this.samples.length;
          this.queued -= 2;
        }
        this.samples[(this.read + this.queued) % this.samples.length] = pcm[index];
        this.samples[(this.read + this.queued + 1) % this.samples.length] = pcm[++index];
        this.queued += 2;
      }
    };
  }

  process(_inputs, [[left, right]]) {
    if (!this.playing && this.queued < 4800) return true;
    this.playing = true;
    for (let index = 0; index < left.length; index++) {
      if (!this.queued) {
        this.playing = false;
        break;
      }
      left[index] = this.samples[this.read] / 32768;
      right[index] = this.samples[this.read + 1] / 32768;
      this.read = (this.read + 2) % this.samples.length;
      this.queued -= 2;
    }
    return true;
  }
}

registerProcessor('streamline-pcm', StreamLinePcm);
