/**
 * Pure TypeScript persistence for saved Photo Playroom snapshots (compressed room photos +
 * scanned 3D calibrations). Supports up to 3 saved rooms (e.g. Living Room, Bedroom, Playroom)
 * so families can snap & scan rooms once and reuse them across future sessions!
 *
 * Zero Three.js or DOM imports — uses `StorageLike` dependency injection for 100% Vitest coverage.
 */

import { sanitizePhotoCalibration, type PhotoRoomCalibration } from '../spatial/photoRoomScanner.ts';

export const PHOTO_ROOM_STORAGE_KEY = 'ar_dino_pet_photo_room_v1';
export const MAX_SAVED_PHOTO_ROOMS = 3;
export const MAX_ROOM_NAME_LENGTH = 24;
const MAX_DATA_URL_LENGTH = 1_800_000; // Supports crisp 2048px high-quality JPEGs while keeping localStorage healthy

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SavedPhotoRoom {
  schemaVersion: 1;
  id: string;
  name: string;
  savedAtIso: string;
  /** Compressed JPEG/WebP/PNG data URL of the user's room snapshot (stored 100% locally!). */
  imageDataUrl: string;
  /** Calibrated perspective horizon, floor boundary, furniture zones, and lighting tint. */
  calibration: PhotoRoomCalibration;
}

export interface SavedPhotoRoomLibrary {
  schemaVersion: 2;
  activeRoomId: string | null;
  rooms: SavedPhotoRoom[];
}

export interface SavedPhotoRoomSummary {
  zoneCount: number;
  couchCount: number;
  tableCount: number;
  shelfCount: number;
}

export function sanitizeRoomName(raw: string | null | undefined, fallback = 'My Room'): string {
  const trimmed = (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_ROOM_NAME_LENGTH);
  return trimmed.length > 0 ? trimmed : fallback;
}

export function summarizePhotoRoom(room: SavedPhotoRoom | null): SavedPhotoRoomSummary {
  if (!room) return { zoneCount: 0, couchCount: 0, tableCount: 0, shelfCount: 0 };
  let couchCount = 0;
  let tableCount = 0;
  let shelfCount = 0;
  for (const z of room.calibration.zones) {
    if (z.kind === 'couch') couchCount++;
    else if (z.kind === 'table') tableCount++;
    else if (z.kind === 'shelf') shelfCount++;
  }
  return {
    zoneCount: room.calibration.zones.length,
    couchCount,
    tableCount,
    shelfCount,
  };
}

function normalizeSingleRoom(raw: Partial<SavedPhotoRoom>, fallbackIdx: number): SavedPhotoRoom | null {
  if (
    typeof raw.imageDataUrl !== 'string' ||
    !raw.imageDataUrl.startsWith('data:image/') ||
    raw.imageDataUrl.length > MAX_DATA_URL_LENGTH ||
    !raw.calibration
  ) {
    return null;
  }
  const id =
    typeof raw.id === 'string' && raw.id.trim().length > 0
      ? raw.id.trim().slice(0, 40)
      : `room_${fallbackIdx + 1}`;
  return {
    schemaVersion: 1,
    id,
    name: sanitizeRoomName(raw.name, `Room ${fallbackIdx + 1}`),
    savedAtIso: typeof raw.savedAtIso === 'string' ? raw.savedAtIso : new Date().toISOString(),
    imageDataUrl: raw.imageDataUrl,
    calibration: sanitizePhotoCalibration(raw.calibration),
  };
}

function writeLibrary(storage: StorageLike, lib: SavedPhotoRoomLibrary): boolean {
  // Try writing full library; if quota is tight, progressively trim oldest inactive rooms!
  let rooms = lib.rooms.slice(0, MAX_SAVED_PHOTO_ROOMS);
  while (rooms.length > 0) {
    const activeId = rooms.some((r) => r.id === lib.activeRoomId) ? lib.activeRoomId : rooms[0].id;
    const payload: SavedPhotoRoomLibrary = {
      schemaVersion: 2,
      activeRoomId: activeId,
      rooms,
    };
    try {
      storage.setItem(PHOTO_ROOM_STORAGE_KEY, JSON.stringify(payload));
      return true;
    } catch {
      if (rooms.length === 1) return false;
      // Drop the oldest non-active room and retry
      const dropIdx = rooms.findIndex((r) => r.id !== activeId);
      if (dropIdx >= 0) {
        rooms = rooms.filter((_, i) => i !== dropIdx);
      } else {
        rooms = rooms.slice(0, rooms.length - 1);
      }
    }
  }
  try {
    storage.removeItem(PHOTO_ROOM_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads the full saved Photo Playroom library (losslessly migrating legacy v1 single-room saves).
 */
export function loadPhotoRoomLibrary(storage: StorageLike | null | undefined): SavedPhotoRoomLibrary {
  const empty: SavedPhotoRoomLibrary = { schemaVersion: 2, activeRoomId: null, rooms: [] };
  if (!storage) return empty;
  try {
    const raw = storage.getItem(PHOTO_ROOM_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<SavedPhotoRoomLibrary> & Partial<SavedPhotoRoom>;

    if (parsed.schemaVersion === 2 && Array.isArray(parsed.rooms)) {
      const rooms: SavedPhotoRoom[] = [];
      for (let i = 0; i < parsed.rooms.length && rooms.length < MAX_SAVED_PHOTO_ROOMS; i++) {
        const clean = normalizeSingleRoom(parsed.rooms[i], i);
        if (clean) rooms.push(clean);
      }
      const activeRoomId =
        typeof parsed.activeRoomId === 'string' && rooms.some((r) => r.id === parsed.activeRoomId)
          ? parsed.activeRoomId
          : (rooms[0]?.id ?? null);
      return { schemaVersion: 2, activeRoomId, rooms };
    }

    // Lossless migration from v1 single-room format
    if (parsed.schemaVersion === 1) {
      const single = normalizeSingleRoom(parsed, 0);
      if (!single) return empty;
      return { schemaVersion: 2, activeRoomId: single.id, rooms: [single] };
    }

    return empty;
  } catch {
    return empty;
  }
}

export function getActivePhotoRoom(library: SavedPhotoRoomLibrary): SavedPhotoRoom | null {
  if (library.rooms.length === 0) return null;
  if (library.activeRoomId) {
    const found = library.rooms.find((r) => r.id === library.activeRoomId);
    if (found) return found;
  }
  return library.rooms[0] ?? null;
}

/**
 * Saves or updates a room snapshot in the library and sets it as the active room for future sessions.
 * Pass `options.roomId` to update an existing room's calibration/name in place, or omit to save a new room!
 */
export function upsertPhotoRoom(
  storage: StorageLike | null | undefined,
  imageDataUrl: string,
  calibration: PhotoRoomCalibration,
  options?: { roomId?: string | null; name?: string },
): { library: SavedPhotoRoomLibrary; saved: SavedPhotoRoom } | null {
  if (!storage || typeof imageDataUrl !== 'string' || !imageDataUrl.startsWith('data:image/')) {
    return null;
  }
  if (imageDataUrl.length > MAX_DATA_URL_LENGTH) {
    return null;
  }

  const current = loadPhotoRoomLibrary(storage);
  const existingIdx = options?.roomId ? current.rooms.findIndex((r) => r.id === options.roomId) : -1;
  const nowIso = new Date().toISOString();

  let saved: SavedPhotoRoom;
  let nextRooms: SavedPhotoRoom[];

  if (existingIdx >= 0) {
    const prev = current.rooms[existingIdx];
    saved = {
      schemaVersion: 1,
      id: prev.id,
      name: sanitizeRoomName(options?.name ?? prev.name, prev.name),
      savedAtIso: nowIso,
      imageDataUrl,
      calibration: sanitizePhotoCalibration(calibration),
    };
    nextRooms = [saved, ...current.rooms.filter((_, i) => i !== existingIdx)];
  } else {
    const usedIds = new Set(current.rooms.map((r) => r.id));
    let id = `room_${Date.now().toString(36)}`;
    let suffix = 1;
    while (usedIds.has(id)) {
      id = `room_${Date.now().toString(36)}_${suffix++}`;
    }
    const defaultName = `Room ${current.rooms.length + 1}`;
    saved = {
      schemaVersion: 1,
      id,
      name: sanitizeRoomName(options?.name, defaultName),
      savedAtIso: nowIso,
      imageDataUrl,
      calibration: sanitizePhotoCalibration(calibration),
    };
    nextRooms = [saved, ...current.rooms].slice(0, MAX_SAVED_PHOTO_ROOMS);
  }

  const nextLib: SavedPhotoRoomLibrary = {
    schemaVersion: 2,
    activeRoomId: saved.id,
    rooms: nextRooms,
  };
  if (!writeLibrary(storage, nextLib)) {
    return null;
  }
  return { library: loadPhotoRoomLibrary(storage), saved };
}

export function setActivePhotoRoomId(
  storage: StorageLike | null | undefined,
  roomId: string,
): SavedPhotoRoomLibrary {
  const current = loadPhotoRoomLibrary(storage);
  if (!storage || !current.rooms.some((r) => r.id === roomId)) return current;
  const next: SavedPhotoRoomLibrary = { ...current, activeRoomId: roomId };
  writeLibrary(storage, next);
  return next;
}

export function deleteSavedPhotoRoom(
  storage: StorageLike | null | undefined,
  roomId: string,
): SavedPhotoRoomLibrary {
  const current = loadPhotoRoomLibrary(storage);
  if (!storage) return current;
  const remaining = current.rooms.filter((r) => r.id !== roomId);
  if (remaining.length === 0) {
    clearPhotoRoom(storage);
    return { schemaVersion: 2, activeRoomId: null, rooms: [] };
  }
  const nextActive =
    current.activeRoomId && remaining.some((r) => r.id === current.activeRoomId)
      ? current.activeRoomId
      : remaining[0].id;
  const next: SavedPhotoRoomLibrary = {
    schemaVersion: 2,
    activeRoomId: nextActive,
    rooms: remaining,
  };
  writeLibrary(storage, next);
  return next;
}

/**
 * Convenience single-room saver (updates active room or creates one if empty).
 */
export function savePhotoRoom(
  storage: StorageLike | null | undefined,
  imageDataUrl: string,
  calibration: PhotoRoomCalibration,
): SavedPhotoRoom | null {
  const current = loadPhotoRoomLibrary(storage);
  const active = getActivePhotoRoom(current);
  const res = upsertPhotoRoom(storage, imageDataUrl, calibration, {
    roomId: active?.imageDataUrl === imageDataUrl ? active.id : null,
    name: active?.imageDataUrl === imageDataUrl ? active.name : undefined,
  });
  return res ? res.saved : null;
}

export function loadPhotoRoom(storage: StorageLike | null | undefined): SavedPhotoRoom | null {
  return getActivePhotoRoom(loadPhotoRoomLibrary(storage));
}

export function clearPhotoRoom(storage: StorageLike | null | undefined): void {
  if (!storage) return;
  try {
    storage.removeItem(PHOTO_ROOM_STORAGE_KEY);
  } catch {
    // Ignore storage quota/security errors
  }
}
