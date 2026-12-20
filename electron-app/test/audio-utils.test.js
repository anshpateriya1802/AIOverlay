const assert = require('node:assert/strict');
const test = require('node:test');

test('mono conversion preserves audio when stereo channels are out of phase', async () => {
  const { mixAudioToMono, peakAbs } = await import('../audio-utils.mjs');
  const channels = [
    Float32Array.from([0.5, -0.5]),
    Float32Array.from([-0.5, 0.5]),
  ];
  const mono = mixAudioToMono({
    numberOfChannels: channels.length,
    length: channels[0].length,
    getChannelData: (index) => channels[index],
  });

  assert.deepEqual(Array.from(mono), [0.5, -0.5]);
  assert.equal(peakAbs(mono), 0.5);
});

test('mono conversion selects the channel with greater signal energy', async () => {
  const { mixAudioToMono } = await import('../audio-utils.mjs');
  const channels = [
    Float32Array.from([0.2, 0.2]),
    Float32Array.from([0.8, 0]),
  ];
  const mono = mixAudioToMono({
    numberOfChannels: channels.length,
    length: channels[0].length,
    getChannelData: (index) => channels[index],
  });

  assert.ok(Math.abs(mono[0] - 0.8) < 1e-6);
  assert.equal(mono[1], 0);
});

test('RMS reports silence and signal energy', async () => {
  const { rms } = await import('../audio-utils.mjs');

  assert.equal(rms(new Float32Array()), 0);
  assert.equal(rms(Float32Array.from([0.5, -0.5])), 0.5);
});

test('speech frame gate rejects transient peaks without sustained energy', async () => {
  const { isSpeechFrame } = await import('../audio-utils.mjs');

  assert.equal(isSpeechFrame(0.1, 0.0005, 0.006, 0.0015), false);
  assert.equal(isSpeechFrame(0.02, 0.005, 0.006, 0.0015), true);
});
