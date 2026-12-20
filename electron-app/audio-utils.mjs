export function peakAbs(samples) {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const value = Math.abs(samples[i]);
    if (value > peak) peak = value;
  }
  return peak;
}

export function rms(samples) {
  if (samples.length === 0) return 0;
  let energy = 0;
  for (let i = 0; i < samples.length; i++) {
    energy += samples[i] * samples[i];
  }
  return Math.sqrt(energy / samples.length);
}

export function isSpeechFrame(peak, frameRms, peakThreshold, rmsThreshold) {
  return peak >= peakThreshold && frameRms >= rmsThreshold;
}

export function mixAudioToMono(inputBuffer) {
  const channelCount = inputBuffer.numberOfChannels;
  if (channelCount === 0) return new Float32Array(inputBuffer.length);

  let strongestChannel;
  let strongestEnergy = -1;
  for (let channel = 0; channel < channelCount; channel++) {
    const channelData = inputBuffer.getChannelData(channel);
    let energy = 0;
    for (let i = 0; i < channelData.length; i++) {
      energy += channelData[i] * channelData[i];
    }
    if (energy > strongestEnergy) {
      strongestChannel = channelData;
      strongestEnergy = energy;
    }
  }

  return Float32Array.from(strongestChannel);
}
