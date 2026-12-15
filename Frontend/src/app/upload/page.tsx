'use client';

import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeftIcon,
  CameraIcon,
  CheckIcon,
  CompassIcon,
  ImageIcon,
  RefreshCwIcon,
  UploadIcon,
  XIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { uploadService, type PhotoDirectionMetadata } from '../../services/apiService';
import { useAuthStore } from '../../store/authStore';
import {
  deviceOrientationToCameraHeading,
  headingToVastuDirection,
  requestDeviceOrientationPermission,
  type VastuDirection,
} from '../../features/vastuCompass/compassUtils';
import { readExifImageDirection } from '../../features/vastuCompass/imageDirection';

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

type PhotoSource = 'upload' | 'camera';
type PhotoViewLabel = '' | 'front_view' | 'side_view' | 'opposite_view' | 'additional_view';

interface RoomPhotoSelection {
  id: string;
  file: File;
  label: PhotoViewLabel;
  direction: PhotoDirectionMetadata;
}

interface CameraHeading {
  headingDegrees: number;
  direction: VastuDirection;
  headingReference: 'magnetic_north' | 'true_north' | 'unknown';
  accuracyDegrees: number | null;
  capturedAt: string;
}

type CameraCompassStatus = 'idle' | 'calibrating' | 'active' | 'unavailable' | 'permission_denied';

const viewLabels: { value: PhotoViewLabel; label: string }[] = [
  { value: '', label: 'No view label' },
  { value: 'front_view', label: 'Front view' },
  { value: 'side_view', label: 'Side view' },
  { value: 'opposite_view', label: 'Opposite view' },
  { value: 'additional_view', label: 'Additional view' },
];

export default function UploadPage() {
  const { isAuthenticated, initializeAuth } = useAuthStore();
  const [photoSource, setPhotoSource] = useState<PhotoSource>('upload');
  const [roomLocation, setRoomLocation] = useState<VastuDirection | ''>('');
  const [photos, setPhotos] = useState<RoomPhotoSelection[]>([]);
  const [primaryPhotoId, setPrimaryPhotoId] = useState('');
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);
  const [roomDimensions, setRoomDimensions] = useState({ width: '', length: '', height: '' });
  const [generateAdditionalAngles, setGenerateAdditionalAngles] = useState(true);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [isStartingCamera, setIsStartingCamera] = useState(false);
  const [cameraHeading, setCameraHeading] = useState<CameraHeading | null>(null);
  const [cameraCompassStatus, setCameraCompassStatus] = useState<CameraCompassStatus>('idle');
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraHeadingRef = useRef<CameraHeading | null>(null);
  const cameraPermissionRef = useRef<CameraCompassStatus>('idle');
  const router = useRouter();

  useEffect(() => {
    void initializeAuth();
  }, [initializeAuth]);

  useEffect(() => {
    if (videoRef.current && cameraStream) {
      videoRef.current.srcObject = cameraStream;
    }
    return () => cameraStream?.getTracks().forEach((track) => track.stop());
  }, [cameraStream]);

  useEffect(() => {
    if (!cameraStream) return;

    let lastReadingAt = 0;
    const samples: number[] = [];
    setCameraCompassStatus(
      cameraPermissionRef.current === 'permission_denied'
        ? 'permission_denied'
        : cameraPermissionRef.current === 'unavailable'
          ? 'unavailable'
          : 'calibrating'
    );
    const handleOrientation = (event: Event) => {
      const reading = event as DeviceOrientationEvent & {
        webkitCompassHeading?: number;
        webkitCompassAccuracy?: number;
      };
      const heading = deviceOrientationToCameraHeading(
        reading,
        event.type === 'deviceorientationabsolute'
      );
      const accuracy = typeof reading.webkitCompassAccuracy === 'number'
        && Number.isFinite(reading.webkitCompassAccuracy)
        && reading.webkitCompassAccuracy >= 0
        ? reading.webkitCompassAccuracy
        : null;
      if (heading === null || (accuracy !== null && accuracy > 35)) return;

      samples.push(heading);
      if (samples.length > 5) samples.shift();
      lastReadingAt = Date.now();
      const meanX = samples.reduce((sum, value) => sum + Math.sin((value * Math.PI) / 180), 0);
      const meanY = samples.reduce((sum, value) => sum + Math.cos((value * Math.PI) / 180), 0);
      const mean = (Math.atan2(meanX, meanY) * 180) / Math.PI;
      const meanHeading = (mean + 360) % 360;
      const spread = Math.max(...samples.map((value) => {
        const difference = Math.abs(value - meanHeading);
        return Math.min(difference, 360 - difference);
      }));

      if (samples.length < 3 || spread > 15) {
        cameraHeadingRef.current = null;
        setCameraHeading(null);
        setCameraCompassStatus('calibrating');
        return;
      }

      const nextHeading: CameraHeading = {
        headingDegrees: meanHeading,
        direction: headingToVastuDirection(meanHeading),
        headingReference: typeof reading.webkitCompassHeading === 'number'
          ? 'magnetic_north'
          : 'unknown',
        accuracyDegrees: accuracy,
        capturedAt: new Date().toISOString(),
      };
      cameraHeadingRef.current = nextHeading;
      setCameraHeading(nextHeading);
      setCameraCompassStatus('active');
    };

    window.addEventListener('deviceorientation', handleOrientation);
    window.addEventListener('deviceorientationabsolute', handleOrientation);
    const staleTimer = window.setInterval(() => {
      if (!lastReadingAt || Date.now() - lastReadingAt <= 1500) return;
      cameraHeadingRef.current = null;
      setCameraHeading(null);
      setCameraCompassStatus('unavailable');
      lastReadingAt = 0;
      samples.length = 0;
    }, 500);
    const unavailableTimer = window.setTimeout(() => {
      if (lastReadingAt || cameraPermissionRef.current === 'permission_denied') return;
      setCameraCompassStatus('unavailable');
    }, 10000);

    return () => {
      window.removeEventListener('deviceorientation', handleOrientation);
      window.removeEventListener('deviceorientationabsolute', handleOrientation);
      window.clearInterval(staleTimer);
      window.clearTimeout(unavailableTimer);
      cameraHeadingRef.current = null;
    };
  }, [cameraStream]);

  useEffect(() => {
    const objectUrls = photos.map(({ file }) => URL.createObjectURL(file));
    setPreviewUrls(objectUrls);
    return () => objectUrls.forEach((url) => URL.revokeObjectURL(url));
  }, [photos]);

  const primaryIndex = photos.findIndex(({ id }) => id === primaryPhotoId);

  const addPhotos = async (files: File[], capturedHeading?: CameraHeading | null) => {
    if (photos.length + files.length > 4) {
      setError('You can add up to four photos of the same room.');
      return;
    }
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    const invalidFile = files.find((file) => !allowedTypes.includes(file.type) || file.size > 10 * 1024 * 1024);
    if (invalidFile) {
      setError('Each photo must be a JPEG, PNG, or WebP image smaller than 10MB.');
      return;
    }
    try {
      const newPhotos = await Promise.all(files.map(async (file): Promise<RoomPhotoSelection> => {
        const exifDirection = capturedHeading ? null : await readExifImageDirection(file);
        const direction: PhotoDirectionMetadata = capturedHeading
          ? {
              capture_timestamp: capturedHeading.capturedAt,
              heading_degrees: capturedHeading.headingDegrees,
              direction: capturedHeading.direction,
              direction_source: 'automatic_compass',
              heading_reference: capturedHeading.headingReference,
              accuracy_degrees: capturedHeading.accuracyDegrees,
              is_reliable: true,
            }
          : {
              capture_timestamp: exifDirection?.captureTimestamp ?? null,
              heading_degrees: exifDirection?.headingDegrees ?? null,
              direction: exifDirection?.direction ?? null,
              direction_source: exifDirection?.directionSource ?? 'unavailable',
              heading_reference: exifDirection?.headingReference ?? 'unknown',
              accuracy_degrees: exifDirection?.accuracyDegrees ?? null,
              is_reliable: exifDirection?.isReliable ?? false,
            };
        return {
          id: window.crypto.randomUUID(),
          file,
          label: '',
          direction,
        };
      }));
      setPhotos((current) => [...current, ...newPhotos]);
      if (primaryIndex < 0 && newPhotos[0]) setPrimaryPhotoId(newPhotos[0].id);
      setError(null);
    } catch (metadataError) {
      console.error('Could not read photo metadata:', metadataError);
      setError("We couldn't read this photo's direction details. You can set them manually.");
    }
  };

  const removePhoto = (photoId: string) => {
    const remaining = photos.filter(({ id }) => id !== photoId);
    setPhotos(remaining);
    if (primaryPhotoId === photoId) setPrimaryPhotoId(remaining[0]?.id ?? '');
  };

  const startCamera = async () => {
    setError(null);
    setIsStartingCamera(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Camera access is unavailable. Use HTTPS or localhost, or upload a photo instead.');
      }
      const orientationPermission = requestDeviceOrientationPermission();
      const cameraPermission = navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' } },
      });
      const [orientationResult, cameraResult] = await Promise.allSettled([
        orientationPermission,
        cameraPermission,
      ]);
      if (orientationResult.status === 'fulfilled' && orientationResult.value === 'granted') {
        cameraPermissionRef.current = 'calibrating';
        setCameraCompassStatus('calibrating');
      } else if (orientationResult.status === 'fulfilled' && orientationResult.value === 'denied') {
        cameraPermissionRef.current = 'permission_denied';
        setCameraCompassStatus('permission_denied');
      } else {
        cameraPermissionRef.current = 'unavailable';
        setCameraCompassStatus('unavailable');
      }
      if (cameraResult.status === 'rejected') throw cameraResult.reason;
      setCameraStream(cameraResult.value);
    } catch (cameraError) {
      console.error('Could not open the camera:', cameraError);
      setError('Camera access is unavailable. Please check your device permissions or upload a photo instead.');
      cameraPermissionRef.current = 'idle';
    } finally {
      setIsStartingCamera(false);
    }
  };

  const capturePhoto = async () => {
    const video = videoRef.current;
    if (!video?.videoWidth || !video.videoHeight) {
      setError('The camera is not ready yet. Wait for the preview, then try again.');
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) {
      setError('Could not capture the camera frame. Please try again.');
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) {
      setError('Could not create a photo from the camera frame. Please try again.');
      return;
    }
    await addPhotos(
      [new File([blob], `antar-aalay-room-${Date.now()}.jpg`, { type: 'image/jpeg' })],
      cameraHeadingRef.current
    );
  };

  const handleUpload = async () => {
    setError(null);
    if (!isAuthenticated) {
      router.push('/login');
      return;
    }
    if (photos.length === 0) {
      setError('Choose at least one photo of the room or take one with the camera.');
      return;
    }
    const dimensionValues = [roomDimensions.width, roomDimensions.length, roomDimensions.height];
    const hasAnyDimension = dimensionValues.some((value) => value.trim() !== '');
    const hasAllDimensions = dimensionValues.every((value) => value.trim() !== '');
    if (hasAnyDimension && !hasAllDimensions) {
      setError('Enter width, length, and height together, or leave all three blank.');
      return;
    }
    const dimensions = hasAllDimensions
      ? {
          width: Number(roomDimensions.width),
          length: Number(roomDimensions.length),
          height: Number(roomDimensions.height),
        }
      : undefined;
    if (dimensions && (
      !Object.values(dimensions).every(Number.isFinite)
      || dimensions.width < 2.4 || dimensions.width > 10
      || dimensions.length < 2.4 || dimensions.length > 10
      || dimensions.height < 2.2 || dimensions.height > 4.5
    )) {
      setError('Use width and length from 2.4–10m and height from 2.2–4.5m.');
      return;
    }

    try {
      setIsUploading(true);
      const result = await uploadService.uploadMultiAngleRoomPhotos(
        photos.map(({ id, file, label, direction }) => ({
          id,
          file,
          label: label || undefined,
          direction,
        })),
        primaryIndex,
        photos[primaryIndex]?.direction.direction ?? undefined,
        dimensions,
      );
      window.sessionStorage.setItem('latest_room_id', result.room_id);
      window.sessionStorage.setItem('latest_room_image_url', result.image_url);
      if (result.direction) {
        window.sessionStorage.setItem('latest_room_direction', result.direction);
      } else {
        window.sessionStorage.removeItem('latest_room_direction');
      }
      window.sessionStorage.setItem('latest_room_photos', JSON.stringify(result.photos));
      window.sessionStorage.setItem('latest_generate_additional_angles', String(generateAdditionalAngles));
      if (roomLocation) {
        window.sessionStorage.setItem('latest_room_location', roomLocation);
      } else {
        window.sessionStorage.removeItem('latest_room_location');
      }
      router.push('/generate');
    } catch (uploadError) {
      console.error('Room photo upload failed:', uploadError);
      setError("We couldn't upload your room photos. Please try again.");
    } finally {
      setIsUploading(false);
    }
  };

  const movePhoto = (photoId: string, offset: -1 | 1) => {
    const index = photos.findIndex(({ id }) => id === photoId);
    const targetIndex = index + offset;
    if (index < 0 || targetIndex < 0 || targetIndex >= photos.length) return;
    const reordered = [...photos];
    [reordered[index], reordered[targetIndex]] = [reordered[targetIndex], reordered[index]];
    setPhotos(reordered);
  };

  const setManualPhotoDirection = (photoId: string, direction: VastuDirection | '') => {
    setPhotos((current) => current.map((photo) => photo.id === photoId
      ? {
          ...photo,
          direction: {
            ...photo.direction,
            heading_degrees: null,
            direction: direction || null,
            direction_source: direction ? 'manual' : 'unavailable',
            heading_reference: 'unknown',
            accuracy_degrees: null,
            is_reliable: Boolean(direction),
          },
        }
      : photo));
  };

  const directionDescription = (metadata: PhotoDirectionMetadata) => {
    if (!metadata.direction) return 'Direction unavailable';
    const direction = metadata.direction.charAt(0).toUpperCase() + metadata.direction.slice(1);
    if (metadata.direction_source === 'automatic_compass' && metadata.heading_degrees !== null) {
      const reference = metadata.heading_reference === 'true_north' ? 'true north' : 'magnetic north';
      return `Automatic compass · ${direction}, ${Math.round(metadata.heading_degrees)}° (${reference})`;
    }
    if (metadata.direction_source === 'image_metadata' && metadata.heading_degrees !== null) {
      return `Photo metadata · ${direction}, ${Math.round(metadata.heading_degrees)}°`;
    }
    return `Manual · ${direction}`;
  };

  return (
    <div className="min-h-screen bg-[#F4EFE6]">
      <nav className="fixed left-0 right-0 top-0 z-50 border-b border-[#C6A75E]/20 bg-white/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/dashboard" className="flex items-center space-x-2">
            <CompassIcon className="h-8 w-8 text-[#C6A75E]" />
            <span className="text-xl font-bold text-[#1F1F1F]">AntarAalay.ai</span>
          </Link>
          <Link href="/dashboard" className="flex items-center text-gray-600 transition-colors hover:text-[#1F1F1F]">
            <ArrowLeftIcon className="mr-2 h-5 w-5" />
            Back to Dashboard
          </Link>
        </div>
      </nav>

      <main className="px-4 pb-12 pt-24 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-4xl">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="mb-8">
            <h1 className="mb-2 text-3xl font-bold text-[#1F1F1F]">Start with your room photos</h1>
            <p className="text-gray-600">
              Add one to four views of the same room. Choose a primary image; the other views are optional spatial context.
            </p>
          </motion.div>

          <section className="mb-6 rounded-2xl border border-gray-100 bg-white p-6 shadow-lg">
            <h2 className="mb-4 text-lg font-semibold text-[#1F1F1F]">1. Choose how to add room photos</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => { setPhotoSource('upload'); setCameraStream(null); }}
                className={`flex items-center gap-3 rounded-xl border-2 p-4 text-left ${photoSource === 'upload' ? 'border-[#C6A75E] bg-[#C6A75E]/5' : 'border-gray-200'}`}
              >
                <ImageIcon className="h-6 w-6 text-[#C6A75E]" />
                <span><strong className="block">Upload photos</strong><small className="text-gray-500">Choose up to four room views</small></span>
              </button>
              <button
                type="button"
                onClick={() => { setPhotoSource('camera'); setCameraStream(null); }}
                className={`flex items-center gap-3 rounded-xl border-2 p-4 text-left ${photoSource === 'camera' ? 'border-[#C6A75E] bg-[#C6A75E]/5' : 'border-gray-200'}`}
              >
                <CameraIcon className="h-6 w-6 text-[#C6A75E]" />
                <span><strong className="block">Use the camera</strong><small className="text-gray-500">Capture multiple room views</small></span>
              </button>
            </div>
          </section>

          <section className="mb-6 rounded-2xl border border-gray-100 bg-white p-6 shadow-lg">
            <h2 className="mb-2 text-lg font-semibold text-[#1F1F1F]">2. Camera direction is saved per photo</h2>
            <p className="text-sm text-gray-600">
              When you capture a photo, the app requests motion access and records a stable rear-camera heading if your device provides one.
              Gallery photos use their own EXIF direction only when it is available; otherwise direction remains unavailable until you optionally set it on that photo.
            </p>
            {cameraStream && (
              <p className="mt-3 text-sm font-medium text-[#8A6D2F]" role="status">
                Compass status: {cameraCompassStatus.replace('_', ' ')}
                {cameraHeading
                  ? ` · ${cameraHeading.direction}, ${Math.round(cameraHeading.headingDegrees)}°`
                  : cameraCompassStatus === 'calibrating'
                    ? ' · move the phone slowly and wait for a stable reading'
                    : ''}
              </p>
            )}
          </section>

          <section className="mb-6 rounded-2xl border border-gray-100 bg-white p-6 shadow-lg">
            <label htmlFor="room-location" className="mb-2 block text-lg font-semibold text-[#1F1F1F]">
              3. Optional: where is this room located in your home?
            </label>
            <p className="mb-3 text-sm text-gray-600">
              This is the room&apos;s home zone, not the camera-facing direction. It is optional and used only for extra Vastu context.
            </p>
            <select
              id="room-location"
              value={roomLocation}
              onChange={(event) => setRoomLocation(event.target.value as VastuDirection | '')}
              className="w-full max-w-sm rounded-lg border border-gray-300 bg-white px-3 py-2"
            >
              <option value="">Skip home-zone context</option>
              {directions.map((direction) => (
                <option key={direction} value={direction}>
                  {direction.charAt(0).toUpperCase() + direction.slice(1)}
                </option>
              ))}
            </select>
          </section>

          <section className="mb-6 rounded-2xl border border-gray-100 bg-white p-6 shadow-lg">
            <h2 className="mb-2 text-lg font-semibold text-[#1F1F1F]">4. Add 1–4 photos of the same room</h2>
            <p className="mb-4 text-sm text-gray-600">
              One primary photo is required. Other angles provide spatial context and can optionally receive a redesigned image after the primary results are ready.
            </p>
            {photoSource === 'upload' ? (
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-300 px-6 py-10 text-center hover:border-[#C6A75E]/70">
                <UploadIcon className="mb-3 h-8 w-8 text-[#C6A75E]" />
                <span className="font-medium text-gray-700">Choose up to four room photos</span>
                <span className="mt-1 text-sm text-gray-500">JPEG, PNG, or WebP, up to 10 MB each</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="sr-only"
                  onChange={(event) => {
                    void addPhotos(Array.from(event.target.files ?? []));
                    event.currentTarget.value = '';
                  }}
                />
              </label>
            ) : (
              <div className="space-y-4">
                {cameraStream ? (
                  <div className="relative overflow-hidden rounded-xl bg-black">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="max-h-[480px] w-full object-contain"
                    />
                    <div className="absolute left-3 top-3 rounded-lg bg-black/70 px-3 py-2 text-sm text-white">
                      {cameraHeading
                        ? `${cameraHeading.direction} · ${Math.round(cameraHeading.headingDegrees)}°`
                        : cameraCompassStatus === 'permission_denied'
                          ? 'Compass access unavailable'
                          : cameraCompassStatus === 'unavailable'
                            ? 'Compass access unavailable'
                            : 'Finding direction...'}
                    </div>
                  </div>
                ) : (
                  <div className="flex min-h-48 flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-300 text-center">
                    <CameraIcon className="mb-3 h-8 w-8 text-[#C6A75E]" />
                    <p className="text-sm text-gray-600">Camera preview will appear here.</p>
                  </div>
                )}
                {cameraStream ? (
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => void capturePhoto()}
                      disabled={photos.length >= 4}
                      className="rounded-lg bg-[#C6A75E] px-5 py-3 font-medium text-white"
                    >
                      <CameraIcon className="mr-2 inline h-5 w-5" />
                      Capture {photos.length === 0 ? 'primary photo' : 'another view'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCameraStream(null);
                        setCameraHeading(null);
                        setCameraCompassStatus('idle');
                        cameraPermissionRef.current = 'idle';
                      }}
                      className="rounded-lg border px-5 py-3"
                    >
                      Close camera
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    disabled={isStartingCamera || photos.length >= 4}
                    className="rounded-lg bg-[#C6A75E] px-5 py-3 font-medium text-white disabled:opacity-50"
                  >
                    <CameraIcon className="mr-2 inline h-5 w-5" />
                    {isStartingCamera ? 'Opening camera...' : photos.length >= 4 ? 'Four photos added' : 'Open camera'}
                  </button>
                )}
              </div>
            )}
            {photos.length > 0 && (
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                {photos.map((photoItem, index) => (
                  <article key={photoItem.id} className="overflow-hidden rounded-xl border border-gray-200">
                    {previewUrls[index] && (
                      <img
                        src={previewUrls[index]}
                        alt={`Room view ${index + 1}`}
                        className="h-52 w-full bg-[#F4EFE6] object-contain"
                      />
                    )}
                    <div className="space-y-3 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                          <input
                            type="radio"
                            name="primary-room-photo"
                            checked={primaryPhotoId === photoItem.id}
                            onChange={() => setPrimaryPhotoId(photoItem.id)}
                            className="accent-[#C6A75E]"
                          />
                          {primaryPhotoId === photoItem.id ? 'Primary photo' : 'Use as primary'}
                        </label>
                        <div className="flex items-center gap-2">
                          <button type="button" disabled={index === 0} onClick={() => movePhoto(photoItem.id, -1)} className="text-sm text-gray-600 disabled:opacity-40">Move up</button>
                          <button type="button" disabled={index === photos.length - 1} onClick={() => movePhoto(photoItem.id, 1)} className="text-sm text-gray-600 disabled:opacity-40">Move down</button>
                          <button
                            type="button"
                            onClick={() => removePhoto(photoItem.id)}
                            aria-label={`Remove room view ${index + 1}`}
                            className="text-sm text-red-600"
                          >
                            <XIcon className="mr-1 inline h-4 w-4" />Remove
                          </button>
                        </div>
                      </div>
                      <p className="text-xs text-[#8A6D2F]">{directionDescription(photoItem.direction)}</p>
                      {photoItem.direction.accuracy_degrees !== null && (
                        <p className="text-xs text-gray-500">Reported accuracy ±{Math.round(photoItem.direction.accuracy_degrees)}°</p>
                      )}
                      {cameraCompassStatus === 'unavailable' && photoItem.direction.direction_source === 'unavailable' && photoSource === 'camera' && (
                        <p className="text-xs text-amber-700">If the compass is unreliable, move away from magnetic interference and slowly rotate the phone to calibrate.</p>
                      )}
                      <label className="block text-sm text-gray-600">
                        Optional manual direction or correction
                        <select
                          value={photoItem.direction.direction ?? ''}
                          onChange={(event) => setManualPhotoDirection(photoItem.id, event.target.value as VastuDirection | '')}
                          className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2"
                        >
                          <option value="">Direction unavailable</option>
                          {directions.map((direction) => (
                            <option key={direction} value={direction}>{direction.charAt(0).toUpperCase() + direction.slice(1)}</option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-sm text-gray-600">
                        Optional view label
                        <select
                          value={photoItem.label}
                          onChange={(event) => {
                            const label = event.target.value as PhotoViewLabel;
                            setPhotos((current) => current.map((item, photoIndex) => (
                              photoIndex === index ? { ...item, label } : item
                            )));
                          }}
                          className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2"
                        >
                          {viewLabels.map((option) => (
                            <option key={option.value || 'none'} value={option.value}>{option.label}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </article>
                ))}
              </div>
            )}
            <p className="mt-3 text-xs text-gray-500">{photos.length} of 4 photos selected. Choose the primary image above.</p>
            {photos.length > 1 && (
              <label className="mt-4 flex items-start gap-3 rounded-lg border border-[#C6A75E]/30 bg-[#C6A75E]/5 p-4 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={generateAdditionalAngles}
                  onChange={(event) => setGenerateAdditionalAngles(event.target.checked)}
                  className="mt-0.5 accent-[#C6A75E]"
                />
                <span>
                  <strong className="block">Generate redesigned images for all uploaded angles</strong>
                  The other {photos.length - 1} view{photos.length === 2 ? '' : 's'} will generate after the three primary designs are ready and may use additional Stability credits.
                </span>
              </label>
            )}
            <div className="mt-6 border-t border-gray-100 pt-5">
              <h3 className="mb-1 font-medium text-gray-800">Optional: actual room dimensions</h3>
              <p className="mb-3 text-sm text-gray-500">Enter all three measurements in metres; these override AI estimates in the 3D scene.</p>
              <div className="grid gap-3 sm:grid-cols-3">
                {(['width', 'length', 'height'] as const).map((dimension) => (
                  <label key={dimension} className="text-sm capitalize text-gray-600">
                    {dimension} (m)
                    <input
                      type="number"
                      min={dimension === 'height' ? 2.2 : 2.4}
                      max={dimension === 'height' ? 4.5 : 10}
                      step="0.1"
                      value={roomDimensions[dimension]}
                      onChange={(event) => setRoomDimensions((current) => ({ ...current, [dimension]: event.target.value }))}
                      className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
                    />
                  </label>
                ))}
              </div>
            </div>
          </section>

          {error && (
            <div role="alert" className="mb-6 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {error}
            </div>
          )}

          <div className="text-center">
            <button
              type="button"
              onClick={() => void handleUpload()}
              disabled={isUploading || photos.length === 0 || primaryIndex < 0}
              className="rounded-xl bg-[#C6A75E] px-8 py-4 font-semibold text-white shadow-lg transition-all hover:bg-[#B89A4F] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isUploading ? 'Uploading room photos...' : 'Continue to room and style'}
            </button>
            {isUploading && <RefreshCwIcon className="ml-3 inline h-5 w-5 animate-spin text-[#C6A75E]" />}
            {photos.length > 0 && !isUploading && (
              <p className="mt-3 text-sm text-green-700">
                <CheckIcon className="mr-1 inline h-4 w-4" />
                Ready · {photos.length} photo{photos.length === 1 ? '' : 's'} · primary camera direction {photos[primaryIndex]?.direction.direction ?? 'unavailable'}
                {roomLocation ? ` · home zone ${roomLocation}` : ''}
              </p>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
