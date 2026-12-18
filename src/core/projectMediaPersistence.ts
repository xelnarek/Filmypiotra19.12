import type { AudioTrackItem, MediaClip, ProjectState } from '../types/project';
import { findAudioSourceClip } from './timelineEngine';

export interface ProjectMediaBlob {
  id: string;
  blob: Blob;
}

export type ReadObjectUrl = (url: string) => Promise<Blob>;

async function readObjectUrl(url: string): Promise<Blob> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Nie udało się odczytać lokalnego pliku źródłowego (HTTP ${response.status}).`);
  }
  return response.blob();
}

function uniqueAudioTracks(project: ProjectState): AudioTrackItem[] {
  return Array.from(
    new Map(
      [...project.audioTracks, ...project.sequences.flatMap((sequence) => sequence.audioTracks)]
        .map((track) => [track.id, track])
    ).values()
  );
}

/**
 * Collect every non-sample source needed to reopen a project offline.
 * Audio tracks linked to a library clip share the clip's stored blob instead of duplicating it.
 */
export async function collectProjectMediaBlobs(
  project: ProjectState,
  loadObjectUrl: ReadObjectUrl = readObjectUrl
): Promise<ProjectMediaBlob[]> {
  const tracks = uniqueAudioTracks(project);
  const clipIdsWithBlobs = new Set<string>();
  const entries = new Map<string, Blob>();

  const resolveBlob = async (
    file: File | undefined,
    objectUrl: string | undefined,
    label: string
  ): Promise<Blob> => {
    if (file && file.size > 0) return file;
    if (objectUrl) {
      try {
        const blob = await loadObjectUrl(objectUrl);
        if (blob.size > 0) return blob;
      } catch {
        // Provide one consistent, actionable error below.
      }
    }
    throw new Error(
      `Brakuje pliku źródłowego „${label}”. Plik JSON zawiera tylko strukturę projektu. Przywróć pełny projekt z Dysku Google albo dodaj brakujące media ponownie.`
    );
  };

  for (const clip of project.mediaLibrary) {
    if (clip.isSample) continue;

    const linkedTrack = clip.type === 'audio'
      ? tracks.find((track) => findAudioSourceClip(track, project.mediaLibrary)?.id === clip.id)
      : undefined;
    const blob = await resolveBlob(
      clip.file || linkedTrack?.file,
      clip.objectUrl || linkedTrack?.objectUrl,
      clip.name
    );
    entries.set(clip.id, blob);
    clipIdsWithBlobs.add(clip.id);
  }

  for (const track of tracks) {
    if (track.sfxId) continue;
    const sourceClip = findAudioSourceClip(track, project.mediaLibrary);
    if (sourceClip && clipIdsWithBlobs.has(sourceClip.id)) continue;

    const blob = await resolveBlob(track.file, track.objectUrl, track.name);
    entries.set(track.id, blob);
  }

  return Array.from(entries, ([id, blob]) => ({ id, blob }));
}
