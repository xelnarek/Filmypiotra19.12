import {
  detectAudioBeatBpm,
  detectAudioSilenceRanges,
  type TimeRange
} from './timelineEngine';

async function decodeUrlToMonoSamples(
  url: string
): Promise<{ samples: Float32Array; sampleRate: number }> {
  if (typeof AudioContext === 'undefined') {
    throw new Error('Twoja przeglądarka nie obsługuje analizy dźwięku WebAudio.');
  }
  const ctx = new AudioContext();
  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error('Nie udało się wczytać pliku audio do analizy.');
    }
    const arrayBuffer = await response.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const sampleRate = audioBuffer.sampleRate;
    const length = audioBuffer.length;
    if (audioBuffer.numberOfChannels <= 1) {
      return { samples: audioBuffer.getChannelData(0), sampleRate };
    }
    // Downmix channels to mono for consistent RMS & onset detection.
    const mono = new Float32Array(length);
    const channels = audioBuffer.numberOfChannels;
    for (let ch = 0; ch < channels; ch++) {
      const data = audioBuffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        mono[i] += data[i] / channels;
      }
    }
    return { samples: mono, sampleRate };
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function analyzeMusicBpmFromUrl(url: string): Promise<number | null> {
  const { samples, sampleRate } = await decodeUrlToMonoSamples(url);
  return detectAudioBeatBpm(samples, sampleRate);
}

export async function analyzeClipSilencesFromUrl(
  url: string,
  sourceStartSec: number,
  sourceEndSec: number,
  options?: {
    silenceThreshold?: number;
    minSilenceSec?: number;
  }
): Promise<TimeRange[]> {
  const { samples, sampleRate } = await decodeUrlToMonoSamples(url);
  const startIdx = Math.max(0, Math.floor(sourceStartSec * sampleRate));
  const endIdx = Math.min(samples.length, Math.ceil(sourceEndSec * sampleRate));
  if (endIdx <= startIdx + sampleRate * 0.5) return [];
  const slice = samples.subarray(startIdx, endIdx);
  const localRanges = detectAudioSilenceRanges(slice, sampleRate, {
    silenceThreshold: options?.silenceThreshold ?? 0.018,
    minSilenceSec: options?.minSilenceSec ?? 0.45,
    paddingSec: 0.08
  });
  return localRanges.map((r) => ({
    start: Number((sourceStartSec + r.start).toFixed(2)),
    end: Number((sourceStartSec + r.end).toFixed(2))
  }));
}
