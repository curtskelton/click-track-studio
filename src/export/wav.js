// wav.js — Turns raw audio samples into a .wav file (16-bit PCM, the most widely
// supported kind). Used by the export when the song is one side of a stereo file:
// Premiere gets a WAV of just that side.
//
// A WAV file is a 44-byte header describing the audio, followed by the samples as
// whole numbers between -32768 and 32767, channels interleaved (L, R, L, R…).

// channels: array of Float32Array (one per channel, same length), values -1..1
export function encodeWav(channels, sampleRate) {
  const numChannels = channels.length;
  const length = channels[0].length;
  const bytesPerSample = 2;
  const dataSize = length * numChannels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const text = (offset, s) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  text(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);                                       // size of this part
  view.setUint16(20, 1, true);                                        // 1 = plain PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true); // bytes per second
  view.setUint16(32, numChannels * bytesPerSample, true);              // bytes per frame
  view.setUint16(34, 16, true);                                        // bits per sample
  text(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < numChannels; c++) {
      const v = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, v < 0 ? v * 32768 : v * 32767, true);
      offset += 2;
    }
  }
  return new Uint8Array(buffer);
}
