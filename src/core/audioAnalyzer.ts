import {
  detectAudioBeatBpm,
  detectAudioSilenceRanges,
  type TimeRange
} from './timelineEngine';

export interface AudioAnalysisBufferSource {
  sampleRate: number;
  length: number;
  numberOfChannels: number;
  duration: number;
  getChannelData(channel: number): Float32Array;
}

export interface MonoAnalysisSamples {
  samples: Float32Array;
  sampleRate: number;
  sourceOffsetSec: number;
}

/**
 * Converts a decoded AudioBuffer to a small mono analysis buffer.
 * Box-filter averaging keeps the RMS/onset envelope stable while limiting
 * analysis data to 12 kHz (more than enough for BPM and silence detection).
 * The caller may also select a source interval before creating the copy.
 */
export function createMonoAnalysisSamples(
  source: AudioAnalysisBufferSource,
  options: {
    startSec?: number;
    endSec?: number;
    targetSampleRate?: number;
  } = {}
): MonoAnalysisSamples {
  const sampleRate = Number(source.sampleRate);
  const channelCount = Math.max(1, Math.floor(source.numberOfChannels) || 1);
  if (!Number.isFinite(sampleRate) || sampleRate <= 0 || source.length <= 0) {
    return { samples: new Float32Array(0), sampleRate: 0, sourceOffsetSec: 0 };
  }

  const requestedStart = Number.isFinite(options.startSec) ? Math.max(0, options.startSec as number) : 0;
  const requestedEnd = Number.isFinite(options.endSec)
    ? Math.max(requestedStart, options.endSec as number)
    : source.duration;
  const sourceStart = Math.min(source.length, Math.floor(requestedStart * sampleRate));
  const sourceEnd = Math.min(
    source.length,
    Math.max(sourceStart, Math.ceil(requestedEnd * sampleRate))
  );
  const sourceSpan = sourceEnd - sourceStart;
  if (sourceSpan <= 0) {
    return {
      samples: new Float32Array(0),
      sampleRate,
      sourceOffsetSec: sourceStart / sampleRate
    };
  }

  const targetRate = Math.max(4_000, Math.min(24_000, Math.floor(options.targetSampleRate || 12_000)));
  const stride = Math.max(1, Math.ceil(sampleRate / targetRate));
  const analysisRate = sampleRate / stride;
  const outputLength = Math.ceil(sourceSpan / stride);
  const samples = new Float32Array(outputLength);
  const channels = Array.from({ length: channelCount }, (_, index) => source.getChannelData(index));

  for (let outputIndex = 0; outputIndex < outputLength; outputIndex++) {
    const start = sourceStart + outputIndex * stride;
    const end = Math.min(sourceEnd, start + stride);
    const frameCount = Math.max(1, end - start);
    let sum = 0;

    for (const channel of channels) {
      for (let sampleIndex = start; sampleIndex < end; sampleIndex++) {
        sum += channel[sampleIndex] || 0;
      }
    }

    samples[outputIndex] = sum / (frameCount * channelCount);
  }

  return {
    samples,
    sampleRate: analysisRate,
    sourceOffsetSec: sourceStart / sampleRate
  };
}

async function decodeUrlToMonoSamples(
  url: string,
  sourceStartSec = 0,
  sourceEndSec = Number.POSITIVE_INFINITY
): Promise<MonoAnalysisSamples> {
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

    return createMonoAnalysisSamples(audioBuffer, {
      startSec: sourceStartSec,
      endSec: Number.isFinite(sourceEndSec) ? sourceEndSec : audioBuffer.duration,
      targetSampleRate: 12_000
    });
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function analyzeMusicBpmFromUrl(url: string): Promise<number | null> {
  // The BPM detector only analyses the first minute. Do not copy the full
  // decoded song into a second mono buffer when the rest is not used.
  const { samples, sampleRate } = await decodeUrlToMonoSamples(url, 0, 60);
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
  const start = Math.max(0, Number(sourceStartSec) || 0);
  const end = Math.max(start, Number(sourceEndSec) || 0);
  const { samples, sampleRate, sourceOffsetSec } = await decodeUrlToMonoSamples(url, start, end);
  if (!Number.isFinite(sampleRate) || sampleRate <= 0 || samples.length <= sampleRate * 0.5) {
    return [];
  }

  const localRanges = detectAudioSilenceRanges(samples, sampleRate, {
    silenceThreshold: options?.silenceThreshold ?? 0.018,
    minSilenceSec: options?.minSilenceSec ?? 0.45,
    paddingSec: 0.08
  });
  return localRanges.map((range) => ({
    start: Number((sourceOffsetSec + range.start).toFixed(2)),
    end: Number((sourceOffsetSec + range.end).toFixed(2))
  }));
}
