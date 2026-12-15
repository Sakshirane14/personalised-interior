import { headingToVastuDirection, normalizeAngle } from './compassUtils';

export type ImageDirectionReference = 'magnetic_north' | 'true_north' | 'unknown';

export interface ImageDirectionMetadata {
  headingDegrees: number | null;
  direction: string | null;
  directionSource: 'image_metadata' | 'unavailable';
  headingReference: ImageDirectionReference;
  captureTimestamp: string | null;
  accuracyDegrees: number | null;
  isReliable: boolean;
}

interface TiffEntry {
  type: number;
  count: number;
  valueOffset: number;
}

export async function readExifImageDirection(file: File): Promise<ImageDirectionMetadata> {
  const unavailable: ImageDirectionMetadata = {
    headingDegrees: null,
    direction: null,
    directionSource: 'unavailable',
    headingReference: 'unknown',
    captureTimestamp: null,
    accuracyDegrees: null,
    isReliable: false,
  };
  if (file.type !== 'image/jpeg') return unavailable;

  try {
    const view = new DataView(await file.arrayBuffer());
    const tiffStart = findExifTiff(view);
    if (tiffStart < 0) return unavailable;

    const byteOrder = view.getUint16(tiffStart);
    if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) return unavailable;
    const littleEndian = byteOrder === 0x4949;
    const read16 = (offset: number) => view.getUint16(offset, littleEndian);
    const read32 = (offset: number) => view.getUint32(offset, littleEndian);
    if (read16(tiffStart + 2) !== 42) return unavailable;

    const readEntries = (relativeOffset: number): Map<number, TiffEntry> => {
      const ifdOffset = tiffStart + relativeOffset;
      const count = read16(ifdOffset);
      const entries = new Map<number, TiffEntry>();
      for (let index = 0; index < count; index += 1) {
        const offset = ifdOffset + 2 + index * 12;
        const tag = read16(offset);
        entries.set(tag, {
          type: read16(offset + 2),
          count: read32(offset + 4),
          valueOffset: offset + 8,
        });
      }
      return entries;
    };
    const readText = (entry: TiffEntry | undefined): string | null => {
      if (!entry || entry.type !== 2 || entry.count < 1 || entry.count > 128) return null;
      const start = entry.count <= 4 ? entry.valueOffset : tiffStart + read32(entry.valueOffset);
      let value = '';
      for (let index = 0; index < entry.count; index += 1) {
        const character = view.getUint8(start + index);
        if (character === 0) break;
        value += String.fromCharCode(character);
      }
      return value || null;
    };
    const ifd0 = readEntries(read32(tiffStart + 4));
    const exifIfdOffset = ifd0.get(0x8769);
    const exifIfd = exifIfdOffset?.type === 4
      ? readEntries(read32(exifIfdOffset.valueOffset))
      : new Map<number, TiffEntry>();
    const dateText = readText(exifIfd.get(0x9003));
    const normalizedTimestamp = dateText?.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/)
      ? dateText.replace(/^(\d{4}):(\d{2}):(\d{2}) /, '$1-$2-$3T')
      : null;

    const gpsPointer = ifd0.get(0x8825);
    if (gpsPointer?.type !== 4) return { ...unavailable, captureTimestamp: normalizedTimestamp };
    const gpsIfd = readEntries(read32(gpsPointer.valueOffset));
    const reference = readText(gpsIfd.get(0x0010))?.toUpperCase();
    const directionEntry = gpsIfd.get(0x0011);
    if (!directionEntry || directionEntry.type !== 5 || directionEntry.count !== 1) {
      return { ...unavailable, captureTimestamp: normalizedTimestamp };
    }

    const rationalOffset = tiffStart + read32(directionEntry.valueOffset);
    const numerator = read32(rationalOffset);
    const denominator = read32(rationalOffset + 4);
    const heading = denominator ? numerator / denominator : Number.NaN;
    if (!Number.isFinite(heading) || heading < 0 || heading > 360 || (reference !== 'T' && reference !== 'M')) {
      return { ...unavailable, captureTimestamp: normalizedTimestamp };
    }

    const headingDegrees = normalizeAngle(heading);
    return {
      headingDegrees,
      direction: headingToVastuDirection(headingDegrees),
      directionSource: 'image_metadata',
      headingReference: reference === 'T' ? 'true_north' : 'magnetic_north',
      captureTimestamp: normalizedTimestamp,
      accuracyDegrees: null,
      isReliable: true,
    };
  } catch (error) {
    if (error instanceof RangeError) return unavailable;
    throw error;
  }
}

function findExifTiff(view: DataView): number {
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return -1;
  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) return -1;
    const marker = view.getUint8(offset + 1);
    const segmentLength = view.getUint16(offset + 2);
    const segmentStart = offset + 4;
    if (segmentLength < 2 || segmentStart + segmentLength - 2 > view.byteLength) return -1;
    if (
      marker === 0xe1 &&
      segmentLength >= 8 &&
      view.getUint32(segmentStart) === 0x45786966 &&
      view.getUint16(segmentStart + 4) === 0
    ) {
      return segmentStart + 6;
    }
    if (marker === 0xda || marker === 0xd9) return -1;
    offset = segmentStart + segmentLength - 2;
  }
  return -1;
}
