// waveform.js — Shrinks a song down to a small "peaks" list for drawing its waveform.
//
// A 4-minute song has ~11 million samples, far too many to draw every frame. So we
// keep only the loudest sample in each 1/200th of a second (48,000 numbers for
// 4 minutes) and the timeline draws from that.

export function computePeaks(buffer, peaksPerSecond = 200) {
  const step = Math.max(1, Math.floor(buffer.sampleRate / peaksPerSecond));
  const count = Math.ceil(buffer.length / step);
  const data = new Float32Array(count);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < count; i++) {
      let m = data[i];
      const end = Math.min(ch.length, (i + 1) * step);
      for (let j = i * step; j < end; j++) {
        const v = ch[j];
        const a = v < 0 ? -v : v;
        if (a > m) m = a;
      }
      data[i] = m;
    }
  }
  let max = 0;
  for (let i = 0; i < count; i++) if (data[i] > max) max = data[i];
  return { data, rate: buffer.sampleRate / step, max: max || 1 };
}
