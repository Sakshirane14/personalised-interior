'use client';

import { Canvas, useThree } from '@react-three/fiber';
import { ContactShadows, OrbitControls } from '@react-three/drei';
import { useEffect, useMemo, useState } from 'react';
import { DoubleSide, Path, Shape } from 'three';
import { roomPlannerService } from '../../services/apiService';
import { FurnitureModel } from './FurnitureModel';
import type {
  ArchitecturalFeature,
  FurnitureItem,
  FurnitureType,
  RoomSceneDescription,
  SceneOpening,
} from './types';

interface Props {
  designImage: string;
  designLabel: string;
  sceneAnalysis?: {
    designId: string;
    imageIndex: number;
  };
  initialScene?: RoomSceneDescription;
  onClose: () => void;
}

const furnitureLabels: Record<FurnitureType, string> = {
  bed: 'Bed',
  sofa: 'Sofa',
  chair: 'Chair',
  'coffee-table': 'Coffee table',
  'dining-table': 'Dining table',
  wardrobe: 'Wardrobe',
  desk: 'Study desk',
  'side-table': 'Side table',
  cabinet: 'Cabinet',
  plant: 'Plant',
  lamp: 'Lamp',
  rug: 'Rug',
  'pendant-light': 'Pendant light',
  'ceiling-fan': 'Ceiling fan',
  'table-lamp': 'Table lamp',
  art: 'Wall art',
  mirror: 'Mirror',
  vase: 'Vase',
};

const furnitureColors: Record<FurnitureType, string> = {
  bed: '#D8C6A8',
  sofa: '#C9BFAF',
  chair: '#B79A78',
  'coffee-table': '#9A7B55',
  'dining-table': '#9A7B55',
  wardrobe: '#A68B6A',
  desk: '#9A7B55',
  'side-table': '#A98C64',
  cabinet: '#A68B6A',
  plant: '#6D8B57',
  lamp: '#C6A75E',
  rug: '#C8B99F',
  'pendant-light': '#D8B77A',
  'ceiling-fan': '#A68B6A',
  'table-lamp': '#C6A75E',
  art: '#B98961',
  mirror: '#AFC4C2',
  vase: '#A77B50',
};

const furnitureTypes = Object.keys(furnitureLabels) as FurnitureType[];

function CameraPreset({
  view,
  resetKey,
  distance,
}: {
  view: 'perspective' | 'top';
  resetKey: number;
  distance: number;
}) {
  const { camera, invalidate } = useThree();
  useEffect(() => {
    if (view === 'top') {
      camera.position.set(0, distance * 1.65, 0.01);
      camera.lookAt(0, 0, 0);
    } else {
      camera.position.set(distance * 0.72, distance * 0.62, distance);
      camera.lookAt(0, 0.82, 0);
    }
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, distance, invalidate, resetKey, view]);
  return null;
}

function OpeningModel({
  opening,
  kind,
  dimensions,
}: {
  opening: SceneOpening;
  kind: 'window' | 'door';
  dimensions: RoomSceneDescription['dimensions'];
}) {
  const isHorizontalWall = opening.wall === 'back' || opening.wall === 'front';
  const wallSpan = isHorizontalWall ? dimensions.width : dimensions.length;
  const alongWall = Math.max(
    -wallSpan / 2 + opening.width / 2,
    Math.min(wallSpan / 2 - opening.width / 2, opening.offset * wallSpan / 2)
  );
  const wallPosition: Record<SceneOpening['wall'], [number, number, number]> = {
    back: [alongWall, opening.sillHeight + opening.height / 2, -dimensions.length / 2 - 0.045],
    front: [alongWall, opening.sillHeight + opening.height / 2, dimensions.length / 2 + 0.045],
    left: [-dimensions.width / 2 - 0.045, opening.sillHeight + opening.height / 2, alongWall],
    right: [dimensions.width / 2 + 0.045, opening.sillHeight + opening.height / 2, alongWall],
  };
  const wallRotation: Record<SceneOpening['wall'], number> = {
    back: 0,
    left: Math.PI / 2,
    front: Math.PI,
    right: -Math.PI / 2,
  };
  const rotation: [number, number, number] = [0, wallRotation[opening.wall], 0];
  const position = wallPosition[opening.wall];
  const glassColor = '#B9D2D3';
  const isGlazed = kind === 'window'
    || opening.featureType === 'glass_door'
    || opening.featureType === 'large_glazed_opening';
  const isOpenPassage = opening.featureType === 'open_passageway';

  return (
    <group position={position} rotation={rotation}>
      {isGlazed ? (
        <>
          <mesh castShadow>
            <boxGeometry args={[opening.width, opening.height, 0.035]} />
            <meshStandardMaterial color={glassColor} roughness={0.24} metalness={0.08} />
          </mesh>
          {[
            { x: 0, y: opening.height / 2, w: opening.width + 0.1, h: 0.055 },
            { x: 0, y: -opening.height / 2, w: opening.width + 0.1, h: 0.055 },
            { x: -opening.width / 2, y: 0, w: 0.055, h: opening.height },
            { x: opening.width / 2, y: 0, w: 0.055, h: opening.height },
          ].map((rail, index) => (
            <mesh key={`window-rail-${index}`} position={[rail.x, rail.y, 0.035]} castShadow>
              <boxGeometry args={[rail.w, rail.h, 0.075]} />
              <meshStandardMaterial color={opening.color} roughness={0.48} />
            </mesh>
          ))}
          <mesh position={[0, 0, 0.075]}>
            <boxGeometry args={[0.035, opening.height, 0.025]} />
            <meshStandardMaterial color="#F6F1E8" />
          </mesh>
          <mesh position={[0, 0.035, 0.075]}>
            <boxGeometry args={[opening.width, 0.035, 0.025]} />
            <meshStandardMaterial color="#F6F1E8" />
          </mesh>
        </>
      ) : isOpenPassage ? (
        <>
          {[-1, 1].map((side) => (
            <mesh key={`passage-trim-${side}`} position={[side * (opening.width / 2 + 0.035), 0, 0.04]}>
              <boxGeometry args={[0.07, opening.height + 0.1, 0.09]} />
              <meshStandardMaterial color="#E2D6C5" roughness={0.68} />
            </mesh>
          ))}
          <mesh position={[0, opening.height / 2, 0.04]}>
            <boxGeometry args={[opening.width + 0.12, 0.07, 0.09]} />
            <meshStandardMaterial color="#E2D6C5" roughness={0.68} />
          </mesh>
        </>
      ) : (
        <>
          <mesh position={[0, 0, 0.018]} castShadow receiveShadow>
            <boxGeometry args={[opening.width, opening.height, 0.075]} />
            <meshStandardMaterial color={opening.color} roughness={0.57} />
          </mesh>
          <mesh position={[opening.width * 0.32, 0, 0.065]}>
            <sphereGeometry args={[0.035, 12, 10]} />
            <meshStandardMaterial color="#D8BC83" metalness={0.55} roughness={0.3} />
          </mesh>
          {[-1, 1].map((side) => (
            <mesh key={`door-trim-${side}`} position={[side * (opening.width / 2 + 0.035), 0, 0.04]}>
              <boxGeometry args={[0.07, opening.height + 0.1, 0.09]} />
              <meshStandardMaterial color="#E2D6C5" roughness={0.68} />
            </mesh>
          ))}
          <mesh position={[0, opening.height / 2, 0.04]}>
            <boxGeometry args={[opening.width + 0.12, 0.07, 0.09]} />
            <meshStandardMaterial color="#E2D6C5" roughness={0.68} />
          </mesh>
        </>
      )}
    </group>
  );
}

function ArchitecturalDetailModel({
  feature,
  dimensions,
}: {
  feature: ArchitecturalFeature;
  dimensions: RoomSceneDescription['dimensions'];
}) {
  if (!feature.wall || feature.offset === null || feature.offset === undefined) return null;
  const isHorizontalWall = feature.wall === 'back' || feature.wall === 'front';
  const span = isHorizontalWall ? dimensions.width : dimensions.length;
  const featureWidth = Math.max(0.15, Math.min(feature.width ?? 1.2, span));
  const featureHeight = Math.max(0.2, Math.min(feature.height ?? 1.8, dimensions.height));
  const center = Math.max(
    -span / 2 + featureWidth / 2,
    Math.min(span / 2 - featureWidth / 2, feature.offset * span / 2)
  );
  const y = (feature.heightAboveFloor ?? 0.9) + featureHeight / 2;
  const wallPositions: Record<NonNullable<ArchitecturalFeature['wall']>, [number, number, number]> = {
    back: [center, y, -dimensions.length / 2 + 0.025],
    front: [center, y, dimensions.length / 2 - 0.025],
    left: [-dimensions.width / 2 + 0.025, y, center],
    right: [dimensions.width / 2 - 0.025, y, center],
  };
  const rotations: Record<NonNullable<ArchitecturalFeature['wall']>, [number, number, number]> = {
    back: [0, 0, 0],
    front: [0, Math.PI, 0],
    left: [0, Math.PI / 2, 0],
    right: [0, -Math.PI / 2, 0],
  };
  const position = wallPositions[feature.wall];
  const rotation = rotations[feature.wall];

  if (feature.featureType === 'mirror') {
    return (
      <group position={position} rotation={rotation}>
        <mesh position={[0, 0, 0.025]}>
          <boxGeometry args={[featureWidth + 0.1, featureHeight + 0.1, 0.05]} />
          <meshStandardMaterial color="#A68B6A" roughness={0.48} />
        </mesh>
        <mesh position={[0, 0, 0.055]}>
          <boxGeometry args={[featureWidth, featureHeight, 0.018]} />
          <meshStandardMaterial color="#B9D2D3" metalness={0.48} roughness={0.16} />
        </mesh>
      </group>
    );
  }

  if (feature.featureType === 'curtain') {
    const panelWidth = featureWidth * 0.48;
    return (
      <group position={position} rotation={rotation}>
        {[-1, 1].map((side) => (
          <mesh key={`curtain-panel-${side}`} position={[side * featureWidth * 0.26, 0, 0.055]} castShadow>
            <boxGeometry args={[panelWidth, featureHeight, 0.035]} />
            <meshStandardMaterial color="#D8C6A8" roughness={0.9} />
          </mesh>
        ))}
        <mesh
          position={[0, featureHeight / 2 + 0.055, 0.055]}
          rotation={[0, 0, Math.PI / 2]}
        >
          <cylinderGeometry args={[0.018, 0.018, featureWidth + 0.08, 12]} />
          <meshStandardMaterial color="#A68B6A" metalness={0.42} roughness={0.45} />
        </mesh>
      </group>
    );
  }

  return null;
}

function WallPanel({
  span,
  height,
  openings,
  position,
  rotation,
  color,
  roughness,
  cutaway,
}: {
  span: number;
  height: number;
  openings: SceneOpening[];
  position: [number, number, number];
  rotation: [number, number, number];
  color: string;
  roughness: number;
  cutaway: boolean;
}) {
  const shape = useMemo(() => {
    const wall = new Shape();
    wall.moveTo(-span / 2, 0);
    wall.lineTo(span / 2, 0);
    wall.lineTo(span / 2, height);
    wall.lineTo(-span / 2, height);
    wall.closePath();

    for (const opening of openings) {
      const center = opening.offset * span / 2;
      const left = Math.max(-span / 2, center - opening.width / 2);
      const right = Math.min(span / 2, center + opening.width / 2);
      const bottom = Math.max(0, opening.sillHeight);
      const top = Math.min(height, opening.sillHeight + opening.height);
      if (right <= left || top <= bottom) continue;
      const hole = new Path();
      hole.moveTo(left, bottom);
      hole.lineTo(left, top);
      hole.lineTo(right, top);
      hole.lineTo(right, bottom);
      hole.closePath();
      wall.holes.push(hole);
    }
    return wall;
  }, [height, openings, span]);

  return (
    <mesh position={position} rotation={rotation} receiveShadow>
      <shapeGeometry args={[shape]} />
      <meshStandardMaterial
        color={color}
        roughness={roughness}
        side={DoubleSide}
        transparent={cutaway}
        opacity={cutaway ? 0.2 : 1}
        depthWrite={!cutaway}
      />
    </mesh>
  );
}

function RoomScene({
  scene,
  furniture,
  selectedId,
  onSelect,
  wallColor,
  wallMaterial,
  floor,
  dimensions,
  view,
  resetKey,
}: {
  scene: RoomSceneDescription;
  furniture: FurnitureItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  wallColor: string;
  wallMaterial: RoomSceneDescription['walls']['material'];
  floor: RoomSceneDescription['floor'];
  dimensions: RoomSceneDescription['dimensions'];
  view: 'perspective' | 'top';
  resetKey: number;
}) {
  const { width, length, height } = dimensions;
  const distance = Math.max(width, length) * 1.2;
  const wallRoughness = wallMaterial === 'wood' ? 0.56 : 0.86;
  const floorRoughness = floor.material === 'wood' ? 0.58 : floor.material === 'tile' ? 0.32 : 0.9;
  const shadowRevision = `${width}:${length}:${height}:${furniture
    .map((item) => `${item.id}:${item.position.join(',')}:${item.rotation}`)
    .join('|')}`;
  const allOpenings = useMemo(
    () => [...scene.openings.windows, ...scene.openings.doors],
    [scene.openings]
  );
  const openingsByWall = useMemo(() => ({
    back: allOpenings.filter((opening) => opening.wall === 'back'),
    front: allOpenings.filter((opening) => opening.wall === 'front'),
    left: allOpenings.filter((opening) => opening.wall === 'left'),
    right: allOpenings.filter((opening) => opening.wall === 'right'),
  }), [allOpenings]);
  const wallSegments: {
    wall: SceneOpening['wall'];
    span: number;
    position: [number, number, number];
    rotation: [number, number, number];
    cutaway: boolean;
  }[] = [
    { wall: 'back', span: width, position: [0, 0, -length / 2], rotation: [0, 0, 0], cutaway: false },
    { wall: 'front', span: width, position: [0, 0, length / 2], rotation: [0, 0, 0], cutaway: true },
    { wall: 'left', span: length, position: [-width / 2, 0, 0], rotation: [0, -Math.PI / 2, 0], cutaway: false },
    { wall: 'right', span: length, position: [width / 2, 0, 0], rotation: [0, -Math.PI / 2, 0], cutaway: true },
  ];

  return (
    <>
      <color attach="background" args={['#EAE5DC']} />
      <hemisphereLight args={['#FFF8EC', '#8A7967', 1.05]} />
      <ambientLight intensity={0.62} />
      <directionalLight
        position={[3.5, 7, 4]}
        intensity={2.2}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-left={-width}
        shadow-camera-right={width}
        shadow-camera-top={length}
        shadow-camera-bottom={-length}
        shadow-bias={-0.00015}
      />
      <mesh position={[0, -0.035, 0]} receiveShadow>
        <boxGeometry args={[width, 0.12, length]} />
        <meshStandardMaterial
          color={floor.color}
          roughness={floorRoughness}
          metalness={floor.material === 'tile' ? 0.04 : 0}
        />
      </mesh>
      {floor.material === 'wood' && Array.from({ length: 11 }, (_, index) => {
        const z = -length / 2 + (index + 1) * length / 12;
        return (
          <mesh key={`floor-seam-${index}`} position={[0, 0.028, z]} receiveShadow>
            <boxGeometry args={[width - 0.08, 0.003, 0.012]} />
            <meshStandardMaterial color="#493526" transparent opacity={0.22} />
          </mesh>
        );
      })}
      {wallSegments.map((segment) => (
        <WallPanel
          key={`wall-${segment.wall}`}
          span={segment.span}
          height={height}
          openings={openingsByWall[segment.wall]}
          position={segment.position}
          rotation={segment.rotation}
          color={wallColor}
          roughness={wallRoughness}
          cutaway={segment.cutaway}
        />
      ))}
      {scene.openings.windows.map((opening, index) => (
        <OpeningModel key={`window-${index}`} opening={opening} kind="window" dimensions={dimensions} />
      ))}
      {scene.openings.doors.map((opening, index) => (
        <OpeningModel key={`door-${index}`} opening={opening} kind="door" dimensions={dimensions} />
      ))}
      {(scene.architecturalDetails ?? []).map((feature, index) => (
        <ArchitecturalDetailModel
          key={`architectural-${index}`}
          feature={feature}
          dimensions={dimensions}
        />
      ))}
      {furniture.map((item) => (
        <FurnitureModel
          key={item.id}
          item={item}
          roomHeight={dimensions.height}
          selected={selectedId === item.id}
          onSelect={onSelect}
        />
      ))}
      <ContactShadows
        key={shadowRevision}
        frames={1}
        position={[0, 0.025, 0]}
        opacity={0.28}
        scale={Math.max(width, length) * 1.2}
        blur={2.5}
        far={height * 1.7}
        resolution={256}
        color="#3D3023"
      />
      <CameraPreset view={view} resetKey={resetKey} distance={distance} />
      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.075}
        minDistance={2.5}
        maxDistance={Math.max(12, distance * 2.4)}
        maxPolarAngle={view === 'top' ? 0.08 : Math.PI / 2.03}
        minPolarAngle={view === 'top' ? 0 : 0.12}
      />
    </>
  );
}

export default function RoomPlanner3D({
  designImage,
  designLabel,
  sceneAnalysis,
  initialScene,
  onClose,
}: Props) {
  const [scene, setScene] = useState<RoomSceneDescription | null>(initialScene ?? null);
  const [baselineScene, setBaselineScene] = useState<RoomSceneDescription | null>(initialScene ?? null);
  const [loading, setLoading] = useState(!initialScene);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [dimensions, setDimensions] = useState<RoomSceneDescription['dimensions']>(
    initialScene?.dimensions ?? { width: 4.2, length: 4.8, height: 2.8 }
  );
  const [wallColor, setWallColor] = useState(initialScene?.walls.color ?? '#E8DFD0');
  const [wallMaterial, setWallMaterial] = useState<RoomSceneDescription['walls']['material']>(
    initialScene?.walls.material ?? 'paint'
  );
  const [floor, setFloor] = useState<RoomSceneDescription['floor']>(
    initialScene?.floor ?? { color: '#B99668', material: 'wood' }
  );
  const [furniture, setFurniture] = useState<FurnitureItem[]>(initialScene?.furniture ?? []);
  const [selectedId, setSelectedId] = useState<string | null>(initialScene?.furniture[0]?.id ?? null);
  const [view, setView] = useState<'perspective' | 'top'>('perspective');
  const [resetKey, setResetKey] = useState(0);
  const [mobileControlsOpen, setMobileControlsOpen] = useState(false);

  useEffect(() => {
    let active = true;
    setAnalysisError(null);
    setLoading(true);
    setScene(initialScene ?? null);

    const applyScene = (nextScene: RoomSceneDescription) => {
      setScene(nextScene);
      setBaselineScene(nextScene);
      setDimensions(nextScene.dimensions);
      setWallColor(nextScene.walls.color);
      setWallMaterial(nextScene.walls.material);
      setFloor(nextScene.floor);
      setFurniture(nextScene.furniture);
      setSelectedId(nextScene.furniture[0]?.id ?? null);
      setView('perspective');
      setResetKey((current) => current + 1);
      setLoading(false);
    };

    if (initialScene) {
      applyScene(initialScene);
      return () => {
        active = false;
      };
    }
    if (!sceneAnalysis) {
      setLoading(false);
      setAnalysisError('This design does not have enough visual information to prepare a room scene. Please try another image.');
      return () => {
        active = false;
      };
    }

    void roomPlannerService
      .analyzeDesignImage(sceneAnalysis.designId, sceneAnalysis.imageIndex)
      .then((result) => {
        if (active) applyScene(result);
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error('Room visualization analysis failed:', error);
        setAnalysisError('We could not complete your room visualization. Please retry.');
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    designImage,
    initialScene,
    retryCount,
    sceneAnalysis?.designId,
    sceneAnalysis?.imageIndex,
  ]);

  const selectedItem = furniture.find((item) => item.id === selectedId) ?? null;

  const updateDimension = (key: 'width' | 'length' | 'height', value: number) => {
    setDimensions((current) => ({
      ...current,
      [key]: Math.max(key === 'height' ? 2.2 : 2.4, Math.min(key === 'height' ? 4.5 : 10, value)),
    }));
  };

  const moveSelected = (axis: 'x' | 'z', amount: number) => {
    if (!selectedItem) return;
    setFurniture((items) =>
      items.map((item) => {
        if (item.id !== selectedItem.id) return item;
        const nextPosition: [number, number, number] = [...item.position];
        const index = axis === 'x' ? 0 : 2;
        const roomLimit = (axis === 'x' ? dimensions.width : dimensions.length) / 2;
        const objectLimit = (item.size?.[axis === 'x' ? 0 : 2] ?? 0.6) / 2;
        nextPosition[index] = Math.max(
          -roomLimit + objectLimit,
          Math.min(roomLimit - objectLimit, nextPosition[index] + amount)
        );
        return { ...item, position: nextPosition };
      })
    );
  };

  const rotateSelected = (amount: number) => {
    if (!selectedItem) return;
    setFurniture((items) =>
      items.map((item) =>
        item.id === selectedItem.id
          ? { ...item, rotation: (item.rotation + amount + 360) % 360 }
          : item
      )
    );
  };

  const addFurniture = (type: FurnitureType) => {
    const itemNumber = furniture.filter((item) => item.type === type).length + 1;
    const item: FurnitureItem = {
      id: `${type}-${Date.now()}-${itemNumber}`,
      type,
      position: [0, 0, 1.25],
      rotation: 0,
      color: furnitureColors[type],
    };
    setFurniture((items) => [...items, item]);
    setSelectedId(item.id);
  };

  const removeSelected = () => {
    if (!selectedItem) return;
    setFurniture((items) => items.filter((item) => item.id !== selectedItem.id));
    setSelectedId(null);
  };

  const resetRoom = () => {
    if (!baselineScene) return;
    setDimensions(baselineScene.dimensions);
    setWallColor(baselineScene.walls.color);
    setWallMaterial(baselineScene.walls.material);
    setFloor(baselineScene.floor);
    setFurniture(baselineScene.furniture);
    setSelectedId(baselineScene.furniture[0]?.id ?? null);
    setView('perspective');
    setResetKey((key) => key + 1);
  };

  const controlsVisibility = mobileControlsOpen ? 'flex' : 'hidden';

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#1F1F1F]/65 p-1.5 backdrop-blur-sm sm:p-4" role="dialog" aria-modal="true">
      <div className="m-auto flex h-[98dvh] max-h-[1050px] w-full max-w-[1700px] flex-col overflow-y-auto rounded-2xl bg-[#F4EFE6] shadow-2xl lg:h-[94dvh] lg:flex-row lg:overflow-hidden">
        <header className="flex shrink-0 items-center justify-between border-b border-[#C6A75E]/20 bg-white px-3 py-2.5 lg:hidden">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#8A6D2F]">
              {scene?.source === 'sample' ? 'Sample scene preview' : 'Image-specific 3D'}
            </p>
            <p className="truncate text-sm font-semibold text-[#1F1F1F]">{designLabel}</p>
          </div>
          <div className="ml-2 flex shrink-0 gap-2">
            <button
              onClick={() => setMobileControlsOpen((open) => !open)}
              className="rounded-lg border border-[#C6A75E]/40 px-3 py-2 text-xs font-semibold text-[#73582B]"
            >
              {mobileControlsOpen ? 'Hide controls' : 'Controls'}
            </button>
            <button onClick={onClose} className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700">Close</button>
          </div>
        </header>

        <aside className={`${controlsVisibility} order-2 max-h-[27dvh] w-full shrink-0 flex-col overflow-y-auto border-t border-[#C6A75E]/20 bg-white p-3 lg:flex lg:order-1 lg:max-h-none lg:w-[210px] lg:border-r lg:border-t-0 lg:p-4`}>
          <p className="mb-3 hidden text-[10px] font-bold uppercase tracking-[0.16em] text-[#8A6D2F] lg:block">Add furniture</p>
          <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5 lg:grid-cols-2">
            {furnitureTypes.map((type) => (
              <button
                key={type}
                onClick={() => addFurniture(type)}
                className="rounded-lg border border-[#C6A75E]/25 bg-[#F4EFE6]/70 px-1.5 py-2 text-[10px] font-semibold text-[#1F1F1F] transition hover:border-[#C6A75E] hover:bg-white sm:text-xs"
              >
                + {furnitureLabels[type]}
              </button>
            ))}
          </div>

          {selectedItem && (
            <div className="mt-3 border-t border-gray-100 pt-3">
              <p className="mb-2 text-sm font-bold text-[#1F1F1F]">{furnitureLabels[selectedItem.type]}</p>
              <label className="mb-2 block text-xs font-medium text-gray-600">
                Furniture colour
                <input
                  type="color"
                  value={selectedItem.color}
                  onChange={(event) => setFurniture((items) => items.map((item) => item.id === selectedItem.id ? { ...item, color: event.target.value } : item))}
                  className="mt-1 h-8 w-full cursor-pointer rounded-lg border border-gray-200"
                />
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                <button onClick={() => moveSelected('x', -0.2)} className="rounded-md bg-gray-100 py-1.5 text-sm" aria-label="Move furniture left">←</button>
                <button onClick={() => moveSelected('z', -0.2)} className="rounded-md bg-gray-100 py-1.5 text-sm" aria-label="Move furniture toward back">↑</button>
                <button onClick={() => moveSelected('z', 0.2)} className="rounded-md bg-gray-100 py-1.5 text-sm" aria-label="Move furniture toward front">↓</button>
                <button onClick={() => moveSelected('x', 0.2)} className="rounded-md bg-gray-100 py-1.5 text-sm" aria-label="Move furniture right">→</button>
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                <button onClick={() => rotateSelected(-15)} className="rounded-md bg-gray-100 py-1.5 text-xs">Rotate −15°</button>
                <button onClick={() => rotateSelected(15)} className="rounded-md bg-gray-100 py-1.5 text-xs">Rotate +15°</button>
              </div>
              <button onClick={removeSelected} className="mt-2 w-full rounded-lg border border-red-200 py-1.5 text-xs font-semibold text-red-600">Remove selected</button>
            </div>
          )}
        </aside>

        <main className="relative order-1 min-h-[52dvh] flex-1 overflow-hidden bg-[#EAE5DC] lg:order-2 lg:min-h-0">
          <div className="absolute left-3 top-3 z-10 hidden max-w-[240px] rounded-xl bg-white/90 p-3 shadow-lg backdrop-blur lg:block">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#8A6D2F]">
              {scene?.source === 'sample' ? 'Sample preview data' : scene?.source === 'gemini' ? 'AI Spatial Analysis' : 'Understanding your space...'}
            </p>
            <p className="mt-1 text-sm font-semibold text-[#1F1F1F]">{designLabel}</p>
            {scene && <p className="mt-1 text-xs text-gray-500">{scene.roomType} · {scene.style}</p>}
          </div>
          {scene && (
            <Canvas
              frameloop="demand"
              shadows="percentage"
              dpr={[1, 1.25]}
              camera={{ position: [6, 5, 7], fov: 40 }}
              gl={{ antialias: true }}
              onCreated={({ gl }) => gl.domElement.setAttribute('aria-label', 'Interactive 3D room')}
            >
              <RoomScene
                scene={scene}
                furniture={furniture}
                selectedId={selectedId}
                onSelect={setSelectedId}
                wallColor={wallColor}
                wallMaterial={wallMaterial}
                floor={floor}
                dimensions={dimensions}
                view={view}
                resetKey={resetKey}
              />
            </Canvas>
          )}
          {(loading || analysisError) && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#F4EFE6]/90 p-6 text-center">
              <div className="max-w-md">
                {loading ? (
                  <>
                    <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-[#C6A75E]/30 border-t-[#8A6D2F]" />
                    <p className="font-semibold text-[#1F1F1F]">Preparing your interactive 3D room...</p>
                    <p className="mt-2 text-sm text-gray-600">Analyzing room dimensions and features...</p>
                  </>
                ) : (
                  <>
                    <p className="font-semibold text-[#1F1F1F]">AI Analysis Unavailable</p>
                    <p className="mt-2 text-sm text-gray-600">{analysisError}</p>
                    <div className="mt-4 flex justify-center gap-2">
                      <button onClick={() => setRetryCount((count) => count + 1)} className="rounded-lg bg-[#C6A75E] px-4 py-2 text-sm font-semibold text-white">Retry visualization</button>
                      <button onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700">Close</button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
          {scene && (
            <>
              <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 gap-1.5 rounded-xl bg-white/95 p-1.5 shadow-lg sm:gap-2">
                <button onClick={() => setView('perspective')} className={`rounded-lg px-2.5 py-2 text-[11px] font-semibold sm:px-3 sm:text-xs ${view === 'perspective' ? 'bg-[#C6A75E] text-white' : 'text-gray-600'}`}>Perspective</button>
                <button onClick={() => setView('top')} className={`rounded-lg px-2.5 py-2 text-[11px] font-semibold sm:px-3 sm:text-xs ${view === 'top' ? 'bg-[#C6A75E] text-white' : 'text-gray-600'}`}>Top view</button>
                <button onClick={() => setResetKey((key) => key + 1)} className="rounded-lg px-2.5 py-2 text-[11px] font-semibold text-gray-600 sm:px-3 sm:text-xs">Reset camera</button>
              </div>
              <div className="absolute bottom-16 left-1/2 z-10 -translate-x-1/2 rounded-full bg-white/75 px-3 py-1 text-[10px] text-gray-600 backdrop-blur sm:text-xs">
                Drag to orbit · Scroll or pinch to zoom · Tap furniture to edit
              </div>
            </>
          )}
        </main>

        <aside className={`${controlsVisibility} order-3 w-full shrink-0 flex-col overflow-y-auto border-t border-[#C6A75E]/20 bg-white p-3 lg:flex lg:w-[250px] lg:border-l lg:border-t-0 lg:p-4`}>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#8A6D2F]">Reference image</p>
              <p className="mt-1 text-xs text-gray-500">Compare with this scene</p>
            </div>
            <button onClick={onClose} className="hidden rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 lg:block">Close</button>
          </div>
          {designImage && (
            <img src={designImage} alt={`Selected reference: ${designLabel}`} className="mt-3 max-h-44 w-full rounded-xl bg-[#F4EFE6] object-contain shadow-sm" />
          )}
          {scene?.source === 'sample' && (
            <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] font-medium text-amber-900">
              Sample preview data — an illustrative scene, not an analysis of the selected image.
            </p>
          )}
          {scene && (
            <>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {scene.palette.map((color) => (
                  <span key={color} title={color} className="h-5 w-5 rounded-full border border-black/10" style={{ backgroundColor: color }} />
                ))}
              </div>
              <p className="mt-2 text-[11px] text-gray-500">
                {furniture.length} visible objects · {dimensions.width.toFixed(1)} × {dimensions.length.toFixed(1)}m
                {' · '}{scene.dimensionSource === 'user_measured' ? 'user measurements' : 'estimated'}
              </p>
              {scene.architecturalFeatures && scene.architecturalFeatures.length > 0 && (
                <p className="mt-2 text-[11px] leading-relaxed text-gray-500">
                  Visible features: {scene.architecturalFeatures.join(', ')}
                </p>
              )}
              {scene.uncertainties?.map((uncertainty) => (
                <p key={uncertainty} className="mt-2 text-[11px] leading-relaxed text-amber-800">
                  Uncertain: {uncertainty}
                </p>
              ))}
              {scene.limitations.map((limitation) => (
                <p key={limitation} className="mt-2 text-[11px] leading-relaxed text-gray-500">{limitation}</p>
              ))}
            </>
          )}

          <div className="mt-4 border-t border-gray-100 pt-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#8A6D2F]">Room adjustments</p>
            <div className="mt-2 space-y-3">
              {(['width', 'length', 'height'] as const).map((key) => (
                <label key={key} className="block text-xs font-semibold capitalize text-gray-600">
                  {key} <span className="float-right font-normal">{dimensions[key].toFixed(1)} m</span>
                  <input
                    type="range"
                    min={key === 'height' ? 2.2 : 2.4}
                    max={key === 'height' ? 4.5 : 10}
                    step={0.1}
                    value={dimensions[key]}
                    onChange={(event) => updateDimension(key, Number(event.target.value))}
                    className="mt-1.5 w-full accent-[#C6A75E]"
                  />
                </label>
              ))}
              <label className="block text-xs font-semibold text-gray-600">
                Wall colour
                <input type="color" value={wallColor} onChange={(event) => setWallColor(event.target.value)} className="mt-1 h-8 w-full cursor-pointer rounded-lg border border-gray-200" />
              </label>
              <label className="block text-xs font-semibold text-gray-600">
                Wall finish
                <select value={wallMaterial} onChange={(event) => setWallMaterial(event.target.value as RoomSceneDescription['walls']['material'])} className="mt-1 w-full rounded-lg border border-gray-200 px-2.5 py-2 text-xs">
                  <option value="paint">Paint</option>
                  <option value="plaster">Plaster</option>
                  <option value="wood">Wood panels</option>
                  <option value="wallpaper">Wallpaper</option>
                  <option value="stone">Stone</option>
                </select>
              </label>
              <label className="block text-xs font-semibold text-gray-600">
                Floor finish
                <select value={floor.material} onChange={(event) => setFloor((current) => ({ ...current, material: event.target.value as RoomSceneDescription['floor']['material'] }))} className="mt-1 w-full rounded-lg border border-gray-200 px-2.5 py-2 text-xs">
                  <option value="wood">Wood</option>
                  <option value="tile">Tile</option>
                  <option value="carpet">Carpet</option>
                  <option value="concrete">Concrete</option>
                  <option value="stone">Stone</option>
                </select>
                <input type="color" aria-label="Floor colour" value={floor.color} onChange={(event) => setFloor((current) => ({ ...current, color: event.target.value }))} className="mt-1.5 h-8 w-full cursor-pointer rounded-lg border border-gray-200" />
              </label>
              <button onClick={resetRoom} className="w-full rounded-xl border-2 border-[#C6A75E] py-2 text-xs font-bold text-[#8A6D2F]">Reset scene</button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
