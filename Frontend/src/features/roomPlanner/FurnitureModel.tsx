'use client';

import { RoundedBox } from '@react-three/drei';
import type { ThreeEvent } from '@react-three/fiber';
import type { FurnitureItem, FurnitureMaterial, FurnitureType } from './types';

interface Props {
  item: FurnitureItem;
  roomHeight: number;
  selected: boolean;
  onSelect: (id: string) => void;
}

const defaultSizes: Record<FurnitureType, [number, number, number]> = {
  bed: [1.7, 0.75, 2],
  sofa: [2.1, 0.9, 0.9],
  chair: [0.65, 0.95, 0.65],
  'coffee-table': [1.1, 0.48, 0.65],
  'dining-table': [1.8, 0.78, 1],
  wardrobe: [1.2, 2.1, 0.6],
  desk: [1.4, 0.75, 0.7],
  'side-table': [0.52, 0.58, 0.48],
  cabinet: [1, 1.1, 0.5],
  plant: [0.45, 1.25, 0.45],
  lamp: [0.36, 1.4, 0.36],
  rug: [2.2, 0.04, 2.6],
  'pendant-light': [0.34, 2.2, 0.34],
  'ceiling-fan': [1.3, 0.18, 1.3],
  'table-lamp': [0.35, 0.55, 0.35],
  art: [0.9, 0.6, 0.06],
  mirror: [0.7, 1.1, 0.08],
  vase: [0.3, 0.5, 0.3],
};

function Part({
  position,
  size,
  color,
  material = 'wood',
  radius = 0.055,
}: {
  position: [number, number, number];
  size: [number, number, number];
  color: string;
  material?: FurnitureMaterial;
  radius?: number;
}) {
  const clampedRadius = Math.max(0.005, Math.min(radius, ...size.map((value) => value / 2 - 0.002)));
  return (
    <RoundedBox
      position={position}
      args={size}
      radius={clampedRadius}
      smoothness={3}
      castShadow
      receiveShadow
    >
      <meshStandardMaterial
        color={color}
        roughness={material === 'wood' ? 0.48 : material === 'metal' ? 0.35 : material === 'glass' ? 0.2 : 0.88}
        metalness={material === 'metal' ? 0.48 : 0}
      />
    </RoundedBox>
  );
}

function FurnitureGeometry({ item, roomHeight }: { item: FurnitureItem; roomHeight: number }) {
  const [width, height, depth] = item.size ?? defaultSizes[item.type];
  const color = item.color;
  const accent = item.accentColor ?? '#F1EBDD';
  const wood = item.material === 'wood' ? color : '#8B6848';

  switch (item.type) {
    case 'bed':
      return (
        <>
          <Part position={[0, 0.19, 0]} size={[width, 0.26, depth]} color={wood} radius={0.06} />
          <Part position={[0, 0.39, 0.02]} size={[width * 0.94, 0.34, depth * 0.9]} color="#F1EBDD" material="fabric" radius={0.12} />
          <Part position={[0, 0.58, 0.23]} size={[width * 0.92, 0.12, depth * 0.56]} color={color} material="fabric" radius={0.12} />
          <Part position={[0, 0.65, depth * 0.18]} size={[width * 0.92, 0.08, depth * 0.12]} color={accent} material="linen" radius={0.06} />
          <Part position={[0, 0.72, -depth * 0.43]} size={[width * 1.02, height * 0.78, 0.13]} color={wood} radius={0.045} />
          <Part position={[-width * 0.22, 0.59, -depth * 0.3]} size={[width * 0.38, 0.15, depth * 0.17]} color="#FBF8F1" material="linen" radius={0.09} />
          <Part position={[width * 0.22, 0.59, -depth * 0.3]} size={[width * 0.38, 0.15, depth * 0.17]} color="#FBF8F1" material="linen" radius={0.09} />
          {[-1, 1].flatMap((x) => [-1, 1].map((z) => (
            <Part
              key={`bed-leg-${x}-${z}`}
              position={[x * width * 0.42, 0.055, z * depth * 0.42]}
              size={[0.09, 0.13, 0.09]}
              color={wood}
              radius={0.025}
            />
          )))}
        </>
      );
    case 'sofa':
      return (
        <>
          <Part position={[0, 0.34, 0]} size={[width * 0.9, 0.35, depth * 0.82]} color={wood} radius={0.1} />
          {[-0.23, 0.23].map((x) => (
            <Part key={`sofa-seat-${x}`} position={[x * width, 0.55, depth * 0.04]} size={[width * 0.42, 0.23, depth * 0.7]} color={color} material="fabric" radius={0.12} />
          ))}
          <Part position={[0, 0.75, -depth * 0.34]} size={[width * 0.84, height * 0.48, depth * 0.2]} color={color} material="fabric" radius={0.13} />
          {[-1, 1].map((x) => (
            <Part key={`sofa-arm-${x}`} position={[x * width * 0.46, 0.55, 0]} size={[width * 0.12, height * 0.55, depth * 0.86]} color={color} material="fabric" radius={0.12} />
          ))}
          {[-0.45, 0.45].map((x) => (
            <Part key={`sofa-cushion-${x}`} position={[x * width, 0.78, -depth * 0.18]} size={[width * 0.25, 0.3, depth * 0.14]} color={accent} material="fabric" radius={0.11} />
          ))}
          {[-1, 1].flatMap((x) => [-1, 1].map((z) => (
            <Part key={`sofa-leg-${x}-${z}`} position={[x * width * 0.38, 0.12, z * depth * 0.34]} size={[0.08, 0.24, 0.08]} color={wood} radius={0.02} />
          )))}
        </>
      );
    case 'wardrobe':
    case 'cabinet':
      return (
        <>
          <Part position={[0, height / 2, 0]} size={[width, height, depth]} color={color} radius={0.045} />
          {[-0.25, 0.25].map((x) => (
            <group key={`wardrobe-door-${x}`}>
              <Part position={[x * width, height * 0.52, depth / 2 + 0.012]} size={[width * 0.47, height * 0.91, 0.025]} color={color} radius={0.02} />
              <Part position={[x * width + (x < 0 ? width * 0.16 : -width * 0.16), height * 0.52, depth / 2 + 0.04]} size={[0.035, height * 0.64, 0.035]} color={accent} material="metal" radius={0.014} />
            </group>
          ))}
          <Part position={[0, height * 0.18, depth / 2 + 0.025]} size={[width * 0.94, 0.035, 0.025]} color={accent} radius={0.01} />
        </>
      );
    case 'dining-table':
    case 'desk':
    case 'coffee-table':
    case 'side-table': {
      const topHeight = Math.max(0.035, height * 0.14);
      return (
        <>
          <Part position={[0, height - topHeight / 2, 0]} size={[width, topHeight, depth]} color={color} radius={0.045} />
          {[-1, 1].flatMap((x) => [-1, 1].map((z) => (
            <Part
              key={`table-leg-${x}-${z}`}
              position={[x * width * 0.39, (height - topHeight) / 2, z * depth * 0.38]}
              size={[Math.min(0.09, width * 0.08), height - topHeight, Math.min(0.09, depth * 0.08)]}
              color={wood}
              radius={0.025}
            />
          )))}
          {item.type === 'side-table' && (
            <Part position={[0, height * 0.42, 0]} size={[width * 0.86, 0.025, depth * 0.84]} color={accent} radius={0.01} />
          )}
        </>
      );
    }
    case 'chair':
      return (
        <>
          <Part position={[0, height * 0.48, depth * 0.1]} size={[width * 0.88, 0.14, depth * 0.86]} color={color} material="fabric" radius={0.09} />
          <Part position={[0, height * 0.76, -depth * 0.34]} size={[width * 0.88, height * 0.42, 0.12]} color={wood} radius={0.05} />
          <Part position={[0, height * 0.76, -depth * 0.27]} size={[width * 0.68, height * 0.31, 0.07]} color={accent} material="fabric" radius={0.06} />
          {[-1, 1].flatMap((x) => [-1, 1].map((z) => (
            <Part key={`chair-leg-${x}-${z}`} position={[x * width * 0.34, height * 0.23, z * depth * 0.31]} size={[0.055, height * 0.46, 0.055]} color={wood} radius={0.018} />
          )))}
        </>
      );
    case 'plant':
      return (
        <>
          <mesh position={[0, 0.23, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[width * 0.36, width * 0.28, 0.46, 20]} />
            <meshStandardMaterial color="#A57652" roughness={0.72} />
          </mesh>
          <mesh position={[0, 0.47, 0]} castShadow>
            <cylinderGeometry args={[width * 0.3, width * 0.3, 0.035, 20]} />
            <meshStandardMaterial color="#40382E" />
          </mesh>
          {[0, 1, 2, 3, 4].map((index) => {
            const angle = (index / 5) * Math.PI * 2;
            return (
              <mesh
                key={`leaf-${index}`}
                position={[Math.cos(angle) * width * 0.22, height * (0.58 + (index % 2) * 0.1), Math.sin(angle) * depth * 0.22]}
                rotation={[0.24 * Math.sin(angle), angle, -0.3 * Math.cos(angle)]}
                scale={[width * 0.32, height * 0.2, width * 0.13]}
                castShadow
              >
                <sphereGeometry args={[1, 16, 12]} />
                <meshStandardMaterial color={color} roughness={0.75} />
              </mesh>
            );
          })}
        </>
      );
    case 'lamp':
    case 'table-lamp':
      return (
        <>
          <Part position={[0, 0.06, 0]} size={[width * 0.8, 0.12, depth * 0.8]} color={wood} material="metal" radius={0.045} />
          <mesh position={[0, height * 0.52, 0]} castShadow>
            <cylinderGeometry args={[0.025, 0.045, height * 0.78, 16]} />
            <meshStandardMaterial color={wood} metalness={0.35} roughness={0.4} />
          </mesh>
          <mesh position={[0, height * 0.84, 0]} castShadow>
            <coneGeometry args={[width * 0.48, height * 0.31, 24, 1, true]} />
            <meshStandardMaterial color={color} side={2} roughness={0.76} />
          </mesh>
          <pointLight position={[0, height * 0.76, 0]} color="#FFD79A" intensity={0.65} distance={2.2} />
        </>
      );
    case 'pendant-light':
      return (
        <>
          <mesh position={[0, height * 0.52, 0]} castShadow>
            <cylinderGeometry args={[0.012, 0.012, height * 0.78, 10]} />
            <meshStandardMaterial color="#594C3C" metalness={0.25} />
          </mesh>
          <mesh position={[0, height * 0.13, 0]} castShadow>
            <cylinderGeometry args={[width * 0.08, width * 0.47, height * 0.22, 24, 1, true]} />
            <meshStandardMaterial color={color} side={2} metalness={0.35} roughness={0.36} />
          </mesh>
          <mesh position={[0, height * 0.02, 0]}>
            <sphereGeometry args={[width * 0.17, 16, 12]} />
            <meshStandardMaterial color="#FFE2A8" emissive="#F5B95F" emissiveIntensity={0.72} />
          </mesh>
          <pointLight position={[0, height * 0.08, 0]} color="#FFD99C" intensity={0.8} distance={3.5} />
        </>
      );
    case 'ceiling-fan': {
      const fanY = roomHeight - height / 2;
      return (
        <>
          <mesh position={[0, fanY - 0.06, 0]} castShadow>
            <cylinderGeometry args={[0.045, 0.075, 0.12, 16]} />
            <meshStandardMaterial color={wood} metalness={0.25} roughness={0.42} />
          </mesh>
          <mesh position={[0, fanY, 0]} castShadow>
            <sphereGeometry args={[0.12, 16, 12]} />
            <meshStandardMaterial color={accent} metalness={0.2} roughness={0.4} />
          </mesh>
          {[0, 1, 2, 3].map((blade) => (
            <group key={`fan-blade-${blade}`} rotation={[0, (blade * Math.PI) / 2, 0]}>
              <Part
                position={[0, fanY, depth * 0.31]}
                size={[width * 0.16, 0.035, depth * 0.48]}
                color={color}
                radius={0.025}
              />
            </group>
          ))}
          <pointLight position={[0, fanY - 0.12, 0]} color="#FFE7B7" intensity={0.22} distance={2.2} />
        </>
      );
    }
    case 'rug':
      return (
        <>
          <Part position={[0, height / 2, 0]} size={[width, height, depth]} color={color} material="fabric" radius={0.11} />
          <Part position={[0, height + 0.002, 0]} size={[width * 0.92, 0.006, depth * 0.92]} color={accent} material="wool" radius={0.08} />
          {[-0.36, 0.36].map((x) => (
            <Part key={`rug-line-${x}`} position={[x * width, height + 0.008, 0]} size={[0.018, 0.008, depth * 0.82]} color="#A88D6D" material="wool" radius={0.004} />
          ))}
        </>
      );
    case 'art':
    case 'mirror':
      return (
        <>
          <Part position={[0, 0, -0.025]} size={[width, height, depth]} color={wood} radius={0.035} />
          <Part
            position={[0, 0, depth / 2 + 0.005]}
            size={[width * 0.86, height * 0.86, 0.012]}
            color={item.type === 'mirror' ? '#AFC4C2' : accent}
            material={item.type === 'mirror' ? 'glass' : 'fabric'}
            radius={0.01}
          />
          {item.type === 'art' && (
            <mesh position={[0, 0, depth / 2 + 0.018]} rotation={[0, 0, -0.3]}>
              <torusGeometry args={[width * 0.17, 0.018, 8, 24]} />
              <meshStandardMaterial color={color} />
            </mesh>
          )}
        </>
      );
    case 'vase':
      return (
        <>
          <mesh position={[0, height * 0.34, 0]} scale={[width * 0.42, height * 0.34, width * 0.42]} castShadow>
            <sphereGeometry args={[1, 24, 18]} />
            <meshStandardMaterial color={color} roughness={0.28} metalness={0.08} />
          </mesh>
          <mesh position={[0, height * 0.76, 0]} castShadow>
            <cylinderGeometry args={[width * 0.14, width * 0.19, height * 0.2, 20]} />
            <meshStandardMaterial color={color} roughness={0.28} metalness={0.08} />
          </mesh>
        </>
      );
  }
}

export function FurnitureModel({ item, roomHeight, selected, onSelect }: Props) {
  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    onSelect(item.id);
  };
  const size = item.size ?? defaultSizes[item.type];
  const selectionRadius = Math.max(size[0], size[2]) * 0.62;

  return (
    <group
      position={item.position}
      rotation={[0, (item.rotation * Math.PI) / 180, 0]}
      onClick={handleClick}
    >
      {selected && (
        <mesh position={[0, 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[selectionRadius * 0.94, selectionRadius, 40]} />
          <meshBasicMaterial color="#C6A75E" transparent opacity={0.85} />
        </mesh>
      )}
      <FurnitureGeometry item={item} roomHeight={roomHeight} />
    </group>
  );
}
