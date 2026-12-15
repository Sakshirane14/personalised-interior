export type RoomType = 'living' | 'bedroom' | 'kitchen' | 'office' | 'dining' | 'study' | 'bathroom';

export type FurnitureType =
  | 'bed'
  | 'sofa'
  | 'chair'
  | 'coffee-table'
  | 'dining-table'
  | 'wardrobe'
  | 'desk'
  | 'side-table'
  | 'cabinet'
  | 'plant'
  | 'lamp'
  | 'rug'
  | 'pendant-light'
  | 'ceiling-fan'
  | 'table-lamp'
  | 'art'
  | 'mirror'
  | 'vase';

export type FurnitureMaterial =
  | 'wood'
  | 'fabric'
  | 'leather'
  | 'metal'
  | 'glass'
  | 'ceramic'
  | 'plant'
  | 'linen'
  | 'wool';

export interface FurnitureItem {
  id: string;
  type: FurnitureType;
  position: [number, number, number];
  rotation: number;
  color: string;
  size?: [number, number, number];
  accentColor?: string;
  material?: FurnitureMaterial;
}

export interface SceneOpening {
  wall: 'back' | 'left' | 'front' | 'right';
  featureType?: 'entry_door' | 'interior_door' | 'sliding_door' | 'glass_door' | 'window' | 'large_glazed_opening' | 'open_passageway' | null;
  offset: number;
  width: number;
  height: number;
  sillHeight: number;
  color: string;
  associatedPhotoIds?: string[];
  confidence?: number;
  visibility?: 'directly_visible' | 'estimated';
}

export interface ArchitecturalFeature {
  featureType: 'wardrobe_door' | 'mirror' | 'curtain' | 'architectural_opening' | 'other';
  associatedPhotoIds: string[];
  wall?: 'back' | 'left' | 'front' | 'right' | null;
  offset?: number | null;
  width?: number | null;
  height?: number | null;
  heightAboveFloor?: number | null;
  confidence: number;
  visibility: 'directly_visible' | 'estimated';
  description: string;
}

export interface RoomSceneDescription {
  source: 'gemini' | 'sample';
  roomType: RoomType;
  style: string;
  dimensions: {
    width: number;
    length: number;
    height: number;
  };
  dimensionSource?: 'user_measured' | 'ai_estimated';
  walls: {
    color: string;
    material: 'paint' | 'plaster' | 'wood' | 'wallpaper' | 'stone';
  };
  floor: {
    color: string;
    material: 'wood' | 'tile' | 'carpet' | 'concrete' | 'stone';
  };
  furniture: Array<FurnitureItem & {
    size: [number, number, number];
    material: FurnitureMaterial;
  }>;
  openings: {
    windows: SceneOpening[];
    doors: SceneOpening[];
  };
  palette: string[];
  limitations: string[];
  architecturalFeatures?: string[];
  architecturalDetails?: ArchitecturalFeature[];
  uncertainties?: string[];
}

export interface RoomPlannerMetadata {
  roomType: RoomType;
  style: string;
  wallColor: string;
  floorMaterial: 'light-wood' | 'oak' | 'tile' | 'carpet' | 'concrete';
  dimensions: {
    width: number;
    length: number;
    height: number;
  };
  furniture: FurnitureItem[];
}
