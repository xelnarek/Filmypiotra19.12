export interface TranscribeSegment {
  startSec: number;
  endSec: number;
  text: string;
}

export function normalizeSegments(value: unknown, maxDuration: number): TranscribeSegment[] {
  if (!Array.isArray(value) || !Number.isFinite(maxDuration) || maxDuration <= 0) return [];

  const normalized = value
    .map((item): TranscribeSegment | null => {
      if (!item || typeof item !== 'object') return null;
      const candidate = item as Record<string, unknown>;
      if (
        typeof candidate.text !== 'string' ||
        typeof candidate.startSec !== 'number' ||
        !Number.isFinite(candidate.startSec) ||
        typeof candidate.endSec !== 'number' ||
        !Number.isFinite(candidate.endSec)
      ) {
        return null;
      }

      const text = candidate.text.replace(/\s+/g, ' ').trim();
      const start = Math.max(0, Math.min(maxDuration, candidate.startSec));
      const minimumDuration = Math.min(0.4, maxDuration - start);
      const end = Math.min(
        maxDuration,
        Math.max(start + minimumDuration, candidate.endSec)
      );
      if (!text || end <= start) return null;

      return {
        startSec: Math.round(start * 100) / 100,
        endSec: Math.round(end * 100) / 100,
        text
      };
    })
    .filter((segment): segment is TranscribeSegment => segment !== null)
    .sort((a, b) => a.startSec - b.startSec);

  return normalized.reduce<TranscribeSegment[]>((result, segment) => {
    const previous = result[result.length - 1];
    if (
      previous &&
      segment.startSec <= previous.endSec + 0.08 &&
      segment.endSec - previous.startSec <= 8
    ) {
      previous.text = `${previous.text} ${segment.text}`.trim();
      previous.endSec = Math.max(previous.endSec, segment.endSec);
      return result;
    }
    result.push({ ...segment });
    return result;
  }, []);
}
