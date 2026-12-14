import { describe, expect, it, vi } from 'vitest';
import {
  analyzeRoomPhoto,
  buildPlayAreaFromPhotoRoom,
  computePhotoCameraParams,
  DEFAULT_PHOTO_LIGHTING,
  photoUvToFloorXZ,
  sanitizePhotoCalibration,
  worldToPhotoUv,
  type PhotoRoomCalibration,
} from '../../../src/core/spatial/photoRoomScanner.ts';
import {
  clearPhotoRoom,
  deleteSavedPhotoRoom,
  getActivePhotoRoom,
  loadPhotoRoomLibrary,
  MAX_SAVED_PHOTO_ROOMS,
  PHOTO_ROOM_STORAGE_KEY,
  setActivePhotoRoomId,
  summarizePhotoRoom,
  upsertPhotoRoom,
  type StorageLike,
} from '../../../src/core/persistence/photoRoomStore.ts';

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

/**
 * Generates a deterministic synthetic living-room RGBA buffer (`160x120`) with:
 * - Warm sunlit cream wall above `floorRow`
 * - Oak floor below `floorRow` with converging diagonal plank seams
 * - Solid terracotta sofa on the left (`u: 0.12..0.46`)
 * - Open-underneath wooden table on the right (`u: 0.64..0.88`, dark/floor underside gap)
 * - Floating dark-wood wall shelf high on the back wall (`v: ~0.22`)
 */
function makeSyntheticRoomRgba(width = 160, height = 120): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  const floorRow = Math.round(height * 0.56);

  const fillRect = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    r: number,
    g: number,
    b: number,
  ): void => {
    const ix0 = Math.max(0, Math.floor(x0));
    const iy0 = Math.max(0, Math.floor(y0));
    const ix1 = Math.min(width, Math.ceil(x1));
    const iy1 = Math.min(height, Math.ceil(y1));
    for (let y = iy0; y < iy1; y++) {
      for (let x = ix0; x < ix1; x++) {
        const p = (y * width + x) * 4;
        buf[p] = r;
        buf[p + 1] = g;
        buf[p + 2] = b;
        buf[p + 3] = 255;
      }
    }
  };

  // Back wall (warm cream)
  fillRect(0, 0, width, floorRow, 232, 224, 210);
  // Floor (warm tan oak)
  fillRect(0, floorRow, width, height, 198, 164, 126);

  // Diagonal perspective floorboards converging toward (width/2, height*0.36)
  for (let y = floorRow; y < height; y++) {
    const t = (y - height * 0.36) / (height * 0.64);
    for (let seam = -3; seam <= 3; seam++) {
      const sx = Math.round(width * 0.5 + seam * 22 * t);
      if (sx >= 1 && sx < width - 1) {
        const p = (y * width + sx) * 4;
        buf[p] = 148;
        buf[p + 1] = 112;
        buf[p + 2] = 76;
      }
    }
  }

  // High wooden wall shelf (v: 0.20..0.24, u: 0.20..0.52)
  fillRect(width * 0.2, height * 0.2, width * 0.52, height * 0.24, 96, 62, 36);

  // Solid terracotta couch (u: 0.12..0.46, v: 0.40..0.63)
  fillRect(width * 0.12, height * 0.4, width * 0.46, height * 0.63, 152, 82, 62);

  // Open-underneath table (u: 0.64..0.88, top v: 0.49..0.54, open dark/floor gap v: 0.54..0.66)
  fillRect(width * 0.64, height * 0.49, width * 0.88, height * 0.55, 118, 76, 44);
  // Dark shadow under tabletop + slender legs on outer edges
  fillRect(width * 0.64, height * 0.55, width * 0.88, height * 0.66, 62, 48, 36);

  return buf;
}

describe('Photo Room Scanner & Perspective Math', () => {
  const baseCal: PhotoRoomCalibration = sanitizePhotoCalibration({
    imageWidth: 1280,
    imageHeight: 720,
    horizonY: 0.36,
    floorLineY: 0.56,
    cameraHeightM: 1.15,
    cameraFovDeg: 48,
    nestU: 0.5,
    nestV: 0.78,
    zones: [],
    lighting: DEFAULT_PHOTO_LIGHTING,
  });

  it('round-trips photo UV -> 3D floor XZ -> photo UV accurately across the floor', () => {
    const samples: Array<[number, number]> = [
      [0.5, 0.78],
      [0.25, 0.66],
      [0.78, 0.84],
      [0.42, 0.6],
    ];
    for (const [u, v] of samples) {
      const floor = photoUvToFloorXZ(baseCal, u, v, 0, 8.0);
      expect(floor).not.toBeNull();
      expect(floor!.z).toBeLessThan(-0.3);

      const proj = worldToPhotoUv(baseCal, floor!.x, 0, floor!.z);
      expect(proj.inFront).toBe(true);
      expect(proj.u).toBeCloseTo(u, 3);
      expect(proj.v).toBeCloseTo(v, 3);
    }
  });

  it('returns null for pixels at or above the horizon line', () => {
    expect(photoUvToFloorXZ(baseCal, 0.5, baseCal.horizonY)).toBeNull();
    expect(photoUvToFloorXZ(baseCal, 0.5, 0.15)).toBeNull();
  });

  it('keeps camera horizontal/vertical FOV pixel-locked under object-fit: cover across portrait & ultrawide viewports', () => {
    const exact = computePhotoCameraParams(baseCal, 1280, 720);
    expect(exact.fovYDeg).toBeCloseTo(48, 3);
    expect(exact.visibleU0).toBeCloseTo(0, 4);
    expect(exact.visibleV0).toBeCloseTo(0, 4);

    // Ultrawide viewport (wider than 16:9 photo) -> shrinks vertical FOV to match cropped cover height
    const ultra = computePhotoCameraParams(baseCal, 2560, 720);
    expect(ultra.fovYDeg).toBeLessThan(exact.fovYDeg);
    expect(ultra.visibleV0).toBeGreaterThan(0.2);
    expect(ultra.visibleU0).toBe(0);

    // Portrait tablet/phone viewport (taller than 16:9 photo) -> keeps full vertical FOV and crops U
    const portrait = computePhotoCameraParams(baseCal, 720, 1280);
    expect(portrait.fovYDeg).toBeCloseTo(48, 3);
    expect(portrait.visibleU0).toBeGreaterThan(0.25);
    expect(portrait.visibleV0).toBe(0);
  });

  it('automatically scans a synthetic living room photo for floor line, furniture zones, and warm lighting', () => {
    const rgba = makeSyntheticRoomRgba(160, 120);
    const cal = analyzeRoomPhoto(rgba, 160, 120, 1280, 720);

    expect(cal.imageWidth).toBe(1280);
    expect(cal.imageHeight).toBe(720);
    expect(cal.floorLineY).toBeGreaterThan(0.45);
    expect(cal.floorLineY).toBeLessThan(0.68);
    expect(cal.horizonY).toBeLessThan(cal.floorLineY - 0.06);
    expect(cal.zones.length).toBeGreaterThanOrEqual(2);
    expect(cal.zones.some((z) => z.kind === 'couch' || z.kind === 'table')).toBe(true);
    expect(cal.zones.some((z) => z.kind === 'shelf')).toBe(true);
    expect(cal.lighting.warmth).toBeGreaterThan(0);
  });

  it('builds a full 3D RoomPlayArea with HopSurfaces, under-table HideoutSpots, HighRoosts, WallClings & BlockedGrid', () => {
    const cal: PhotoRoomCalibration = sanitizePhotoCalibration({
      ...baseCal,
      zones: [
        {
          id: 'z_couch',
          kind: 'couch',
          label: 'couch',
          u0: 0.12,
          v0: 0.4,
          u1: 0.48,
          v1: 0.62,
          openUnderneath: false,
        },
        {
          id: 'z_table',
          kind: 'table',
          label: 'table',
          u0: 0.64,
          v0: 0.49,
          u1: 0.88,
          v1: 0.68,
          openUnderneath: true,
        },
        { id: 'z_shelf', kind: 'shelf', label: 'wall shelf', u0: 0.2, v0: 0.2, u1: 0.52, v1: 0.25 },
      ],
    });

    const built = buildPlayAreaFromPhotoRoom(cal);
    const area = built.playArea;

    expect(area.floorY).toBe(0);
    expect(area.obstacles.length).toBe(2);
    expect(area.hopSurfaces.length).toBeGreaterThanOrEqual(2);
    expect((area.hideouts ?? []).length).toBeGreaterThanOrEqual(1);
    expect(area.highRoosts.length).toBe(1);
    expect(area.wallClings.length).toBe(4);
    expect((area.wallPlanes ?? []).length).toBe(3);
    expect(area.blockedGrid).not.toBeNull();
    expect(built.nestPos.y).toBe(0);
    expect(built.nestPos.z).toBeLessThan(-0.5);
  });
});

describe('Photo Room Persistence Store', () => {
  it('saves, loads, summarizes, and clears a room photo + calibration cleanly', () => {
    const store = makeMemoryStorage();
    const cal = sanitizePhotoCalibration({
      imageWidth: 1024,
      imageHeight: 768,
      horizonY: 0.34,
      floorLineY: 0.58,
      cameraHeightM: 1.12,
      cameraFovDeg: 48,
      nestU: 0.48,
      nestV: 0.8,
      zones: [
        { id: 'c1', kind: 'couch', label: 'couch', u0: 0.1, v0: 0.42, u1: 0.45, v1: 0.62 },
        {
          id: 't1',
          kind: 'table',
          label: 'table',
          u0: 0.62,
          v0: 0.5,
          u1: 0.86,
          v1: 0.68,
          openUnderneath: true,
        },
      ],
      lighting: DEFAULT_PHOTO_LIGHTING,
    });

    const saved = upsertPhotoRoom(store, 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', cal);
    expect(saved).not.toBeNull();

    const loaded = getActivePhotoRoom(loadPhotoRoomLibrary(store));
    expect(loaded).not.toBeNull();
    expect(loaded!.calibration.horizonY).toBeCloseTo(0.34, 3);
    expect(loaded!.calibration.zones).toHaveLength(2);
    expect(summarizePhotoRoom(loaded)).toEqual({
      zoneCount: 2,
      couchCount: 1,
      tableCount: 1,
      shelfCount: 0,
    });

    clearPhotoRoom(store);
    expect(getActivePhotoRoom(loadPhotoRoomLibrary(store))).toBeNull();
  });

  it('rejects non-image URLs, oversized payloads, and corrupt JSON safely', () => {
    const store = makeMemoryStorage();
    const cal = sanitizePhotoCalibration({
      imageWidth: 800,
      imageHeight: 600,
      horizonY: 0.35,
      floorLineY: 0.56,
      cameraHeightM: 1.15,
      cameraFovDeg: 48,
      nestU: 0.5,
      nestV: 0.78,
      zones: [],
      lighting: DEFAULT_PHOTO_LIGHTING,
    });

    expect(upsertPhotoRoom(store, 'https://example.com/evil.jpg', cal)).toBeNull();
    expect(upsertPhotoRoom(store, `data:image/jpeg;base64,${'A'.repeat(1_850_000)}`, cal)).toBeNull();

    store.setItem(PHOTO_ROOM_STORAGE_KEY, '{not valid json');
    expect(getActivePhotoRoom(loadPhotoRoomLibrary(store))).toBeNull();
  });

  it('writes and returns the library from upsertPhotoRoom() with a single storage read and single JSON.parse', () => {
    const map = new Map<string, string>();
    const getItem = vi.fn<(k: string) => string | null>((k) => map.get(k) ?? null);
    const setItem = vi.fn<(k: string, v: string) => void>((k, v) => {
      map.set(k, v);
    });
    const removeItem = vi.fn<(k: string) => void>((k) => {
      map.delete(k);
    });
    const store: StorageLike = { getItem, setItem, removeItem };
    const cal = sanitizePhotoCalibration({
      imageWidth: 1280,
      imageHeight: 720,
      horizonY: 0.35,
      floorLineY: 0.56,
      cameraHeightM: 1.15,
      cameraFovDeg: 48,
      nestU: 0.5,
      nestV: 0.78,
      zones: [],
      lighting: DEFAULT_PHOTO_LIGHTING,
    });

    // Seed an initial room so the next upsert must parse existing storage once
    const first = upsertPhotoRoom(store, 'data:image/jpeg;base64,ROOM1', cal, { name: 'Room 1' });
    expect(first).not.toBeNull();

    getItem.mockClear();
    const parseSpy = vi.spyOn(JSON, 'parse');
    try {
      const second = upsertPhotoRoom(store, 'data:image/jpeg;base64,ROOM2', cal, { name: 'Room 2' });
      expect(second).not.toBeNull();
      expect(second!.library.rooms).toHaveLength(2);
      expect(second!.library.activeRoomId).toBe(second!.saved.id);
      expect(getItem).toHaveBeenCalledTimes(1);
      expect(parseSpy).toHaveBeenCalledTimes(1);
    } finally {
      parseSpy.mockRestore();
    }
  });

  it('supports saving multiple room snapshots (up to 3), switching rooms, renaming, deleting, and migrating legacy v1 saves', () => {
    const store = makeMemoryStorage();
    const cal = sanitizePhotoCalibration({
      imageWidth: 1280,
      imageHeight: 720,
      horizonY: 0.35,
      floorLineY: 0.56,
      cameraHeightM: 1.15,
      cameraFovDeg: 48,
      nestU: 0.5,
      nestV: 0.78,
      zones: [],
      lighting: DEFAULT_PHOTO_LIGHTING,
    });

    // Legacy v1 single-room format migrates cleanly to v2 library
    store.setItem(
      PHOTO_ROOM_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        savedAtIso: '2026-12-10T10:00:00.000Z',
        imageDataUrl: 'data:image/jpeg;base64,LEGACY',
        calibration: cal,
      }),
    );
    const migrated = loadPhotoRoomLibrary(store);
    expect(migrated.rooms).toHaveLength(1);
    expect(getActivePhotoRoom(migrated)?.imageDataUrl).toBe('data:image/jpeg;base64,LEGACY');

    // Add 2 more named room snapshots (3 total)
    const r2 = upsertPhotoRoom(store, 'data:image/jpeg;base64,LIVING', cal, { name: 'Living Room' });
    expect(r2).not.toBeNull();
    const r3 = upsertPhotoRoom(store, 'data:image/jpeg;base64,BEDROOM', cal, { name: 'Kids Bedroom' });
    expect(r3).not.toBeNull();
    expect(r3!.library.rooms).toHaveLength(MAX_SAVED_PHOTO_ROOMS);
    expect(r3!.library.activeRoomId).toBe(r3!.saved.id);

    // Adding a 4th caps cleanly at MAX_SAVED_PHOTO_ROOMS
    const r4 = upsertPhotoRoom(store, 'data:image/jpeg;base64,PLAYROOM', cal, { name: 'Playroom' });
    expect(r4!.library.rooms).toHaveLength(MAX_SAVED_PHOTO_ROOMS);

    // Switch active room back to Living Room and verify persistence
    const switched = setActivePhotoRoomId(store, r2!.saved.id);
    expect(getActivePhotoRoom(switched)?.name).toBe('Living Room');

    // Update Living Room name in place
    const renamed = upsertPhotoRoom(store, 'data:image/jpeg;base64,LIVING', cal, {
      roomId: r2!.saved.id,
      name: 'Cozy Lounge',
    });
    expect(getActivePhotoRoom(renamed!.library)?.name).toBe('Cozy Lounge');

    // Delete active room -> automatically promotes next saved room
    const afterDel = deleteSavedPhotoRoom(store, r2!.saved.id);
    expect(afterDel.rooms).toHaveLength(2);
    expect(getActivePhotoRoom(afterDel)).not.toBeNull();
  });
});
