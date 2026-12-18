import type { ProjectState, SubtitleStyle, TextLayer } from '../types/project';
import { roundTime } from './timelineEngine';

export interface TranscribedSegmentInput {
  startSec: number;
  endSec: number;
  text: string;
}

/**
 * Pure helper: encodes mono 16-bit PCM Float32Array samples into a compact WAV Blob.
 */
export function encodeMonoPcmToWavBlob(samples: Float32Array, sampleRate = 16000): Blob {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Pure helper: converts transcribed speech segments into sorted, non-overlapping TextLayer items.
 */
export function buildSubtitleLayersFromTranscription(
  segments: TranscribedSegmentInput[],
  maxDurationSec: number,
  style: SubtitleStyle = 'cinematic'
): TextLayer[] {
  const safeMax = Math.max(0.5, maxDurationSec || 600);
  const cleaned = segments
    .map((s) => ({
      text: (s.text || '').trim().replace(/\s+/g, ' '),
      startSec: Math.max(0, Math.min(safeMax - 0.3, Number(s.startSec) || 0)),
      endSec: Math.max(0.4, Math.min(safeMax, Number(s.endSec) || 0))
    }))
    .filter((s) => s.text.length > 0 && s.endSec > s.startSec)
    .sort((a, b) => a.startSec - b.startSec);

  const result: TextLayer[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const seg = cleaned[i];
    const prevEnd = result.length > 0 ? result[result.length - 1].timelineStart + result[result.length - 1].duration : 0;
    const start = Math.max(prevEnd, seg.startSec);
    const end = Math.min(safeMax, Math.max(start + 0.5, seg.endSec));
    if (start >= safeMax) break;

    result.push({
      id: `ai_sub_${Date.now()}_${i}`,
      text: seg.text,
      style,
      timelineStart: roundTime(start),
      duration: roundTime(end - start),
      positionY: 0.85,
      fontSize: 22,
      color: style === 'karaoke' ? '#D5D8DE' : '#ffffff',
      backgroundColor: style === 'minimal' ? 'rgba(11, 12, 14, 0.45)' : 'rgba(11, 12, 14, 0.78)'
    });
  }
  return result;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(new Error('Nie udało się zakodować ścieżki dźwiękowej.'));
    reader.readAsDataURL(blob);
  });
}

export interface ExtractedSpeechResult {
  audioBase64: string;
  mimeType: string;
  durationSec: number;
  sourceCount: number;
}

/**
 * Extracts and mixes all audible video clips + voiceover/audio tracks from the timeline
 * into a compact 16 kHz mono WAV suitable for accurate Polish speech recognition.
 */
export async function extractTimelineSpeechAudio(
  project: ProjectState,
  onStatus?: (label: string) => void
): Promise<ExtractedSpeechResult> {
  if (typeof AudioContext === 'undefined' || typeof OfflineAudioContext === 'undefined') {
    throw new Error('Twoja przeglądarka nie obsługuje ekstrakcji ścieżki dźwiękowej WebAudio.');
  }

  const clipMap = new Map(project.mediaLibrary.map((c) => [c.id, c]));
  const sortedItems = [...project.timelineItems].sort((a, b) => a.timelineStart - b.timelineStart);
  const timelineDur = sortedItems.reduce(
    (max, item) => Math.max(max, item.timelineStart + item.duration),
    0
  );
  const audioDur = project.audioTracks.reduce(
    (max, tr) => Math.max(max, tr.timelineStart + tr.duration),
    0
  );
  // Cap extraction at 480s (8 min -> ~15 MB WAV) to keep request payload fast & reliable
  const totalDuration = Math.min(480, Math.max(timelineDur, audioDur));

  if (totalDuration <= 0.2) {
    throw new Error('Dodaj najpierw film wideo z dźwiękiem lub nagranie audio na oś czasu.');
  }

  onStatus?.('Dekodowanie ścieżek dźwiękowych z materiałów...');
  const decodeCtx = new AudioContext();
  const decodedCache = new Map<string, AudioBuffer | null>();

  const decodeFromUrl = async (url: string): Promise<AudioBuffer | null> => {
    if (!url) return null;
    if (decodedCache.has(url)) return decodedCache.get(url) || null;
    try {
      const resp = await fetch(url);
      const arr = await resp.arrayBuffer();
      const buf = await decodeCtx.decodeAudioData(arr);
      decodedCache.set(url, buf);
      return buf;
    } catch {
      decodedCache.set(url, null);
      return null;
    }
  };

  try {
    const sampleRate = 16000;
    const totalSamples = Math.max(sampleRate, Math.ceil(totalDuration * sampleRate));
    const offline = new OfflineAudioContext(1, totalSamples, sampleRate);
    let sourceCount = 0;

    // 1. Mix audible video clips placed on the timeline
    for (const item of sortedItems) {
      if (item.muted || item.timelineStart >= totalDuration) continue;
      const clip = clipMap.get(item.clipId);
      if (!clip || clip.type !== 'video' || !clip.objectUrl) continue;

      const audioBuf = await decodeFromUrl(clip.objectUrl);
      if (!audioBuf) continue;

      const src = offline.createBufferSource();
      src.buffer = audioBuf;
      src.playbackRate.value = Math.max(0.25, Math.min(4, item.speed || 1));

      const gain = offline.createGain();
      gain.gain.value = Math.max(0.1, Math.min(1.5, item.volume ?? 1));
      src.connect(gain);
      gain.connect(offline.destination);

      const offset = Math.max(0, Math.min(audioBuf.duration - 0.05, item.sourceStart));
      const maxSourceSpan = Math.min(
        audioBuf.duration - offset,
        item.duration * (item.speed || 1),
        (totalDuration - item.timelineStart) * (item.speed || 1)
      );
      if (maxSourceSpan > 0.05) {
        src.start(item.timelineStart, offset, maxSourceSpan);
        sourceCount++;
      }
    }

    // 2. Mix voiceover tracks (and any unmuted audio track if video had no audio)
    const candidateAudioTracks = project.audioTracks.filter((tr) => !tr.muted && tr.objectUrl);
    const prioritizedTracks =
      sourceCount > 0
        ? candidateAudioTracks.filter((tr) => tr.trackType === 'voiceover')
        : candidateAudioTracks;

    for (const tr of prioritizedTracks) {
      if (tr.timelineStart >= totalDuration) continue;
      const audioBuf = await decodeFromUrl(tr.objectUrl);
      if (!audioBuf) continue;

      const src = offline.createBufferSource();
      src.buffer = audioBuf;
      const gain = offline.createGain();
      gain.gain.value = Math.max(0.1, Math.min(1.5, tr.volume ?? 1));
      src.connect(gain);
      gain.connect(offline.destination);

      const playDur = Math.min(audioBuf.duration, tr.duration, totalDuration - tr.timelineStart);
      if (playDur > 0.05) {
        src.start(tr.timelineStart, 0, playDur);
        sourceCount++;
      }
    }

    if (sourceCount === 0) {
      throw new Error(
        'Brak ścieżki dźwiękowej w aktywnych filmach ani nagraniach audio. Upewnij się, że film ma dźwięk lub nagraj lektora.'
      );
    }

    onStatus?.('Przygotowywanie próbki audio do rozpoznania mowy...');
    const renderedBuffer = await offline.startRendering();
    const channelData = renderedBuffer.getChannelData(0);
    const wavBlob = encodeMonoPcmToWavBlob(channelData, sampleRate);
    const audioBase64 = await blobToBase64(wavBlob);

    return {
      audioBase64,
      mimeType: 'audio/wav',
      durationSec: totalDuration,
      sourceCount
    };
  } finally {
    await decodeCtx.close().catch(() => {});
  }
}
