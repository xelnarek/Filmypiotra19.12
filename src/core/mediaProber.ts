import type { AspectRatioMode } from '../types/project';

export interface ProbedMediaMeta {
  duration: number;
  width: number;
  height: number;
  aspectRatio: AspectRatioMode;
  orientation: 'landscape' | 'portrait' | 'square';
  fps: number;
  hasAudio: boolean;
  thumbnailUrl: string;
}

function classifyDimensions(width: number, height: number): {
  aspectRatio: AspectRatioMode;
  orientation: 'landscape' | 'portrait' | 'square';
} {
  const ratio = width / Math.max(1, height);
  if (Math.abs(ratio - 1) < 0.12) {
    return { aspectRatio: '1:1', orientation: 'square' };
  }
  if (height > width) {
    return { aspectRatio: '9:16', orientation: 'portrait' };
  }
  if (Math.abs(ratio - 4 / 3) < 0.15) {
    return { aspectRatio: '4:3', orientation: 'landscape' };
  }
  return { aspectRatio: '16:9', orientation: 'landscape' };
}

export async function probeImageMetadata(file: File, objectUrl: string): Promise<ProbedMediaMeta> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || 1920;
      const height = img.naturalHeight || 1080;
      const { aspectRatio, orientation } = classifyDimensions(width, height);

      let thumbnailUrl = objectUrl;
      try {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 320 / Math.max(width, height));
        canvas.width = Math.max(64, Math.round(width * scale));
        canvas.height = Math.max(64, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          thumbnailUrl = canvas.toDataURL('image/jpeg', 0.72);
        }
      } catch {}

      resolve({
        duration: 4.5,
        width,
        height,
        aspectRatio,
        orientation,
        fps: 30,
        hasAudio: false,
        thumbnailUrl
      });
    };
    img.onerror = () => {
      resolve({
        duration: 4.5,
        width: 1920,
        height: 1080,
        aspectRatio: '16:9',
        orientation: 'landscape',
        fps: 30,
        hasAudio: false,
        thumbnailUrl: objectUrl
      });
    };
    img.src = objectUrl;
  });
}

export async function probeVideoMetadata(_file: File, objectUrl: string): Promise<ProbedMediaMeta> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let settled = false;
    const finish = (meta: ProbedMediaMeta) => {
      if (settled) return;
      settled = true;
      video.onloadedmetadata = null;
      video.ondurationchange = null;
      video.onseeked = null;
      video.onerror = null;
      video.src = '';
      resolve(meta);
    };

    const masterTimeout = setTimeout(() => {
      const safeDur =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.round(video.duration * 100) / 100
          : 10;
      const w = video.videoWidth || 1920;
      const h = video.videoHeight || 1080;
      const { aspectRatio, orientation } = classifyDimensions(w, h);
      finish({
        duration: safeDur,
        width: w,
        height: h,
        aspectRatio,
        orientation,
        fps: 30,
        hasAudio: true,
        thumbnailUrl: ''
      });
    }, 15000);

    const captureThumbAndFinish = (duration: number, width: number, height: number) => {
      const { aspectRatio, orientation } = classifyDimensions(width, height);
      const anyVideo = video as HTMLVideoElement & {
        mozHasAudio?: boolean;
        webkitAudioDecodedByteCount?: number;
        audioTracks?: { length: number };
      };
      const hasAudio =
        typeof anyVideo.mozHasAudio === 'boolean'
          ? anyVideo.mozHasAudio
          : typeof anyVideo.audioTracks?.length === 'number'
          ? anyVideo.audioTracks.length > 0
          : true;

      let thumbSettled = false;
      const finishNow = (thumb: string) => {
        if (thumbSettled) return;
        thumbSettled = true;
        clearTimeout(masterTimeout);
        finish({
          duration,
          width,
          height,
          aspectRatio,
          orientation,
          fps: 30,
          hasAudio,
          thumbnailUrl: thumb
        });
      };

      const thumbTimer = setTimeout(() => finishNow(''), 2200);
      const seekTarget = Math.min(0.6, Math.max(0.05, duration * 0.15));

      video.onseeked = () => {
        clearTimeout(thumbTimer);
        let thumbnailUrl = '';
        try {
          const canvas = document.createElement('canvas');
          const scale = Math.min(1, 360 / Math.max(width, height));
          canvas.width = Math.max(64, Math.round(width * scale));
          canvas.height = Math.max(64, Math.round(height * scale));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            thumbnailUrl = canvas.toDataURL('image/jpeg', 0.78);
          }
        } catch {}
        finishNow(thumbnailUrl);
      };

      try {
        video.currentTime = seekTarget;
      } catch {
        clearTimeout(thumbTimer);
        finishNow('');
      }
    };

    const readResolvedMeta = () => {
      const rawDur = video.duration;
      if (!Number.isFinite(rawDur) || rawDur <= 0) return;
      const duration = Math.round(rawDur * 100) / 100;
      const width = video.videoWidth || 1920;
      const height = video.videoHeight || 1080;
      captureThumbAndFinish(duration, width, height);
    };

    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        readResolvedMeta();
      } else {
        // Handle WebM / Chrome streams reporting Infinity duration initially
        video.ondurationchange = () => {
          if (Number.isFinite(video.duration) && video.duration > 0) {
            video.ondurationchange = null;
            readResolvedMeta();
          }
        };
        try {
          video.currentTime = 1e9;
        } catch {
          captureThumbAndFinish(10, video.videoWidth || 1920, video.videoHeight || 1080);
        }
      }
    };

    video.onerror = () => {
      clearTimeout(masterTimeout);
      finish({
        duration: 10,
        width: 1920,
        height: 1080,
        aspectRatio: '16:9',
        orientation: 'landscape',
        fps: 30,
        hasAudio: true,
        thumbnailUrl: ''
      });
    };

    video.src = objectUrl;
  });
}

export async function probeAudioDuration(objectUrl: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const audio = new Audio();
    audio.preload = 'metadata';
    let settled = false;

    const finish = (error?: Error, duration?: number) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.removeAttribute('src');
      audio.load();
      if (error) reject(error);
      else resolve(duration as number);
    };

    const timeout = window.setTimeout(
      () => finish(new Error('Nie udało się odczytać długości pliku audio. Sprawdź format pliku i spróbuj ponownie.')),
      10_000
    );

    audio.onloadedmetadata = () => {
      const duration = audio.duration;
      if (Number.isFinite(duration) && duration > 0) {
        finish(undefined, Math.round(duration * 100) / 100);
      } else {
        finish(new Error('Plik audio nie zawiera prawidłowych informacji o czasie trwania.'));
      }
    };
    audio.onerror = () => finish(new Error('Nie można odtworzyć tego pliku audio w przeglądarce.'));
    audio.src = objectUrl;
    audio.load();
  });
}
