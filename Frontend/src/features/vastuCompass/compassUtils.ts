export type Cardinal = 'north' | 'east' | 'south' | 'west';
export type VastuDirection =
  | Cardinal
  | 'northeast'
  | 'southeast'
  | 'southwest'
  | 'northwest';

export function normalizeAngle(angle: number): number {
  const a = angle % 360;
  return a < 0 ? a + 360 : a;
}

export function deviceOrientationToHeading(
  reading: {
    alpha: number | null;
    absolute: boolean;
    webkitCompassHeading?: number;
  },
  isAbsoluteEvent = false
): number | null {
  if (
    typeof reading.webkitCompassHeading === 'number' &&
    Number.isFinite(reading.webkitCompassHeading)
  ) {
    return normalizeAngle(reading.webkitCompassHeading);
  }

  if (
    (reading.absolute || isAbsoluteEvent) &&
    typeof reading.alpha === 'number' &&
    Number.isFinite(reading.alpha)
  ) {
    return normalizeAngle(360 - reading.alpha);
  }

  return null;
}

export interface CameraFacingOrientation {
  alpha: number | null;
  beta: number | null;
  gamma: number | null;
  absolute: boolean;
  webkitCompassHeading?: number;
  webkitCompassAccuracy?: number;
}

export function deviceOrientationToCameraHeading(
  reading: CameraFacingOrientation,
  isAbsoluteEvent = false
): number | null {
  const { beta, gamma } = reading;
  if (
    typeof beta !== 'number' ||
    !Number.isFinite(beta) ||
    typeof gamma !== 'number' ||
    !Number.isFinite(gamma)
  ) {
    return null;
  }

  const hasWebkitHeading =
    typeof reading.webkitCompassHeading === 'number' &&
    Number.isFinite(reading.webkitCompassHeading);
  if (
    hasWebkitHeading &&
    typeof reading.webkitCompassAccuracy === 'number' &&
    (reading.webkitCompassAccuracy < 0 || reading.webkitCompassAccuracy > 45)
  ) {
    return null;
  }

  if (!hasWebkitHeading && !(reading.absolute || isAbsoluteEvent)) {
    return null;
  }

  const alpha = hasWebkitHeading
    ? normalizeAngle(360 - reading.webkitCompassHeading!)
    : reading.alpha;
  if (typeof alpha !== 'number' || !Number.isFinite(alpha)) return null;

  const a = (alpha * Math.PI) / 180;
  const b = (beta * Math.PI) / 180;
  const g = (gamma * Math.PI) / 180;
  const sinA = Math.sin(a);
  const cosA = Math.cos(a);
  const sinB = Math.sin(b);
  const cosB = Math.cos(b);
  const sinG = Math.sin(g);
  const cosG = Math.cos(g);

  // Transform the rear-camera optical axis through the full device orientation.
  const east = -(cosA * sinG + cosG * sinA * sinB);
  const north = -(sinA * sinG - cosA * cosG * sinB);
  if (Math.hypot(east, north) < 0.25) return null;

  return normalizeAngle((Math.atan2(east, north) * 180) / Math.PI);
}

let orientationPermission: Promise<'granted' | 'denied' | 'unsupported'> | null = null;

export function requestDeviceOrientationPermission(): Promise<'granted' | 'denied' | 'unsupported'> {
  if (typeof window === 'undefined' || !window.DeviceOrientationEvent) {
    return Promise.resolve('unsupported');
  }
  if (orientationPermission) return orientationPermission;

  const OrientationEvent = window.DeviceOrientationEvent as typeof DeviceOrientationEvent & {
    requestPermission?: () => Promise<'granted' | 'denied'>;
  };
  if (!OrientationEvent.requestPermission) {
    orientationPermission = Promise.resolve('granted');
    return orientationPermission;
  }
  try {
    orientationPermission = OrientationEvent.requestPermission()
      .then((result) => result === 'granted' ? 'granted' : 'denied')
      .catch(() => 'denied');
  } catch {
    orientationPermission = Promise.resolve('denied');
  }
  return orientationPermission;
}

export function snapAngle(angle: number, stepDegrees = 90): number {
  const a = normalizeAngle(angle);
  const snapped = Math.round(a / stepDegrees) * stepDegrees;
  return normalizeAngle(snapped);
}

export function headingToVastuDirection(heading: number): VastuDirection {
  const directions: VastuDirection[] = [
    'north',
    'northeast',
    'east',
    'southeast',
    'south',
    'southwest',
    'west',
    'northwest',
  ];
  return directions[Math.round(normalizeAngle(heading) / 45) % directions.length];
}

export function mapSlotsToDirections<T>(
  slotValues: Record<Cardinal, T>,
  mappedDirections: Record<Cardinal, Cardinal>
): Record<Cardinal, T> {
  const slots: Cardinal[] = ['north', 'east', 'south', 'west'];
  const valueForDirection = (direction: Cardinal): T => {
    const slot = slots.find((candidate) => mappedDirections[candidate] === direction);
    if (!slot) throw new Error(`No image slot is mapped to ${direction}.`);
    return slotValues[slot];
  };

  return {
    north: valueForDirection('north'),
    east: valueForDirection('east'),
    south: valueForDirection('south'),
    west: valueForDirection('west'),
  };
}

export function angleToMappedDirections(angle: number): Record<Cardinal, Cardinal> {
  const a = normalizeAngle(angle);
  const steps = Math.round(a / 90) % 4;

  const base: Cardinal[] = ['north', 'east', 'south', 'west'];
  const rotateRight = (arr: Cardinal[], k: number) => {
    const n = arr.length;
    const r = ((k % n) + n) % n;
    return [...arr.slice(n - r), ...arr.slice(0, n - r)];
  };

  const labelsForSlots = rotateRight(base, steps);

  return {
    north: labelsForSlots[0],
    east: labelsForSlots[1],
    south: labelsForSlots[2],
    west: labelsForSlots[3],
  };
}
