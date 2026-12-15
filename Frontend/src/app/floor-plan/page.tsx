'use client';

import { useEffect, useState } from 'react';
import type { ChangeEvent, FormEvent, PointerEvent as ReactPointerEvent } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  AlertCircleIcon,
  ArrowLeftIcon,
  BoxIcon,
  CheckCircle2Icon,
  ClipboardListIcon,
  CompassIcon,
  GitCompareArrowsIcon,
  ImageIcon,
  LightbulbIcon,
  Loader2Icon,
  MapPinIcon,
  MessageCircleIcon,
  Trash2Icon,
  UploadIcon,
} from 'lucide-react';
import {
  vastuService,
  type FloorPlanRedesignResponse,
  type FloorPlanVastuAnalysis,
  type FloorPlanComparison,
  type FloorPlanChatResponse,
  type FloorPlan3DConceptResponse,
  type FloorPlanRoom,
  type FloorPlanRoomConceptResponse,
  type PlanChatMessage,
} from '../../services/apiService';

type PlanType = 'floor_plan' | 'site_plan';

const orientationOptions = [
  { value: '', label: 'Auto-detect a visible North reference' },
  { value: 'top', label: 'North is at the top' },
  { value: 'right', label: 'North is at the right' },
  { value: 'bottom', label: 'North is at the bottom' },
  { value: 'left', label: 'North is at the left' },
] as const;

const statusStyle = {
  aligned: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  concern: 'bg-amber-50 text-amber-700 border-amber-200',
  unknown: 'bg-slate-50 text-slate-600 border-slate-200',
};

export default function FloorPlanPage() {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [northAt, setNorthAt] = useState<'top' | 'right' | 'bottom' | 'left' | ''>('');
  const [planType, setPlanType] = useState<PlanType>('floor_plan');
  const [analysis, setAnalysis] = useState<FloorPlanVastuAnalysis | null>(null);
  const [comparison, setComparison] = useState<FloorPlanComparison | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const selectFile = (nextFile: File | null) => {
    setError(null);
    setAnalysis(null);
    if (!nextFile) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(nextFile.type)) {
      setFile(null);
      setPreviewUrl((current) => {
        if (current) URL.revokeObjectURL(current);
        return null;
      });
      setError('Upload a JPEG, PNG, or WebP floor plan.');
      return;
    }
    if (nextFile.size > 10 * 1024 * 1024) {
      setFile(null);
      setPreviewUrl((current) => {
        if (current) URL.revokeObjectURL(current);
        return null;
      });
      setError('The floor plan must be 10MB or smaller.');
      return;
    }
    setFile(nextFile);
    setPreviewUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return URL.createObjectURL(nextFile);
    });
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    selectFile(event.target.files?.[0] ?? null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!file) {
      setError('Choose a floor-plan image before starting the analysis.');
      return;
    }
    try {
      setError(null);
      setIsAnalyzing(true);
      setComparison(null);
      setAnalysis(await vastuService.analyzeFloorPlan(file, northAt || undefined, planType));
    } catch (cause) {
      console.error('Floor-plan analysis failed:', cause);
      setError('AI analysis is temporarily unavailable. Please try again.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4EFE6]">
      <nav className="sticky top-0 z-30 border-b border-[#C6A75E]/20 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/dashboard" className="flex items-center gap-2 text-[#1F1F1F]">
            <CompassIcon className="h-7 w-7 text-[#C6A75E]" />
            <span className="text-lg font-bold">AntarAalay.ai</span>
          </Link>
          <Link href="/generate" className="text-sm font-semibold text-[#8A6D2F] hover:text-[#6d541f]">
            Interior Design Studio
          </Link>
        </div>
      </nav>

      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:py-14">
        <Link href="/dashboard" className="mb-7 inline-flex items-center gap-2 text-sm font-medium text-gray-600 hover:text-[#8A6D2F]">
          <ArrowLeftIcon className="h-4 w-4" /> Back to dashboard
        </Link>

        <motion.section initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
          <div className="mb-8 max-w-3xl">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-[#C6A75E]/10 px-3 py-1 text-sm font-semibold text-[#8A6D2F]">
              <ClipboardListIcon className="h-4 w-4" /> Floor Plan Studio
            </div>
            <h1 className="text-3xl font-bold text-[#1F1F1F] sm:text-4xl">AI Floor Plan Assessment</h1>
            <p className="mt-3 text-lg leading-relaxed text-gray-600">
              Upload a home floor plan or site plan for intelligent layout analysis, traditional Vastu compatibility insights, and practical recommendations. This is separate from the Interior Design Studio.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
            <section className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-bold text-[#1F1F1F]">1. Add your plan</h2>
              <p className="mt-1 text-sm text-gray-500">Use a clear top-down plan with room names and a north arrow when possible.</p>

              <label className="mt-5 flex min-h-56 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#C6A75E]/40 bg-[#FDFBF7] px-5 text-center transition hover:border-[#C6A75E] hover:bg-[#C6A75E]/5">
                {previewUrl ? (
                  <img src={previewUrl} alt="Selected floor plan" className="max-h-64 max-w-full rounded-lg object-contain" />
                ) : (
                  <>
                    <UploadIcon className="mb-3 h-9 w-9 text-[#C6A75E]" />
                    <span className="font-semibold text-[#1F1F1F]">Choose floor-plan image</span>
                    <span className="mt-1 text-sm text-gray-500">JPEG, PNG, or WebP · up to 10MB</span>
                  </>
                )}
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={handleFileChange} />
              </label>
              {file && <p className="mt-3 flex items-center gap-2 text-sm text-emerald-700"><ImageIcon className="h-4 w-4" /> {file.name}</p>}

              <label className="mt-6 block text-sm font-semibold text-[#1F1F1F]" htmlFor="plan-type">Plan type</label>
              <select id="plan-type" value={planType} onChange={(event) => setPlanType(event.target.value as PlanType)} className="mt-2 w-full rounded-xl border border-gray-200 bg-white px-3 py-3 text-gray-700 outline-none focus:border-[#C6A75E] focus:ring-2 focus:ring-[#C6A75E]/20">
                <option value="floor_plan">Home floor plan</option>
                <option value="site_plan">Plot / site plan</option>
              </select>

              <label className="mt-6 block text-sm font-semibold text-[#1F1F1F]" htmlFor="north-at">Plan orientation</label>
              <select id="north-at" value={northAt} onChange={(event) => setNorthAt(event.target.value as typeof northAt)} className="mt-2 w-full rounded-xl border border-gray-200 bg-white px-3 py-3 text-gray-700 outline-none focus:border-[#C6A75E] focus:ring-2 focus:ring-[#C6A75E]/20">
                {orientationOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
              <p className="mt-2 flex gap-2 text-xs leading-relaxed text-gray-500"><MapPinIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" /> A clearly labelled North arrow can be detected automatically. If no reliable reference is visible, confirm North before direction-dependent scores are shown.</p>

              {error && <p className="mt-5 flex gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700"><AlertCircleIcon className="h-5 w-5 shrink-0" />{error}</p>}
              <button type="submit" disabled={!file || isAnalyzing} className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#C6A75E] px-5 py-3.5 font-semibold text-white shadow-md transition hover:bg-[#B89A4F] disabled:cursor-not-allowed disabled:opacity-60">
                {isAnalyzing ? <><Loader2Icon className="h-5 w-5 animate-spin" /> Analyzing your home layout...</> : <><CompassIcon className="h-5 w-5" /> Analyze layout</>}
              </button>
            </section>

            <section className="rounded-2xl border border-[#C6A75E]/20 bg-[#FFFDF9] p-6">
              <h2 className="text-lg font-bold text-[#1F1F1F]">Intelligent Layout Analysis</h2>
              <ul className="mt-4 space-y-4 text-sm leading-relaxed text-gray-600">
                <li className="flex gap-3"><CheckCircle2Icon className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" /><span>For floor plans: entrance, kitchen, bedrooms, toilets, puja space, stairs, and the centre. For site plans: plot shape, road, slope, open space, water/septic tanks, parking, and gate.</span></li>
                <li className="flex gap-3"><CheckCircle2Icon className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" /><span>Directional findings only when North is clearly visible or you confirm the plan orientation.</span></li>
                <li className="flex gap-3"><LightbulbIcon className="mt-0.5 h-5 w-5 shrink-0 text-[#C6A75E]" /><span>Specific, practical changes based on the areas that are actually visible in the plan.</span></li>
              </ul>
              <p className="mt-6 rounded-xl bg-white p-4 text-xs leading-relaxed text-gray-500">Vastu is presented as traditional architectural guidance, not a scientifically proven prediction of health or prosperity. This assessment uses visible plan details only and cannot verify hidden information, site conditions, or structural feasibility.</p>
            </section>
          </form>
        </motion.section>

        {analysis && <AssessmentResult analysis={analysis} />}
        {analysis && file && planType === 'floor_plan' && (
          <PlanRedesign file={file} analysis={analysis} />
        )}
        {file && planType === 'floor_plan' && <ThreeDConcept file={file} />}
        {file && (
          <details className="mt-8 rounded-2xl border border-[#C6A75E]/25 bg-white p-6 shadow-sm">
            <summary className="cursor-pointer text-lg font-bold text-[#1F1F1F]">
              More floor-plan tools
            </summary>
            {planType === 'floor_plan' && (
              <>
                <RoomWiseConcept file={file} />
                <Exact3DLayoutBuilder file={file} />
              </>
            )}
            <PlanChat
              key={`${file.name}-${file.lastModified}-${northAt}-${planType}`}
              file={file}
              northAt={northAt || undefined}
              planType={planType}
            />
          </details>
        )}
        <PlanComparison northAt={northAt || undefined} planType={planType} comparison={comparison} onComparison={setComparison} />
      </main>
    </div>
  );
}

type TracedRoom = {
  id: number;
  name: string;
  dimension: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

type DraftRoom = { startX: number; startY: number; endX: number; endY: number };

const roomColors = ['#D8B26A', '#B5D3D0', '#D7A28B', '#B9C59B', '#C6B6D9', '#E1C4A5'];

function Exact3DLayoutBuilder({ file }: { file: File }) {
  const [sourceUrl, setSourceUrl] = useState('');
  const [rooms, setRooms] = useState<TracedRoom[]>([]);
  const [draft, setDraft] = useState<DraftRoom | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  useEffect(() => {
    const nextUrl = URL.createObjectURL(file);
    setSourceUrl(nextUrl);
    setRooms([]);
    setDraft(null);
    setShowPreview(false);
    return () => URL.revokeObjectURL(nextUrl);
  }, [file]);

  const point = (event: ReactPointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1000, ((event.clientX - rect.left) / rect.width) * 1000)),
      y: Math.max(0, Math.min(1000, ((event.clientY - rect.top) / rect.height) * 1000)),
    };
  };

  const finishRoom = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!draft) return;
    const end = point(event);
    event.currentTarget.releasePointerCapture(event.pointerId);
    const x = Math.min(draft.startX, end.x);
    const y = Math.min(draft.startY, end.y);
    const width = Math.abs(end.x - draft.startX);
    const height = Math.abs(end.y - draft.startY);
    setDraft(null);
    if (width < 35 || height < 35) return;
    setRooms((current) => [...current, {
      id: Date.now() + current.length,
      name: `Room ${current.length + 1}`,
      dimension: '',
      x, y, width, height,
    }]);
  };

  const updateRoom = (id: number, field: 'name' | 'dimension', value: string) => {
    setRooms((current) => current.map((room) => room.id === id ? { ...room, [field]: value } : room));
  };

  const draftBox = draft ? {
    x: Math.min(draft.startX, draft.endX),
    y: Math.min(draft.startY, draft.endY),
    width: Math.abs(draft.endX - draft.startX),
    height: Math.abs(draft.endY - draft.startY),
  } : null;

  return <section className="mt-8 rounded-2xl border border-[#C6A75E]/30 bg-white p-6 shadow-sm">
    <div className="flex items-start gap-3"><BoxIcon className="mt-0.5 h-6 w-6 shrink-0 text-[#8A6D2F]" /><div><h2 className="text-lg font-bold text-[#1F1F1F]">Manual room layout preview</h2><p className="mt-1 max-w-3xl text-sm leading-relaxed text-gray-600">Trace each room on your plan to preview its approximate boundaries and relative positions in an isometric view.</p></div></div>
    <div className="mt-5 grid gap-6 xl:grid-cols-[1.05fr_0.95fr]">
      <div><p className="mb-2 text-sm font-semibold text-[#1F1F1F]">1. Drag around each room</p><div className="relative overflow-hidden rounded-xl border border-gray-200 bg-[#FDFBF7]"><img src={sourceUrl} alt="Floor plan for room tracing" className="block h-auto w-full select-none" draggable={false} /><svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="absolute inset-0 h-full w-full touch-none" onPointerDown={(event) => { const start = point(event); event.currentTarget.setPointerCapture(event.pointerId); setDraft({ startX: start.x, startY: start.y, endX: start.x, endY: start.y }); }} onPointerMove={(event) => { if (draft) { const next = point(event); setDraft((current) => current ? { ...current, endX: next.x, endY: next.y } : null); } }} onPointerUp={finishRoom} onPointerCancel={() => setDraft(null)}>{rooms.map((room, index) => <g key={room.id}><rect x={room.x} y={room.y} width={room.width} height={room.height} fill={`${roomColors[index % roomColors.length]}33`} stroke={roomColors[index % roomColors.length]} strokeWidth="8" /><text x={room.x + 12} y={room.y + 30} fontSize="27" fontWeight="700" fill="#1F1F1F">{room.name}</text></g>)}{draftBox && <rect x={draftBox.x} y={draftBox.y} width={draftBox.width} height={draftBox.height} fill="#C6A75E33" stroke="#8A6D2F" strokeDasharray="18 12" strokeWidth="8" />}</svg></div><p className="mt-2 text-xs text-gray-500">Trace only clear room interiors; walls and doors can remain outside each box.</p></div>
      <div><p className="mb-2 text-sm font-semibold text-[#1F1F1F]">2. Name the traced rooms</p>{rooms.length === 0 ? <div className="rounded-xl border border-dashed border-gray-300 p-5 text-sm text-gray-500">Drag a rectangle over a room in the plan to add it here.</div> : <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">{rooms.map((room, index) => <div key={room.id} className="grid grid-cols-[1fr_1fr_auto] gap-2 rounded-xl border border-gray-200 p-3"><input value={room.name} onChange={(event) => updateRoom(room.id, 'name', event.target.value)} aria-label={`Name for room ${index + 1}`} className="min-w-0 rounded-lg border border-gray-200 px-2 py-2 text-sm text-gray-800 outline-none focus:border-[#C6A75E]" placeholder="Room name" /><input value={room.dimension} onChange={(event) => updateRoom(room.id, 'dimension', event.target.value)} aria-label={`Dimension for room ${index + 1}`} className="min-w-0 rounded-lg border border-gray-200 px-2 py-2 text-sm text-gray-800 outline-none focus:border-[#C6A75E]" placeholder="e.g. 12 × 10 ft" /><button type="button" onClick={() => setRooms((current) => current.filter((item) => item.id !== room.id))} className="rounded-lg p-2 text-red-600 transition hover:bg-red-50" aria-label={`Remove ${room.name}`}><Trash2Icon className="h-4 w-4" /></button></div>)}</div>}<button type="button" onClick={() => setShowPreview(true)} disabled={rooms.length === 0} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1F1F1F] px-5 py-3 font-semibold text-white transition hover:bg-black disabled:opacity-60"><BoxIcon className="h-4 w-4" /> Show room layout preview</button></div>
    </div>
    {showPreview && rooms.length > 0 && <div className="mt-7 rounded-xl bg-[#F4EFE6] p-4"><h3 className="mb-3 font-bold text-[#1F1F1F]">Your traced layout overview</h3><ExactIsometricPreview rooms={rooms} /><p className="mt-3 text-xs leading-relaxed text-gray-600">This is an approximate visual preview based on your traced room boundaries. It does not calculate structural wall thickness, ceiling height, or construction details.</p></div>}
  </section>;
}

function ExactIsometricPreview({ rooms }: { rooms: TracedRoom[] }) {
  const project = (x: number, y: number, z = 0) => ({ x: 390 + (x - y) * 0.28, y: 112 + (x + y) * 0.145 - z * 0.48 });
  const polygon = (...points: Array<{ x: number; y: number }>) => points.map((point) => `${point.x},${point.y}`).join(' ');
  const orderedRooms = [...rooms].sort((a, b) => (a.x + a.y) - (b.x + b.y));
  return <svg viewBox="0 0 780 520" className="w-full rounded-lg bg-slate-100" role="img" aria-label="Isometric 3D layout traced from your floor plan"><rect width="780" height="520" fill="#E8E2D7" />{orderedRooms.map((room, index) => { const a = project(room.x, room.y); const b = project(room.x + room.width, room.y); const c = project(room.x + room.width, room.y + room.height); const d = project(room.x, room.y + room.height); const aTop = project(room.x, room.y, 110); const bTop = project(room.x + room.width, room.y, 110); const dTop = project(room.x, room.y + room.height, 110); const center = project(room.x + room.width / 2, room.y + room.height / 2, 2); const color = roomColors[index % roomColors.length]; return <g key={room.id}><polygon points={polygon(a, b, bTop, aTop)} fill="#C9B59B" stroke="#5D5144" strokeWidth="2" /><polygon points={polygon(a, d, dTop, aTop)} fill="#A58D70" stroke="#5D5144" strokeWidth="2" /><polygon points={polygon(a, b, c, d)} fill={color} stroke="#5D5144" strokeWidth="2" /><polyline points={polygon(aTop, bTop)} fill="none" stroke="#5D5144" strokeWidth="3" /><polyline points={polygon(aTop, dTop)} fill="none" stroke="#5D5144" strokeWidth="3" /><text x={center.x} y={center.y} textAnchor="middle" fontSize="14" fontWeight="700" fill="#1F1F1F">{room.name.slice(0, 22)}</text>{room.dimension && <text x={center.x} y={center.y + 16} textAnchor="middle" fontSize="10" fill="#40372E">{room.dimension.slice(0, 18)}</text>}</g>; })}</svg>;
}

function RoomWiseConcept({ file }: { file: File }) {
  const [style, setStyle] = useState('modern');
  const [colorPalette, setColorPalette] = useState('warm neutral');
  const [rooms, setRooms] = useState<FloorPlanRoom[]>([]);
  const [results, setResults] = useState<Record<number, FloorPlanRoomConceptResponse>>({});
  const [isDetecting, setIsDetecting] = useState(false);
  const [generatingRoom, setGeneratingRoom] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const detect = async () => {
    try {
      setError(null);
      setIsDetecting(true);
      const response = await vastuService.detectFloorPlanRooms(file);
      setRooms(response.rooms);
      setResults({});
      if (!response.rooms.length) setError('No clear labelled rooms were detected. Use a clearer, higher-resolution floor plan.');
    } catch (cause) {
      console.error('Floor-plan room detection failed:', cause);
      setError('We could not identify rooms in this plan. Please try a clearer image.');
    } finally {
      setIsDetecting(false);
    }
  };

  const generate = async (room: FloorPlanRoom, index: number) => {
    try {
      setError(null);
      setGeneratingRoom(index);
      const response = await vastuService.generateRoomConcept(file, room, style, colorPalette);
      setResults((current) => ({ ...current, [index]: response }));
    } catch (cause) {
      console.error('Room concept generation failed:', cause);
      setError('We could not create this room concept. Please try again.');
    } finally {
      setGeneratingRoom(null);
    }
  };

  return <section className="mt-8 rounded-2xl border border-[#C6A75E]/25 bg-[#1F1F1F] p-6 text-white shadow-sm">
    <div className="flex items-start gap-3"><BoxIcon className="mt-0.5 h-6 w-6 shrink-0 text-[#E0C67A]" /><div><h2 className="text-lg font-bold">Room-specific design concepts</h2><p className="mt-1 max-w-3xl text-sm leading-relaxed text-gray-300">Identify clearly labelled rooms, then create a separate furnished visual concept for each selected room.</p></div></div>
    <div className="mt-5 grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end"><label className="block text-sm font-semibold text-gray-100">Interior style<select value={style} onChange={(event) => setStyle(event.target.value)} className="mt-2 w-full rounded-xl border border-white/15 bg-white px-3 py-3 text-gray-800"><option value="modern">Modern</option><option value="minimalist">Minimalist</option><option value="traditional Indian">Traditional Indian</option><option value="contemporary">Contemporary</option></select></label><label className="block text-sm font-semibold text-gray-100">Color palette<select value={colorPalette} onChange={(event) => setColorPalette(event.target.value)} className="mt-2 w-full rounded-xl border border-white/15 bg-white px-3 py-3 text-gray-800"><option value="warm neutral">Warm neutral</option><option value="earthy beige and wood">Earthy beige and wood</option><option value="cream and terracotta">Cream and terracotta</option></select></label><button type="button" onClick={detect} disabled={isDetecting} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#C6A75E] px-5 py-3 font-semibold text-white disabled:opacity-60">{isDetecting && <Loader2Icon className="h-4 w-4 animate-spin" />} Identify rooms</button></div>
    {error && <p className="mt-4 rounded-lg bg-red-950/50 p-3 text-sm text-red-200">{error}</p>}
    {rooms.length > 0 && <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{rooms.map((room, index) => <article key={`${room.name}-${index}`} className="overflow-hidden rounded-xl bg-white p-4 text-[#1F1F1F]"><h3 className="font-bold">{room.name}</h3><p className="mt-1 min-h-10 text-sm leading-relaxed text-gray-600">{room.furnishing}</p><button type="button" onClick={() => generate(room, index)} disabled={generatingRoom !== null} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#1F1F1F] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">{generatingRoom === index && <Loader2Icon className="h-4 w-4 animate-spin" />} Generate 3D interior</button>{results[index] && <div className="mt-4"><img src={results[index].image_url} alt={`${room.name} 3D interior concept`} className="aspect-square w-full rounded-lg object-cover" /><p className="mt-2 text-xs text-gray-500">{results[index].disclaimer}</p></div>}</article>)}</div>}
  </section>;
}

function ThreeDConcept({ file }: { file: File }) {
  const [style, setStyle] = useState('modern');
  const [colorPalette, setColorPalette] = useState('warm neutral');
  const [result, setResult] = useState<FloorPlan3DConceptResponse | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generate = async (event: FormEvent) => {
    event.preventDefault();
    try {
      setError(null);
      setIsGenerating(true);
      setResult(await vastuService.generateFloorPlan3DConcept(file, style, colorPalette));
    } catch (cause) {
      console.error('Furnished floor-plan concept generation failed:', cause);
      setError('We could not complete your floor-plan concept. Please try again.');
    } finally {
      setIsGenerating(false);
    }
  };

  return <section className="mt-8 rounded-2xl border border-[#C6A75E]/25 bg-[#1F1F1F] p-6 text-white shadow-sm">
    <div className="flex items-start gap-3"><BoxIcon className="mt-0.5 h-6 w-6 shrink-0 text-[#E0C67A]" /><div><h2 className="text-lg font-bold">Furnished 3D floor-plan concept</h2><p className="mt-1 max-w-3xl text-sm leading-relaxed text-gray-300">Create an approximate roofless, top-down home visualization inspired by the visible rooms, openings, and layout. Review the result carefully; it is not an exact reconstruction.</p></div></div>
    <form onSubmit={generate} className="mt-5 grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
      <label className="block text-sm font-semibold text-gray-100" htmlFor="three-d-style">Interior style<select id="three-d-style" value={style} onChange={(event) => setStyle(event.target.value)} className="mt-2 w-full rounded-xl border border-white/15 bg-white px-3 py-3 text-gray-800 outline-none focus:border-[#C6A75E]"><option value="modern">Modern</option><option value="minimalist">Minimalist</option><option value="contemporary">Contemporary</option><option value="traditional Indian">Traditional Indian</option><option value="Scandinavian">Scandinavian</option></select></label>
      <label className="block text-sm font-semibold text-gray-100" htmlFor="three-d-palette">Color palette<select id="three-d-palette" value={colorPalette} onChange={(event) => setColorPalette(event.target.value)} className="mt-2 w-full rounded-xl border border-white/15 bg-white px-3 py-3 text-gray-800 outline-none focus:border-[#C6A75E]"><option value="warm neutral">Warm neutral</option><option value="earthy beige and wood">Earthy beige and wood</option><option value="white and sage green">White and sage green</option><option value="soft grey and blue">Soft grey and blue</option><option value="cream and terracotta">Cream and terracotta</option></select></label>
      <button type="submit" disabled={isGenerating} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#C6A75E] px-5 py-3 font-semibold text-white transition hover:bg-[#B89A4F] disabled:opacity-60">{isGenerating && <Loader2Icon className="h-4 w-4 animate-spin" />} Generate furnished 3D plan</button>
    </form>
    {error && <p className="mt-4 rounded-lg bg-red-950/50 p-3 text-sm text-red-200">{error}</p>}
    {result && <div className="mt-6 rounded-xl bg-white p-4 text-[#1F1F1F]"><img src={result.image_url} alt={`Furnished 3D ${result.style} floor plan`} className="max-h-[680px] w-full rounded-lg object-contain" /><p className="mt-3 text-sm leading-relaxed text-gray-600">{result.disclaimer}</p></div>}
  </section>;
}

function AssessmentResult({ analysis }: { analysis: FloorPlanVastuAnalysis }) {
  const hasScore = analysis.score !== null;
  return (
    <motion.section initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} className="mt-8 space-y-6">
      <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm sm:flex sm:items-center sm:gap-7">
        <div className={`flex h-28 w-28 shrink-0 items-center justify-center rounded-2xl ${hasScore ? 'bg-[#C6A75E]/10 text-[#8A6D2F]' : 'bg-slate-100 text-slate-600'}`}>
          <div className="text-center"><p className="text-3xl font-bold">{hasScore ? Math.round(analysis.score!) : '—'}</p><p className="text-xs font-semibold uppercase tracking-wide">Vastu score</p></div>
        </div>
        <div className="mt-5 sm:mt-0">
          <p className="text-sm font-semibold text-[#8A6D2F]">
            {analysis.status === 'not_configured'
              ? 'AI analysis unavailable'
              : analysis.status === 'analyzed'
                ? `Assessment complete · ${Math.round((analysis.confidence ?? 0) * 100)}% confidence`
                : 'Assessment complete · limited evidence'}
          </p>
          <h2 className="mt-1 text-2xl font-bold text-[#1F1F1F]">
            {hasScore
              ? 'Your floor-plan assessment'
              : analysis.status === 'not_configured'
                ? 'Your assessment could not be completed'
                : analysis.orientation
                  ? 'More visible evidence is needed for a score'
                  : 'Confirm a clear North reference for directional scoring'}
          </h2>
          <p className="mt-2 max-w-3xl text-gray-600">{analysis.summary}</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-bold text-[#1F1F1F]">Reasons from the plan</h2>
          {analysis.findings.length ? <div className="mt-4 space-y-3">{analysis.findings.map((finding, index) => <article key={`${finding.area}-${index}`} className="rounded-xl border border-gray-100 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-[#1F1F1F]">{finding.area}</h3><span className={`rounded-full border px-2.5 py-1 text-xs font-semibold capitalize ${statusStyle[finding.assessment]}`}>{finding.assessment}</span></div><p className="mt-2 text-sm leading-relaxed text-gray-600">{finding.reason}</p></article>)}</div> : <p className="mt-4 text-sm text-gray-500">No room placement could be confirmed from this image.</p>}
        </section>

        <section className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-bold text-[#1F1F1F]">Suggested changes</h2>
          {analysis.suggestions.length ? <ol className="mt-4 space-y-3">{analysis.suggestions.map((suggestion, index) => <li key={`${suggestion}-${index}`} className="flex gap-3 text-sm leading-relaxed text-gray-700"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#C6A75E]/10 text-xs font-bold text-[#8A6D2F]">{index + 1}</span>{suggestion}</li>)}</ol> : <p className="mt-4 text-sm text-gray-500">No reliable changes were suggested from the visible plan.</p>}
        </section>
      </div>

      {analysis.recommendations.length > 0 && <section className="rounded-2xl border border-[#C6A75E]/25 bg-[#FFFDF9] p-6 shadow-sm">
        <div className="flex items-center gap-2"><LightbulbIcon className="h-5 w-5 text-[#C6A75E]" /><h2 className="text-lg font-bold text-[#1F1F1F]">Before / after layout moves</h2></div>
        <p className="mt-1 text-sm text-gray-600">Conceptual Vastu moves based on visible plan labels. Confirm feasibility with your architect before changing walls or services.</p>
        <div className="mt-5 grid gap-4 lg:grid-cols-2">{analysis.recommendations.map((recommendation, index) => <article key={`${recommendation.title}-${index}`} className="rounded-xl border border-[#C6A75E]/20 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-[#1F1F1F]">{recommendation.title}</h3><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${recommendation.priority === 'high' ? 'bg-red-50 text-red-700' : recommendation.priority === 'medium' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-700'}`}>{recommendation.priority} priority</span></div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2"><div className="rounded-lg bg-slate-50 p-3"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Current</p><p className="mt-1 text-sm text-slate-700">{recommendation.current_layout}</p></div><div className="rounded-lg bg-emerald-50 p-3"><p className="text-xs font-bold uppercase tracking-wide text-emerald-700">Suggested after</p><p className="mt-1 text-sm text-emerald-900">{recommendation.recommended_layout}</p></div></div>
          {recommendation.expected_score_improvement !== null && <p className="mt-3 text-sm font-semibold text-[#8A6D2F]">Potential score improvement: +{recommendation.expected_score_improvement}</p>}
        </article>)}</div>
      </section>}

      {analysis.limitations.length > 0 && <section className="rounded-2xl border border-slate-200 bg-slate-50 p-5"><h2 className="text-sm font-bold text-slate-700">Limits of this assessment</h2><ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">{analysis.limitations.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul></section>}
    </motion.section>
  );
}

function PlanRedesign({ file, analysis }: {
  file: File;
  analysis: FloorPlanVastuAnalysis;
}) {
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [result, setResult] = useState<FloorPlanRedesignResponse | null>(null);
  const [isPreparing, setIsPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recommendations = analysis.recommendations;

  if (!recommendations.length) return null;

  const toggleRecommendation = (index: number) => {
    setSelectedIndices((current) => current.includes(index)
      ? current.filter((selected) => selected !== index)
      : [...current, index]);
    setResult(null);
  };

  const previewChanges = async () => {
    try {
      setError(null);
      setIsPreparing(true);
      const selectedRecommendations = selectedIndices
        .map((index) => recommendations[index]?.recommended_layout)
        .filter((recommendation): recommendation is string => Boolean(recommendation));
      setResult(await vastuService.generateFloorPlanConcept(file, selectedRecommendations));
    } catch (cause) {
      console.error('Could not prepare the proposed floor-plan layout:', cause);
      setError('We could not prepare this layout preview. Please try again.');
    } finally {
      setIsPreparing(false);
    }
  };

  return (
    <section className="mt-8 rounded-2xl border border-[#C6A75E]/25 bg-[#FFFDF9] p-6 shadow-sm">
      <h2 className="text-lg font-bold text-[#1F1F1F]">Preview proposed layout changes</h2>
      <p className="mt-1 text-sm leading-relaxed text-gray-600">
        Select suggestions to mark their approximate locations on a copy of your plan. This concept does not alter walls or verify construction feasibility.
      </p>
      <div className="mt-4 space-y-3">
        {recommendations.map((recommendation, index) => (
          <label key={`${recommendation.title}-${index}`} className="flex cursor-pointer gap-3 rounded-xl border border-gray-200 bg-white p-4">
            <input
              type="checkbox"
              checked={selectedIndices.includes(index)}
              onChange={() => toggleRecommendation(index)}
              className="mt-1 h-4 w-4 accent-[#8A6D2F]"
            />
            <span>
              <span className="block font-semibold text-[#1F1F1F]">{recommendation.title}</span>
              <span className="mt-1 block text-sm text-gray-600">{recommendation.recommended_layout}</span>
            </span>
          </label>
        ))}
      </div>
      {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <button
        type="button"
        onClick={previewChanges}
        disabled={!selectedIndices.length || isPreparing}
        className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl bg-[#1F1F1F] px-5 py-3 font-semibold text-white transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isPreparing && <Loader2Icon className="h-4 w-4 animate-spin" />}
        {isPreparing ? 'Preparing your layout concept...' : 'Preview selected changes'}
      </button>
      {result && (
        <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(16rem,0.7fr)]">
          <img
            src={result.image_url}
            alt="Proposed annotations on the uploaded floor plan"
            className="max-h-[680px] w-full rounded-xl border border-gray-200 bg-white object-contain"
          />
          <div className="rounded-xl bg-white p-4">
            <h3 className="font-semibold text-[#1F1F1F]">Proposed annotations</h3>
            <ul className="mt-3 space-y-3 text-sm text-gray-600">
              {result.edits.map((edit, index) => (
                <li key={`${edit.label}-${index}`}>
                  <span className="font-semibold text-gray-800">{edit.label}</span>
                  <span className="block">{edit.change}</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs leading-relaxed text-gray-500">{result.disclaimer}</p>
          </div>
        </div>
      )}
    </section>
  );
}

function PlanChat({ file, northAt, planType }: {
  file: File;
  northAt?: 'top' | 'right' | 'bottom' | 'left';
  planType: PlanType;
}) {
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<PlanChatMessage[]>([]);
  const [isAsking, setIsAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = async (event: FormEvent) => {
    event.preventDefault();
    if (!question.trim()) return;
    const userMessage: PlanChatMessage = { role: 'user', content: question.trim() };
    try {
      setError(null);
      setIsAsking(true);
      setMessages((current) => [...current, userMessage]);
      setQuestion('');
      const response: FloorPlanChatResponse = await vastuService.chatWithFloorPlan(file, userMessage.content, northAt, planType, messages);
      setMessages((current) => [...current, { role: 'assistant', content: response.answer }]);
    } catch (cause) {
      console.error('Floor-plan question failed:', cause);
      setError('AI analysis is temporarily unavailable. Please try again.');
    } finally {
      setIsAsking(false);
    }
  };

  return <section className="mt-8 rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
    <div className="flex items-center gap-2"><MessageCircleIcon className="h-5 w-5 text-[#C6A75E]" /><h2 className="text-lg font-bold text-[#1F1F1F]">Chat with your plan</h2></div>
    <p className="mt-1 text-sm text-gray-600">Ask about a visible room or placement. The assistant uses this uploaded plan as context.</p>
    {messages.length > 0 && <div className="mt-4 max-h-96 space-y-3 overflow-y-auto rounded-xl bg-[#FDFBF7] p-4">{messages.map((message, index) => <div key={`${message.role}-${index}`} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}><p className={`max-w-[88%] whitespace-pre-line rounded-2xl px-4 py-3 text-sm leading-relaxed ${message.role === 'user' ? 'bg-[#1F1F1F] text-white' : 'bg-white text-gray-800 shadow-sm'}`}>{message.content}</p></div>)}</div>}
    <form onSubmit={ask} className="mt-4 flex flex-col gap-3 sm:flex-row">
      <input value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={500} placeholder="Example: Where should I place the master bedroom?" className="min-w-0 flex-1 rounded-xl border border-gray-200 px-4 py-3 outline-none focus:border-[#C6A75E] focus:ring-2 focus:ring-[#C6A75E]/20" />
      <button disabled={!question.trim() || isAsking} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1F1F1F] px-5 py-3 font-semibold text-white transition hover:bg-black disabled:opacity-60">{isAsking && <Loader2Icon className="h-4 w-4 animate-spin" />} Send</button>
    </form>
    {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
  </section>;
}

function PlanComparison({ northAt, planType, comparison, onComparison }: {
  northAt?: 'top' | 'right' | 'bottom' | 'left';
  planType: PlanType;
  comparison: FloorPlanComparison | null;
  onComparison: (comparison: FloorPlanComparison | null) => void;
}) {
  const [planA, setPlanA] = useState<File | null>(null);
  const [planB, setPlanB] = useState<File | null>(null);
  const [isComparing, setIsComparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const choose = (file: File | undefined, setFile: (file: File | null) => void) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      setError('Each comparison plan must be a JPEG, PNG, or WebP image up to 10MB.');
      return;
    }
    setError(null);
    onComparison(null);
    setFile(file);
  };
  const compare = async (event: FormEvent) => {
    event.preventDefault();
    if (!planA || !planB) return;
    try {
      setError(null);
      setIsComparing(true);
      onComparison(await vastuService.compareFloorPlans(planA, planB, northAt, planType));
    } catch (cause) {
      console.error('Floor-plan comparison failed:', cause);
      setError('We could not compare these plans. Please try again.');
    } finally {
      setIsComparing(false);
    }
  };
  return <section className="mt-8 rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
    <div className="flex items-center gap-2"><GitCompareArrowsIcon className="h-5 w-5 text-[#C6A75E]" /><h2 className="text-lg font-bold text-[#1F1F1F]">Compare two plans</h2></div>
    <p className="mt-1 text-sm text-gray-600">Compare visible layout findings using the same orientation. The result is traditional guidance, not an architectural decision.</p>
    <form onSubmit={compare} className="mt-4 grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
      <label className="block text-sm font-semibold text-gray-700">Plan A<input type="file" accept="image/jpeg,image/png,image/webp" className="mt-2 block w-full text-sm font-normal" onChange={(event) => choose(event.target.files?.[0], setPlanA)} />{planA && <span className="mt-1 block text-xs font-normal text-emerald-700">{planA.name}</span>}</label>
      <label className="block text-sm font-semibold text-gray-700">Plan B<input type="file" accept="image/jpeg,image/png,image/webp" className="mt-2 block w-full text-sm font-normal" onChange={(event) => choose(event.target.files?.[0], setPlanB)} />{planB && <span className="mt-1 block text-xs font-normal text-emerald-700">{planB.name}</span>}</label>
      <button disabled={!planA || !planB || isComparing} className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#C6A75E] px-5 py-3 font-semibold text-[#8A6D2F] transition hover:bg-[#C6A75E]/10 disabled:opacity-60">{isComparing && <Loader2Icon className="h-4 w-4 animate-spin" />} Compare</button>
    </form>
    {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
    {comparison && <div className="mt-5 rounded-xl bg-[#FDFBF7] p-4"><p className="font-semibold text-[#1F1F1F]">{comparison.preferred_plan === 'plan_a' ? 'Plan A is preferred' : comparison.preferred_plan === 'plan_b' ? 'Plan B is preferred' : comparison.preferred_plan === 'tie' ? 'The plans are effectively tied' : 'A fair comparison needs more evidence'}</p><p className="mt-2 text-sm text-gray-700">{comparison.comparison_summary}</p><p className="mt-2 text-sm text-gray-600">{comparison.decision_reason}</p><div className="mt-3 flex gap-3 text-sm"><span className="rounded-lg bg-white px-3 py-2">Plan A: {comparison.plan_a.score ?? '—'}</span><span className="rounded-lg bg-white px-3 py-2">Plan B: {comparison.plan_b.score ?? '—'}</span></div></div>}
  </section>;
}
