import type { FurnitureItem, RoomPlannerMetadata, RoomType } from './types';

const makeId = (type: string, index: number) => `${type}-${index}-${Date.now()}`;

export function getRoomTemplate(
  roomType: RoomType | string,
  style: string,
  wallColor = '#E8DFD0'
): RoomPlannerMetadata {
  const normalizedRoomType: Exclude<RoomType, 'office'> =
    roomType === 'office'
      ? 'study'
      : (['living', 'bedroom', 'kitchen', 'dining', 'study', 'bathroom'] as const).includes(
          roomType as Exclude<RoomType, 'office'>
        )
        ? (roomType as Exclude<RoomType, 'office'>)
        : 'living';

  const templates: Record<Exclude<RoomType, 'office'>, FurnitureItem[]> = {
    bedroom: [
      { id: 'bed-1', type: 'bed', position: [0.5, 0, -1.1], rotation: 0, color: '#D8C6A8' },
      { id: 'side-table-1', type: 'side-table', position: [-1.25, 0, -1.1], rotation: 0, color: '#A98C64' },
      { id: 'wardrobe-1', type: 'wardrobe', position: [-1.35, 0, 0.9], rotation: 90, color: '#A68B6A' },
      { id: 'plant-1', type: 'plant', position: [1.45, 0, 1.2], rotation: 0, color: '#6D8B57' },
    ],
    living: [
      { id: 'sofa-1', type: 'sofa', position: [0, 0, -1.25], rotation: 0, color: '#C9BFAF' },
      { id: 'coffee-table-1', type: 'coffee-table', position: [0, 0, 0], rotation: 0, color: '#9A7B55' },
      { id: 'chair-1', type: 'chair', position: [1.35, 0, 0.55], rotation: -90, color: '#B79A78' },
      { id: 'plant-1', type: 'plant', position: [-1.55, 0, -1.35], rotation: 0, color: '#6D8B57' },
    ],
    dining: [
      { id: 'dining-table-1', type: 'dining-table', position: [0, 0, 0], rotation: 0, color: '#9A7B55' },
      { id: 'chair-1', type: 'chair', position: [-1.25, 0, 0], rotation: 90, color: '#B79A78' },
      { id: 'chair-2', type: 'chair', position: [1.25, 0, 0], rotation: -90, color: '#B79A78' },
      { id: 'cabinet-1', type: 'cabinet', position: [0, 0, -1.55], rotation: 0, color: '#A68B6A' },
    ],
    kitchen: [
      { id: 'cabinet-1', type: 'cabinet', position: [-1.45, 0, -0.8], rotation: 90, color: '#A9A28F' },
      { id: 'cabinet-2', type: 'cabinet', position: [1.45, 0, -0.8], rotation: -90, color: '#A9A28F' },
      { id: 'dining-table-1', type: 'dining-table', position: [0, 0, 0.8], rotation: 0, color: '#C19A6B' },
      { id: 'chair-1', type: 'chair', position: [0, 0, 1.55], rotation: 180, color: '#D1C3AF' },
    ],
    study: [
      { id: 'desk-1', type: 'desk', position: [0, 0, -1.25], rotation: 0, color: '#9A7B55' },
      { id: 'chair-1', type: 'chair', position: [0, 0, -0.35], rotation: 180, color: '#8D9A80' },
      { id: 'cabinet-1', type: 'cabinet', position: [-1.5, 0, -0.7], rotation: 90, color: '#A68B6A' },
      { id: 'lamp-1', type: 'lamp', position: [1.45, 0, 1.25], rotation: 0, color: '#C6A75E' },
    ],
    bathroom: [
      { id: 'cabinet-1', type: 'cabinet', position: [-1.35, 0, -1.35], rotation: 0, color: '#D4D0C5' },
      { id: 'plant-1', type: 'plant', position: [1.45, 0, 1.25], rotation: 0, color: '#6D8B57' },
      { id: 'chair-1', type: 'chair', position: [0.8, 0, 0.8], rotation: 0, color: '#B79A78' },
    ],
  };

  const room = templates[normalizedRoomType] ? normalizedRoomType : 'living';
  return {
    roomType: room,
    style,
    wallColor,
    floorMaterial: style.toLowerCase().includes('industrial') ? 'concrete' : 'light-wood',
    dimensions: room === 'kitchen' || room === 'bathroom'
      ? { width: 3.2, length: 3.2, height: 2.8 }
      : { width: 4.2, length: 4.8, height: 2.8 },
    furniture: templates[room].map((item, index) => ({
      ...item,
      id: makeId(item.type, index),
    })),
  };
}
