'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import dynamic from 'next/dynamic';
import { 
  CompassIcon, 
  ArrowLeftIcon,
  SparklesIcon,
  HomeIcon,
  PaletteIcon,
  Wand2Icon,
  CheckIcon
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  designService,
  uploadService,
  type Design,
  type DesignPerspectiveImage,
} from '../../services/apiService';
import { useAuthStore } from '../../store/authStore';
import type { VastuDirection } from '../../features/vastuCompass/compassUtils';
import { ImageVastuAssessment } from '../../features/vastu/ImageVastuAssessment';
import { ErrorBoundary } from '../../components/ErrorBoundary';

const RoomPlanner3D = dynamic(
  () => import('../../features/roomPlanner/RoomPlanner3D'),
  {
    ssr: false,
    loading: () => (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#1F1F1F]/55">
        <div className="rounded-2xl bg-white px-8 py-6 text-sm font-semibold text-[#1F1F1F] shadow-xl">
          Loading interactive 3D room planner...
        </div>
      </div>
    ),
  }
);

export default function GeneratePage() {
  const [selectedStyle, setSelectedStyle] = useState<string>('modern');
  const [selectedRoom, setSelectedRoom] = useState<string>('');
  const [roomLocation, setRoomLocation] = useState<VastuDirection | ''>('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationComplete, setGenerationComplete] = useState(false);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [roomDirection, setRoomDirection] = useState<VastuDirection | null>(null);
  const [roomImageUrl, setRoomImageUrl] = useState<string | null>(null);
  const [customPrompt, setCustomPrompt] = useState('');
  const [colorScheme, setColorScheme] = useState('');
  const [isLoadingRoom, setIsLoadingRoom] = useState(true);
  const [designId, setDesignId] = useState<string | null>(null);
  const [generatedDesign, setGeneratedDesign] = useState<Design | null>(null);
  const [isDemoDesign, setIsDemoDesign] = useState(false);
  const [roomPhotoCount, setRoomPhotoCount] = useState(1);
  const [generateAdditionalAngles, setGenerateAdditionalAngles] = useState(true);
  const [additionalPerspectives, setAdditionalPerspectives] = useState<DesignPerspectiveImage[]>([]);
  const [perspectivesLoaded, setPerspectivesLoaded] = useState(false);
  const [perspectiveError, setPerspectiveError] = useState<string | null>(null);
  const [retryingPerspectiveIds, setRetryingPerspectiveIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [roomImageError, setRoomImageError] = useState<string | null>(null);
  const [plannerSelection, setPlannerSelection] = useState<{
    imageUrl: string;
    label: string;
    imageIndex: number;
    designId: string;
  } | null>(null);
  const router = useRouter();
  const { isAuthenticated, initializeAuth } = useAuthStore();

  useEffect(() => {
    void initializeAuth();
  }, [initializeAuth]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const rid = window.sessionStorage.getItem('latest_room_id');
      setRoomId(rid);
      setGenerateAdditionalAngles(
        window.sessionStorage.getItem('latest_generate_additional_angles') !== 'false'
      );
      const savedRoomLocation = window.sessionStorage.getItem('latest_room_location');
      if (
        savedRoomLocation &&
        ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'].includes(savedRoomLocation)
      ) {
        setRoomLocation(savedRoomLocation as VastuDirection);
      }
      if (!rid) {
        setIsLoadingRoom(false);
        return;
      }

      let cancelled = false;
      void uploadService.getRoom(rid).then((room) => {
        if (cancelled) return;
        const storedDirection = room.direction;
        setRoomPhotoCount(Math.max(1, room.photos?.length ?? 1));
        setRoomImageUrl(
          room.image_url ??
          Object.values(room.images).find((imageUrl): imageUrl is string => Boolean(imageUrl)) ??
          window.sessionStorage.getItem('latest_room_image_url')
        );
        if (
          storedDirection &&
          ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'].includes(storedDirection)
        ) {
          setRoomDirection(storedDirection as VastuDirection);
        }
        setIsLoadingRoom(false);
      }).catch((loadError: unknown) => {
        if (cancelled) return;
        console.error('Unable to load the saved room photo:', loadError);
        const message = 'We could not load your room photo. Please try uploading it again.';
        setError(message);
        setRoomImageError(message);
        setIsLoadingRoom(false);
      });

      return () => {
        cancelled = true;
      };
    }
  }, []);

  useEffect(() => {
    if (!generationComplete || !designId || roomPhotoCount < 2) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const refresh = async () => {
      try {
        const perspectives = await designService.getAdditionalPerspectives(designId);
        if (!active) return;
        setAdditionalPerspectives(perspectives);
        setPerspectivesLoaded(true);
        setPerspectiveError(null);
      } catch (loadError) {
        if (!active) return;
        console.error('Unable to load additional room views:', loadError);
        setPerspectivesLoaded(true);
        setPerspectiveError('Additional views are temporarily unavailable. Please try again.');
      }
    };

    if (!perspectivesLoaded) {
      void refresh();
    } else if (additionalPerspectives.some(({ status }) => status === 'queued' || status === 'running')) {
      timer = setTimeout(() => void refresh(), 2500);
    }

    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [
    additionalPerspectives,
    designId,
    generationComplete,
    perspectivesLoaded,
    roomPhotoCount,
  ]);

  useEffect(() => {
    if (isAuthenticated === false) {
      router.push('/login');
    }
  }, [isAuthenticated, router]);

  const roomTypes = [
    { id: 'living', label: 'Living Room', icon: HomeIcon },
    { id: 'bedroom', label: 'Bedroom', icon: HomeIcon },
    { id: 'kitchen', label: 'Kitchen', icon: HomeIcon },
    { id: 'office', label: 'Home Office', icon: HomeIcon },
    { id: 'dining', label: 'Dining Room', icon: HomeIcon },
    { id: 'bathroom', label: 'Bathroom', icon: HomeIcon },
  ];

  const designStyles = [
    { id: 'modern', label: 'Modern Minimalist', color: '#1F1F1F' },
    { id: 'traditional_indian', label: 'Traditional Indian', color: '#C6A75E' },
    { id: 'scandinavian', label: 'Scandinavian', color: '#3B82F6' },
    { id: 'bohemian', label: 'Bohemian', color: '#F59E0B' },
    { id: 'industrial', label: 'Industrial', color: '#6B7280' },
    { id: 'coastal', label: 'Coastal', color: '#10B981' },
  ];

  const colorSchemes = [
    'Warm neutrals: ivory, sand, and walnut',
    'Earthy: terracotta, sage green, and cream',
    'Indian festive: saffron, indigo, and warm white',
    'Calm: sage green, ivory, and natural oak',
    'Elegant: navy, brass, and soft beige',
    'Soft: blush pink, cream, and muted rose',
    'Monochrome: charcoal, white, and gray',
  ];
  const displayedStyle = selectedStyle;

  const handleGenerate = async () => {
    setError(null);
    if (!roomId) {
      setError('No uploaded room found. Please upload a room photo first.');
      router.push('/upload');
      return;
    }
    if (!selectedRoom || !selectedStyle) return;
    try {
      setIsGenerating(true);

      const genResp = await designService.generateDesign({
        room_id: roomId,
        style: selectedStyle,
        room_type: selectedRoom,
        room_location: roomLocation || undefined,
        wall_color: 'white',
        flooring_material: 'hardwood',
        color_scheme: colorScheme.trim() || undefined,
        custom_prompt: customPrompt.trim() || undefined,
        generate_additional_angles: generateAdditionalAngles && roomPhotoCount > 1,
      });

      setDesignId(genResp.design_id);
      setIsDemoDesign(/demo|sample|temporarily unavailable/i.test(genResp.message));
      const design = await designService.getDesignById(genResp.design_id);
      setGeneratedDesign(design);
      setGenerationComplete(true);
    } catch (e) {
      console.error('Interior design generation failed:', e);
      setError('Unable to generate your design. Please try again.');
    } finally {
      setIsGenerating(false);
    }
  };

  const getImageAssessment = (imageIndex: number) =>
    generatedDesign?.image_vastu_analyses?.find((analysis) => analysis.image_index === imageIndex);
  const generatedAlternatives = [
    { imageUrl: generatedDesign?.image_2_url, imageIndex: 2 },
    { imageUrl: generatedDesign?.image_3_url, imageIndex: 3 },
  ].filter((image): image is { imageUrl: string; imageIndex: number } => Boolean(image.imageUrl));

  const retryAdditionalPerspective = async (roomPhotoId: string) => {
    if (!designId || retryingPerspectiveIds.includes(roomPhotoId)) return;
    setRetryingPerspectiveIds((ids) => [...ids, roomPhotoId]);
    setPerspectiveError(null);
    try {
      const perspective = await designService.retryAdditionalPerspective(designId, roomPhotoId);
      setAdditionalPerspectives((current) => current.map((item) =>
        item.room_photo_id === roomPhotoId ? perspective : item
      ));
    } catch (retryError) {
      console.error('Unable to retry the additional room view:', retryError);
      setPerspectiveError('We could not generate this additional view. Please try again.');
    } finally {
      setRetryingPerspectiveIds((ids) => ids.filter((id) => id !== roomPhotoId));
    }
  };

  return (
    <div className="min-h-screen bg-[#F4EFE6]">
      {/* Header */}
      <nav className="fixed top-0 left-0 right-0 z-50 bg-white/80 backdrop-blur-md border-b border-[#C6A75E]/20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <Link href="/dashboard" className="flex items-center space-x-2">
              <CompassIcon className="w-8 h-8 text-[#C6A75E]" />
              <span className="text-xl font-bold text-[#1F1F1F]">AntarAalay.ai</span>
            </Link>
            <Link href="/dashboard" className="flex items-center text-gray-600 hover:text-[#1F1F1F] transition-colors">
              <ArrowLeftIcon className="w-5 h-5 mr-2" />
              Back to Dashboard
            </Link>
          </div>
        </div>
      </nav>

      {/* Main Content */}
      <main className="pt-24 pb-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-4xl mx-auto">
          {!generationComplete ? (
            <>
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="mb-8"
              >
                <h1 className="text-3xl font-bold text-[#1F1F1F] mb-2">Generate Vastu Design</h1>
                <p className="text-gray-600">Choose your room type and design style for AI-powered Vastu-optimized designs</p>
                {roomDirection && (
                  <p className="mt-2 text-sm font-medium text-[#8A6D2F]">
                    Camera direction saved from upload: {roomDirection.charAt(0).toUpperCase() + roomDirection.slice(1)}
                  </p>
                )}
                {roomLocation && (
                  <p className="mt-1 text-sm text-gray-600">
                    Optional home zone from upload: {roomLocation.charAt(0).toUpperCase() + roomLocation.slice(1)}
                  </p>
                )}
                {!isLoadingRoom && !roomDirection && (
                  <p className="mt-2 text-sm text-amber-800">
                    No reliable camera heading was saved. Design generation can continue; any Vastu limits are reported separately.
                  </p>
                )}
                {roomImageUrl && (
                  <div className="mt-5 inline-flex flex-col items-start rounded-xl bg-white p-3 shadow-sm">
                    <span className="mb-2 text-sm font-medium text-gray-700">
                      Your photo · {roomDirection ?? 'direction not set'}
                    </span>
                    <img
                      src={roomImageUrl}
                      alt="Your original room"
                      className="max-h-56 max-w-full rounded-lg object-contain"
                    />
                  </div>
                )}
              </motion.div>

              {error && (
                <div className="mb-6 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
                  {error}
                </div>
              )}

              {/* Room Type Selection */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 }}
                className="mb-8"
              >
                <h3 className="text-lg font-semibold text-[#1F1F1F] mb-4">Select Room Type</h3>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  {roomTypes.map((room) => (
                    <button
                      key={room.id}
                      onClick={() => setSelectedRoom(room.id)}
                      className={`p-4 rounded-xl border-2 transition-all text-left ${
                        selectedRoom === room.id
                          ? 'border-[#C6A75E] bg-[#C6A75E]/5'
                          : 'border-gray-200 hover:border-[#C6A75E]/50'
                      }`}
                    >
                      <room.icon className={`w-6 h-6 mb-2 ${selectedRoom === room.id ? 'text-[#C6A75E]' : 'text-gray-400'}`} />
                      <span className={`font-medium ${selectedRoom === room.id ? 'text-[#C6A75E]' : 'text-[#1F1F1F]'}`}>
                        {room.label}
                      </span>
                    </button>
                  ))}
                </div>
              </motion.div>

              <div className="mb-8">
                <label htmlFor="custom-prompt" className="mb-2 block text-lg font-semibold text-[#1F1F1F]">
                  Optional: describe the complete interior you want
                </label>
                <p className="mb-3 text-sm text-gray-600">
                  Include finishes, wall treatment, curtains, rugs, lighting, decor, and furniture. Your choices below and your instructions guide the redesign.
                </p>
                <textarea
                  id="custom-prompt"
                  value={customPrompt}
                  onChange={(event) => setCustomPrompt(event.target.value.slice(0, 350))}
                  maxLength={350}
                  rows={4}
                  placeholder="For example: Create a complete warm Indian-style interior with terracotta walls, carved wooden details, brass lamps, patterned curtains, a rug, wall art, and a three-seat sofa."
                  className="w-full rounded-xl border border-gray-200 bg-white p-4 text-gray-800 shadow-sm focus:border-[#C6A75E] focus:outline-none focus:ring-2 focus:ring-[#C6A75E]/20"
                />
                <p className="mt-2 text-right text-xs text-gray-500">{customPrompt.length}/350</p>
              </div>

              {/* Design Style Selection */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
                className="mb-8"
              >
                <h3 className="text-lg font-semibold text-[#1F1F1F] mb-4">Select Design Style</h3>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  {designStyles.map((style) => (
                    <button
                      key={style.id}
                      onClick={() => setSelectedStyle(style.id)}
                      className={`p-4 rounded-xl border-2 transition-all text-left ${
                        selectedStyle === style.id
                          ? 'border-[#C6A75E] bg-[#C6A75E]/5'
                          : 'border-gray-200 hover:border-[#C6A75E]/50'
                      }`}
                    >
                      <PaletteIcon className={`w-6 h-6 mb-2 ${selectedStyle === style.id ? 'text-[#C6A75E]' : 'text-gray-400'}`} />
                      <span className={`font-medium ${selectedStyle === style.id ? 'text-[#C6A75E]' : 'text-[#1F1F1F]'}`}>
                        {style.label}
                      </span>
                    </button>
                  ))}
                </div>
              </motion.div>

              <div className="mb-8">
                <label htmlFor="color-scheme" className="mb-2 block text-lg font-semibold text-[#1F1F1F]">
                  Optional: choose or enter a color scheme
                </label>
                <p className="mb-3 text-sm text-gray-600">
                  Pick a palette or type your own. The selected palette will guide the room&apos;s finishes, textiles, and decor.
                </p>
                <input
                  id="color-scheme"
                  list="color-scheme-options"
                  value={colorScheme}
                  onChange={(event) => setColorScheme(event.target.value.slice(0, 120))}
                  maxLength={120}
                  placeholder="e.g. olive green, cream, and antique brass"
                  className="w-full rounded-xl border border-gray-200 bg-white p-4 text-gray-800 shadow-sm focus:border-[#C6A75E] focus:outline-none focus:ring-2 focus:ring-[#C6A75E]/20"
                />
                <datalist id="color-scheme-options">
                  {colorSchemes.map((scheme) => <option key={scheme} value={scheme} />)}
                </datalist>
              </div>

              {/* Generate Button */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3 }}
                className="text-center"
              >
                <button
                  onClick={handleGenerate}
                  disabled={!selectedRoom || !selectedStyle || isLoadingRoom || isGenerating}
                  className="px-8 py-4 bg-[#C6A75E] text-white rounded-xl font-semibold hover:bg-[#B89A4F] transition-all shadow-lg hover:shadow-xl disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center mx-auto"
                >
                  {isLoadingRoom ? (
                    <>                    Preparing your room...</>
                  ) : isGenerating ? (
                    <>
                      <motion.div
                        animate={{ rotate: 360 }}
                        transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
                        className="w-5 h-5 border-2 border-white border-t-transparent rounded-full mr-3"
                      />
                      Creating your personalized interior...
                    </>
                  ) : (
                    <>
                      <Wand2Icon className="w-5 h-5 mr-2" />
                      Generate Interior Design
                    </>
                  )}
                </button>
              </motion.div>
            </>
          ) : (
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              className="text-center py-16"
            >
              <div className="w-24 h-24 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-8">
                <CheckIcon className="w-12 h-12 text-green-600" />
              </div>
              <h2 className="text-3xl font-bold text-[#1F1F1F] mb-4">
                Design Generated!
              </h2>
              <p className="text-xl text-gray-600 mb-8 max-w-lg mx-auto">
                Your design is ready. The AI Vastu assessment below shows whether each variation could be assessed from visible evidence.
              </p>
              
              {/* Result Summary */}
              <div className="bg-white rounded-2xl shadow-lg p-8 mb-8 max-w-2xl mx-auto">
                {roomImageUrl && generatedDesign?.image_1_url ? (
                  <div className="mb-6 grid grid-cols-1 gap-4 text-left sm:grid-cols-2">
                    <figure>
                      <figcaption className="mb-2 font-semibold text-[#1F1F1F]">Before</figcaption>
                      <img
                        src={roomImageUrl}
                        alt="Original room before redesign"
                        className="w-full rounded-xl bg-[#F4EFE6] object-contain"
                      />
                    </figure>
                    <figure>
                      <figcaption className="mb-2 font-semibold text-[#1F1F1F]">After</figcaption>
                      {generatedDesign?.image_1_url ? (
                        <>
                          <img
                            src={generatedDesign.image_1_url}
                            alt={`${displayedStyle} ${selectedRoom} redesign`}
                            className="w-full rounded-xl bg-[#F4EFE6] object-contain"
                          />
                          <button
                            type="button"
                            onClick={() => setPlannerSelection({
                              imageUrl: generatedDesign.image_1_url!,
                              label: `Primary · ${displayedStyle} ${selectedRoom}`,
                              imageIndex: 1,
                              designId: generatedDesign.id,
                            })}
                            className="mt-3 w-full rounded-xl border-2 border-[#C6A75E] px-4 py-3 text-sm font-semibold text-[#8A6D2F] transition hover:bg-[#C6A75E] hover:text-white"
                          >
                            Explore in 3D
                          </button>
                          <ImageVastuAssessment analysis={getImageAssessment(1)} />
                        </>
                      ) : (
                        <div className="flex min-h-56 items-center justify-center rounded-xl bg-[#F4EFE6] p-5 text-sm text-gray-600">
                          No redesigned image was saved for this result.
                        </div>
                      )}
                    </figure>
                  </div>
                ) : generatedDesign?.image_1_url ? (
                  <figure className="mb-6 text-left">
                    <figcaption className="mb-2 font-semibold text-[#1F1F1F]">After · AI redesign</figcaption>
                    <img
                      src={generatedDesign.image_1_url}
                      alt={`${displayedStyle} ${selectedRoom} redesign`}
                      className="max-h-[520px] w-full rounded-xl bg-[#F4EFE6] object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => setPlannerSelection({
                        imageUrl: generatedDesign.image_1_url!,
                        label: `Primary · ${displayedStyle} ${selectedRoom}`,
                        imageIndex: 1,
                        designId: generatedDesign.id,
                      })}
                      className="mt-3 w-full rounded-xl border-2 border-[#C6A75E] px-4 py-3 text-sm font-semibold text-[#8A6D2F] transition hover:bg-[#C6A75E] hover:text-white"
                    >
                      Explore in 3D
                    </button>
                    <ImageVastuAssessment analysis={getImageAssessment(1)} />
                    <p className="mt-2 text-sm text-gray-600">
                      Original photo unavailable{roomImageError ? `: ${roomImageError}` : '.'}
                    </p>
                  </figure>
                ) : (
                  <div className="aspect-video bg-gradient-to-br from-[#C6A75E]/20 to-[#F4EFE6] rounded-xl flex flex-col items-center justify-center mb-4 text-center p-6">
                    <SparklesIcon className="w-16 h-16 text-[#C6A75E] mb-3" />
                    <p className="text-sm text-gray-600">
                      No redesigned image was saved for this result.
                    </p>
                  </div>
                )}
                {generatedAlternatives.length > 0 && (
                  <div className="mb-6 grid grid-cols-1 gap-4 text-left sm:grid-cols-2">
                    {generatedAlternatives.map(({ imageUrl, imageIndex }) => (
                        <figure key={`${designId}-alternative-${imageIndex}`}>
                          <figcaption className="mb-2 font-semibold text-[#1F1F1F]">Alternative {imageIndex - 1}</figcaption>
                          <img
                            src={imageUrl}
                            alt={`${displayedStyle} ${selectedRoom} alternative ${imageIndex - 1}`}
                            className="w-full rounded-xl bg-[#F4EFE6] object-contain"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (!generatedDesign) return;
                              setPlannerSelection({
                                imageUrl,
                                label: `Alternative ${imageIndex - 1} · ${displayedStyle} ${selectedRoom}`,
                                imageIndex,
                                designId: generatedDesign.id,
                              });
                            }}
                            className="mt-3 w-full rounded-xl border-2 border-[#C6A75E] px-4 py-3 text-sm font-semibold text-[#8A6D2F] transition hover:bg-[#C6A75E] hover:text-white"
                          >
                            Explore in 3D
                          </button>
                          <ImageVastuAssessment analysis={getImageAssessment(imageIndex)} />
                        </figure>
                    ))}
                  </div>
                )}
                {roomPhotoCount > 1 && (
                  <section className="mb-8 rounded-xl border border-[#C6A75E]/25 bg-[#FBF9F5] p-5 text-left">
                    <h3 className="text-lg font-bold text-[#1F1F1F]">Explore other angles</h3>
                    <p className="mt-1 text-sm text-gray-600">
                      Each extra view is redesigned independently to match the primary design style. These images do not affect your three primary results.
                    </p>
                    {!generateAdditionalAngles && (
                      <p className="mt-3 text-sm text-gray-600">
                        Additional perspectives are turned off to save time.
                      </p>
                    )}
                    {perspectiveError && (
                      <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                        {perspectiveError}
                        {perspectivesLoaded && additionalPerspectives.length === 0 && (
                          <button
                            type="button"
                            onClick={() => setPerspectivesLoaded(false)}
                            className="ml-2 font-semibold underline"
                          >
                            Retry loading
                          </button>
                        )}
                      </div>
                    )}
                    {!perspectivesLoaded && generateAdditionalAngles && (
                      <p className="mt-3 text-sm text-gray-600" role="status">Preparing additional perspectives…</p>
                    )}
                    {perspectivesLoaded && additionalPerspectives.length === 0 && generateAdditionalAngles && !perspectiveError && (
                      <p className="mt-3 text-sm text-gray-600">No additional views are available.</p>
                    )}
                    <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                      {additionalPerspectives.map((perspective) => (
                        <article key={perspective.id} className="rounded-lg border border-gray-200 bg-white p-3">
                          <p className="mb-2 font-semibold text-[#1F1F1F]">
                            {perspective.view_label?.replace(/_/g, ' ') || `Room view ${perspective.sort_order + 1}`}
                          </p>
                          {perspective.image_url ? (
                            <img
                              src={perspective.image_url}
                              alt={`Redesigned ${perspective.view_label?.replace(/_/g, ' ') || 'room angle'}`}
                              className="max-h-80 w-full rounded-lg bg-[#F4EFE6] object-contain"
                            />
                          ) : (
                            <div className="flex min-h-40 items-center justify-center rounded-lg bg-[#F4EFE6] px-4 text-center text-sm text-gray-600">
                              {perspective.status === 'failed'
                                ? 'We could not generate this view. Please try again.'
                                : perspective.status === 'running'
                                  ? 'Generating additional perspectives…'
                                  : 'Preparing this additional view…'}
                            </div>
                          )}
                          <p className="mt-2 text-xs text-gray-500">
                            {perspective.status === 'completed'
                              ? 'Ready'
                              : perspective.status === 'failed'
                                ? 'Unavailable'
                                : 'Generating additional perspectives…'}
                          </p>
                          {perspective.status === 'failed' && (
                            <button
                              type="button"
                              disabled={retryingPerspectiveIds.includes(perspective.room_photo_id)}
                              onClick={() => void retryAdditionalPerspective(perspective.room_photo_id)}
                              className="mt-2 rounded-lg border border-[#C6A75E] px-3 py-2 text-sm font-semibold text-[#8A6D2F] disabled:opacity-50"
                            >
                              {retryingPerspectiveIds.includes(perspective.room_photo_id) ? 'Retrying…' : 'Retry this angle'}
                            </button>
                          )}
                        </article>
                      ))}
                    </div>
                  </section>
                )}
                <div className="text-left">
                  <h3 className="text-xl font-bold text-[#1F1F1F] mb-2">
                    {displayedStyle.charAt(0).toUpperCase() + displayedStyle.slice(1)} {selectedRoom.charAt(0).toUpperCase() + selectedRoom.slice(1)}
                  </h3>
                  {designId && (
                    <p className="text-sm text-gray-500 mb-3">Design ID: {designId}</p>
                  )}
                  <div className="flex items-center space-x-2 mb-4">
                    <span className="px-3 py-1 bg-[#C6A75E]/10 text-[#8A6D2F] rounded-full text-sm font-medium">
                      {isDemoDesign ? 'Sample preview' : 'AI Interior Generation'}
                    </span>
                  </div>
                  {generatedDesign?.vastu_score != null && (
                    <div className="mb-4">
                      <p className="text-sm text-gray-600">
                        Average of assessed variations:{' '}
                        <span className="font-semibold">{Math.round(generatedDesign.vastu_score)}/100</span>
                      </p>
                    </div>
                  )}
                  <div className="space-y-2 text-sm text-gray-600">
                    <p>AI Vastu assessment is shown separately for each variation.</p>
                    <p>A single perspective image cannot verify the full floor-plan Vastu layout.</p>
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-4 justify-center">
                {designId && (
                  <Link
                    href={`/designs/${designId}`}
                    className="px-8 py-4 bg-[#C6A75E] text-white rounded-xl font-semibold hover:bg-[#B89A4F] transition-all shadow-lg hover:shadow-xl text-center"
                  >
                    View Design
                  </Link>
                )}
                <button
                  onClick={() => router.push('/dashboard')}
                  className="px-8 py-4 border-2 border-[#C6A75E] text-[#C6A75E] rounded-xl font-semibold hover:bg-[#C6A75E] hover:text-white transition-all"
                >
                  Go to Dashboard
                </button>
                <button
                  onClick={() => {
                    setGenerationComplete(false);
                    setSelectedRoom('');
                    setSelectedStyle('');
                  }}
                  className="px-8 py-4 border-2 border-gray-300 text-gray-700 rounded-xl font-semibold hover:bg-gray-50 transition-all"
                >
                  Generate Another
                </button>
              </div>
            </motion.div>
          )}
        </div>
      </main>
      {plannerSelection && (
        <ErrorBoundary
          resetKeys={[plannerSelection.imageUrl]}
          fallback={
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#1F1F1F]/55 p-4">
              <div className="max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl">
                <h2 className="text-lg font-bold text-[#1F1F1F]">3D planner unavailable</h2>
                <p className="mt-2 text-sm text-gray-600">This device may not support WebGL, or the 3D view could not start.</p>
                <button
                  type="button"
                  onClick={() => setPlannerSelection(null)}
                  className="mt-4 rounded-xl bg-[#C6A75E] px-5 py-2.5 text-sm font-semibold text-white"
                >
                  Back to results
                </button>
              </div>
            </div>
          }
        >
          <RoomPlanner3D
            key={plannerSelection.imageUrl}
            designImage={plannerSelection.imageUrl}
            designLabel={plannerSelection.label}
            sceneAnalysis={{
              designId: plannerSelection.designId,
              imageIndex: plannerSelection.imageIndex,
            }}
            onClose={() => setPlannerSelection(null)}
          />
        </ErrorBoundary>
      )}
    </div>
  );
}
