/**
 * Enterprise API Service Layer
 * AntarAalay.ai - API Integration with Error Handling
 */

import axios, { AxiosError, type AxiosInstance } from 'axios';
import type { RoomSceneDescription } from '../features/roomPlanner/types';

const API_BASE_URL = typeof window !== 'undefined'
  && ['localhost', '127.0.0.1'].includes(window.location.hostname)
  ? 'http://127.0.0.1:8000'
  : process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

// Create axios instance with default config
const apiClient: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 60000, // Increased to 60 seconds for Flux AI generation
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor - add auth token
apiClient.interceptors.request.use(
  (config) => {
    if (typeof window !== 'undefined') {
      const token = window.localStorage.getItem('auth_token');
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor - handle errors
apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    if (error.response?.status === 401) {
      // Token expired or invalid
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem('auth_token');
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

// Types
export interface UploadResponse {
  room_id: string;
  message: string;
  direction?: string | null;
  heading_degrees?: number | null;
  images: {
    north: string;
    south: string;
    east: string;
    west: string;
  };
}

export interface GenerateRequest {
  room_id: string;
  style: string;
  room_type?: string;
  room_location?: 'north' | 'northeast' | 'east' | 'southeast' | 'south' | 'southwest' | 'west' | 'northwest';
  budget?: number;
  wall_color?: string;
  flooring_material?: string;
  color_scheme?: string;
  custom_prompt?: string;
  generate_additional_angles?: boolean;
}

export interface GenerateResponse {
  design_id: string;
  status: string;
  message: string;
}

export interface DesignPerspectiveImage {
  id: string;
  room_photo_id: string;
  source_image_url: string;
  image_url: string | null;
  view_label: string | null;
  sort_order: number;
  status: 'queued' | 'running' | 'completed' | 'failed';
  error_message: string | null;
}

export interface ImageVastuFinding {
  guideline: string;
  assessment: 'aligned' | 'concern' | 'unknown';
  evidence: string;
  confidence: number;
}

export interface ImageVastuAnalysis {
  image_index: number;
  status: 'analyzed' | 'insufficient_evidence' | 'not_configured' | 'failed';
  score: number | null;
  confidence: number | null;
  summary: string;
  findings: ImageVastuFinding[];
  limitations: string[];
  error_message?: string | null;
  room_type?: string | null;
  camera_direction?: string | null;
  room_location?: string | null;
  model?: string | null;
}

export interface Design {
  id: string;
  room_id: string;
  user_id: string;
  style: string;
  budget?: number;
  wall_color?: string;
  flooring_material?: string;
  image_1_url?: string;
  image_2_url?: string;
  image_3_url?: string;
  estimated_cost?: number;
  budget_match_percentage?: number;
  vastu_score?: number | null;
  vastu_suggestions?: string[];
  vastu_warnings?: string[];
  image_vastu_analyses?: ImageVastuAnalysis[];
  status: string;
  created_at: string;
}

export interface DashboardStats {
  totalDesigns: number;
  thisMonth: number;
  avgGenerationTime: number;
  favoriteStyle: string;
}

export interface DashboardResponse {
  status: string;
  stats: DashboardStats;
  recentDesigns: Design[];
}

export interface VastuAnalyzeRequest {
  direction: string;
  room_type: string;
}

export interface VastuAnalyzeResponse {
  vastu_score: number;
  suggestions: string[];
  warnings: string[];
  direction_rating: string;
  element_balance?: {
    dominant_element: string;
  };
}

export interface FloorPlanVastuFinding {
  area: string;
  assessment: 'aligned' | 'concern' | 'unknown';
  reason: string;
  confidence: number;
}

export interface FloorPlanRecommendation {
  title: string;
  current_layout: string;
  recommended_layout: string;
  priority: 'high' | 'medium' | 'low';
  expected_score_improvement: number | null;
}

export interface FloorPlanVastuAnalysis {
  status: 'analyzed' | 'insufficient_evidence' | 'not_configured' | 'failed';
  score: number | null;
  confidence: number | null;
  summary: string;
  findings: FloorPlanVastuFinding[];
  suggestions: string[];
  recommendations: FloorPlanRecommendation[];
  limitations: string[];
  orientation?: 'top' | 'right' | 'bottom' | 'left' | null;
  model: string;
  error_message?: string | null;
}

export interface FloorPlanComparison {
  status: 'analyzed' | 'insufficient_evidence';
  plan_a: FloorPlanVastuAnalysis;
  plan_b: FloorPlanVastuAnalysis;
  preferred_plan: 'plan_a' | 'plan_b' | 'tie' | null;
  comparison_summary: string;
  decision_reason: string;
  differences: string[];
}

export interface FloorPlanChatResponse {
  answer: string;
  cited_areas: string[];
  limitations: string[];
  model: string;
}

export interface PlanChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface FloorPlanRedesignResponse {
  image_url: string;
  applied_recommendations: string[];
  edits: Array<{ label: string; change: string }>;
  disclaimer: string;
}

export interface FloorPlan3DConceptResponse {
  image_url: string;
  style: string;
  color_palette: string;
  disclaimer: string;
}

export interface FloorPlanRoom {
  name: string;
  furnishing: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FloorPlanRoomsResponse {
  rooms: FloorPlanRoom[];
  disclaimer: string;
}

export interface FloorPlanRoomConceptResponse {
  image_url: string;
  room_name: string;
  furnishing: string;
  disclaimer: string;
}

export interface UploadOrientationMetadata {
  heading_degrees: number;
  compass_confirmed?: boolean;
}

export interface UploadedRoom {
  room_id: string;
  image_url?: string;
  images: Partial<Record<'north' | 'northeast' | 'east' | 'southeast' | 'south' | 'southwest' | 'west' | 'northwest', string>>;
  direction?: string | null;
  heading_degrees?: number | null;
  photos?: UploadedRoomPhoto[];
  dimensions?: RoomMeasurements;
}

export interface UploadedRoomPhoto {
  id: string;
  image_url: string;
  view_label?: string | null;
  is_primary: boolean;
  sort_order: number;
  capture_timestamp?: string | null;
  heading_degrees?: number | null;
  direction?: string | null;
  direction_source?: 'automatic_compass' | 'image_metadata' | 'manual' | 'unavailable';
  heading_reference?: 'magnetic_north' | 'true_north' | 'unknown';
  accuracy_degrees?: number | null;
  is_reliable?: boolean;
}

export interface PhotoDirectionMetadata {
  capture_timestamp: string | null;
  heading_degrees: number | null;
  direction: string | null;
  direction_source: 'automatic_compass' | 'image_metadata' | 'manual' | 'unavailable';
  heading_reference: 'magnetic_north' | 'true_north' | 'unknown';
  accuracy_degrees: number | null;
  is_reliable: boolean;
}

export interface RoomMeasurements {
  width: number | null;
  length: number | null;
  height: number | null;
}

export interface SingleRoomUploadResponse {
  room_id: string;
  image_url: string;
  direction: string;
  heading_degrees?: number | null;
  status: string;
}

export interface MultiAngleRoomUploadResponse extends SingleRoomUploadResponse {
  images: UploadedRoom['images'];
  photos: UploadedRoomPhoto[];
  dimensions: RoomMeasurements;
}

// Upload Service
export const uploadService = {
  async uploadSingleRoomPhoto(
    image: File,
    direction: string,
    orientation?: UploadOrientationMetadata
  ): Promise<SingleRoomUploadResponse> {
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(image.type)) {
      throw new Error('Room photo must be JPEG, PNG, or WebP format.');
    }
    if (image.size > 10 * 1024 * 1024) {
      throw new Error('Room photo must be smaller than 10MB.');
    }

    const formData = new FormData();
    formData.append('image', image);
    formData.append('direction', direction);
    if (orientation) {
      formData.append('heading_degrees', String(orientation.heading_degrees));
      formData.append('compass_confirmed', String(orientation.compass_confirmed ?? false));
    }
    try {
      const response = await apiClient.post<SingleRoomUploadResponse>(
        '/api/room/upload-single',
        formData,
        { headers: { 'Content-Type': 'multipart/form-data' } }
      );
      return response.data;
    } catch (error: unknown) {
      const axiosError = axios.isAxiosError<{ detail?: string }>(error) ? error : undefined;
      if (axiosError?.response?.data?.detail) {
        throw new Error(axiosError.response.data.detail);
      }
      throw new Error(error instanceof Error ? error.message : 'Room photo upload failed.');
    }
  },

  async uploadMultiAngleRoomPhotos(
    photos: { id: string; file: File; label?: string; direction: PhotoDirectionMetadata }[],
    primaryIndex: number,
    direction?: string,
    dimensions?: { width: number; length: number; height: number },
    orientation?: UploadOrientationMetadata
  ): Promise<MultiAngleRoomUploadResponse> {
    if (photos.length < 1 || photos.length > 4) {
      throw new Error('Choose between one and four photos of the same room.');
    }
    if (!Number.isInteger(primaryIndex) || primaryIndex < 0 || primaryIndex >= photos.length) {
      throw new Error('Select one of the uploaded photos as the primary image.');
    }
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    for (const { file } of photos) {
      if (!allowedTypes.includes(file.type)) {
        throw new Error('Room photos must be JPEG, PNG, or WebP format.');
      }
      if (file.size > 10 * 1024 * 1024) {
        throw new Error('Each room photo must be smaller than 10MB.');
      }
    }

    const formData = new FormData();
    photos.forEach(({ file }) => formData.append('images', file));
    formData.append('labels', JSON.stringify(photos.map(({ label }) => label || null)));
    formData.append('photo_metadata', JSON.stringify(photos.map(({ id, direction: metadata }) => ({
      image_id: id,
      ...metadata,
    }))));
    formData.append('primary_index', String(primaryIndex));
    if (direction) formData.append('direction', direction);
    if (dimensions) {
      formData.append('width', String(dimensions.width));
      formData.append('length', String(dimensions.length));
      formData.append('height', String(dimensions.height));
    }
    if (orientation) {
      formData.append('heading_degrees', String(orientation.heading_degrees));
      formData.append('compass_confirmed', String(orientation.compass_confirmed ?? false));
    }
    try {
      const response = await apiClient.post<MultiAngleRoomUploadResponse>(
        '/api/room/upload-multi-angle',
        formData,
        { headers: { 'Content-Type': 'multipart/form-data' } }
      );
      return response.data;
    } catch (error: unknown) {
      const axiosError = axios.isAxiosError<{ detail?: string }>(error) ? error : undefined;
      if (axiosError?.response?.data?.detail) {
        throw new Error(axiosError.response.data.detail);
      }
      throw new Error(error instanceof Error ? error.message : 'Room photo upload failed.');
    }
  },

  async uploadRoomImages(
    files: {
      north: File;
      south: File;
      east: File;
      west: File;
    },
    onProgress?: (progress: number) => void,
    orientation?: UploadOrientationMetadata
  ): Promise<UploadResponse> {
    // Validate files
    const requiredFiles = ['north', 'south', 'east', 'west'] as const;
    for (const direction of requiredFiles) {
      const file = files[direction];
      if (!file) {
        throw new Error(`${direction} image is required`);
      }
      
      // Check file type
      const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
      if (!allowedTypes.includes(file.type)) {
        throw new Error(`${direction} image must be JPEG, PNG, or WebP format`);
      }
      
      // Check file size (10MB limit)
      const maxSize = 10 * 1024 * 1024; // 10MB
      if (file.size > maxSize) {
        throw new Error(`${direction} image must be smaller than 10MB`);
      }
    }

    const formData = new FormData();
    formData.append('north', files.north);
    formData.append('south', files.south);
    formData.append('east', files.east);
    formData.append('west', files.west);

    if (orientation) {
      formData.append('heading_degrees', String(orientation.heading_degrees));
      if (typeof orientation.compass_confirmed !== 'undefined') {
        formData.append('compass_confirmed', String(orientation.compass_confirmed));
      }
    }

    const postUpload = async (data: FormData) => {
      return apiClient.post<UploadResponse>('/api/room/upload', data, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
        onUploadProgress: (progressEvent) => {
          if (onProgress && progressEvent.total) {
            const progress = Math.round((progressEvent.loaded * 100) / progressEvent.total);
            onProgress(progress);
          }
        },
      });
    };

    try {
      const response = await postUpload(formData);
      return response.data;
    } catch (error: unknown) {
      const axiosError = axios.isAxiosError<{ detail?: string }>(error) ? error : undefined;

      // Enhanced error handling
      if (axiosError?.response?.data?.detail) {
        throw new Error(axiosError.response.data.detail);
      } else if (axiosError?.response?.status === 413) {
        throw new Error('Files are too large. Please ensure each image is under 10MB.');
      } else if (axiosError?.response?.status === 400) {
        throw new Error('Invalid file format. Please use JPEG, PNG, or WebP images.');
      } else if (axiosError?.response?.status === 401) {
        throw new Error('Please log in to upload images.');
      } else {
        throw new Error(error instanceof Error ? error.message : 'Upload failed. Please try again.');
      }
    }
  },

  async getRoom(roomId: string): Promise<UploadedRoom> {
    const response = await apiClient.get<UploadedRoom>(`/api/room/${roomId}`);
    return response.data;
  },
};

// Design Service
export const designService = {
  async generateDesign(request: GenerateRequest): Promise<GenerateResponse> {
    try {
      const response = await apiClient.post<GenerateResponse>(
        '/api/design/generate',
        request,
        { timeout: 300000 }
      );
      return response.data;
    } catch (error: unknown) {
      const axiosError = axios.isAxiosError<{ detail?: string }>(error) ? error : undefined;
      if (axiosError?.response?.data?.detail) {
        throw new Error(axiosError.response.data.detail);
      }
      throw new Error(error instanceof Error ? error.message : 'AI design generation failed.');
    }
  },

  async regenerateDesign(
    designId: string,
    customizations: Partial<GenerateRequest>
  ): Promise<GenerateResponse> {
    const response = await apiClient.post<GenerateResponse>(
      `/api/design/${designId}/regenerate`,
      customizations
    );
    return response.data;
  },

  async getUserDesigns(): Promise<Design[]> {
    const response = await apiClient.get<{ designs: Design[] }>('/api/design/user');
    return response.data.designs;
  },

  async getDesignById(id: string): Promise<Design> {
    const response = await apiClient.get<Design>(`/api/design/${id}`);
    return response.data;
  },

  async getAdditionalPerspectives(designId: string): Promise<DesignPerspectiveImage[]> {
    const response = await apiClient.get<{ perspectives: DesignPerspectiveImage[] }>(
      `/api/design/${designId}/additional-perspectives`
    );
    return response.data.perspectives;
  },

  async retryAdditionalPerspective(
    designId: string,
    roomPhotoId: string
  ): Promise<DesignPerspectiveImage> {
    const response = await apiClient.post<DesignPerspectiveImage>(
      `/api/design/${designId}/additional-perspectives/${roomPhotoId}/retry`
    );
    return response.data;
  },
};

export const roomPlannerService = {
  async analyzeDesignImage(
    designId: string,
    imageIndex: number
  ): Promise<RoomSceneDescription> {
    try {
      const response = await apiClient.post<RoomSceneDescription>(
        `/api/design/${designId}/scene-analysis`,
        { image_index: imageIndex },
        { timeout: 65000 }
      );
      return response.data;
    } catch (error: unknown) {
      const axiosError = axios.isAxiosError<{ detail?: string }>(error) ? error : undefined;
      if (axiosError?.response?.data?.detail) {
        throw new Error(axiosError.response.data.detail);
      }
      throw new Error(error instanceof Error ? error.message : 'Could not analyze the selected design image.');
    }
  },
};

// Dashboard Service
// Debug function to test authentication and database
export interface DashboardDebugResponse {
  status: string;
  user?: {
    user_id?: string;
    user_email?: string;
  };
  database?: {
    user_designs_count?: number;
    total_designs_in_db?: number;
  };
}

export const debugDashboard = async (): Promise<DashboardDebugResponse> => {
  try {
    const response = await apiClient.get<DashboardDebugResponse>('/api/dashboard/debug');
    return response.data;
  } catch (error) {
    console.error('Debug dashboard failed:', error);
    throw error;
  }
};

export const dashboardService = {
  async getStats(): Promise<DashboardResponse> {
    try {
      const response = await apiClient.get<DashboardResponse>('/api/dashboard/stats');
      return response.data;
    } catch (error) {
      console.warn('Dashboard API failed, using fallback data:', error);
      // Return fallback data when backend is down
      return {
        status: 'success',
        stats: {
          totalDesigns: 0,
          thisMonth: 0,
          avgGenerationTime: 0,
          favoriteStyle: 'Modern'
        },
        recentDesigns: []
      };
    }
  },
};

// Vastu Service
const validateFloorPlanImage = (image: File) => {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(image.type)) {
    throw new Error('Choose a JPEG, PNG, or WebP floor plan.');
  }
  if (image.size > 10 * 1024 * 1024) {
    throw new Error('Floor plans must be 10MB or smaller.');
  }
};

export const vastuService = {
  async analyzeVastu(request: VastuAnalyzeRequest): Promise<VastuAnalyzeResponse> {
    const response = await apiClient.post<VastuAnalyzeResponse>('/api/vastu/analyze', request);
    return response.data;
  },

  async analyzeFloorPlan(
    image: File,
    northAt?: 'top' | 'right' | 'bottom' | 'left',
    planType: 'floor_plan' | 'site_plan' = 'floor_plan'
  ): Promise<FloorPlanVastuAnalysis> {
    validateFloorPlanImage(image);
    const formData = new FormData();
    formData.append('image', image);
    if (northAt) formData.append('north_at', northAt);
    formData.append('plan_type', planType);
    try {
      const response = await apiClient.post<FloorPlanVastuAnalysis>(
        '/api/vastu/floor-plan/analyze',
        formData,
        { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 65000 }
      );
      return response.data;
    } catch (error: unknown) {
      const axiosError = axios.isAxiosError<{ detail?: string }>(error) ? error : undefined;
      if (axiosError?.response?.data?.detail) {
        throw new Error(axiosError.response.data.detail);
      }
      throw new Error(error instanceof Error ? error.message : 'Floor-plan analysis failed.');
    }
  },

  async compareFloorPlans(
    planA: File,
    planB: File,
    northAt?: 'top' | 'right' | 'bottom' | 'left',
    planType: 'floor_plan' | 'site_plan' = 'floor_plan'
  ): Promise<FloorPlanComparison> {
    validateFloorPlanImage(planA);
    validateFloorPlanImage(planB);
    const formData = new FormData();
    formData.append('plan_a', planA);
    formData.append('plan_b', planB);
    if (northAt) formData.append('north_at', northAt);
    formData.append('plan_type', planType);
    try {
      const response = await apiClient.post<FloorPlanComparison>(
        '/api/vastu/floor-plan/compare',
        formData,
        { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 75000 }
      );
      return response.data;
    } catch (error: unknown) {
      const axiosError = axios.isAxiosError<{ detail?: string }>(error) ? error : undefined;
      if (axiosError?.response?.data?.detail) {
        throw new Error(axiosError.response.data.detail);
      }
      throw new Error(error instanceof Error ? error.message : 'Plan comparison failed.');
    }
  },

  async chatWithFloorPlan(
    image: File,
    question: string,
    northAt?: 'top' | 'right' | 'bottom' | 'left',
    planType: 'floor_plan' | 'site_plan' = 'floor_plan',
    history: PlanChatMessage[] = []
  ): Promise<FloorPlanChatResponse> {
    validateFloorPlanImage(image);
    const formData = new FormData();
    formData.append('image', image);
    formData.append('question', question);
    formData.append('history', JSON.stringify(history.slice(-8)));
    if (northAt) formData.append('north_at', northAt);
    formData.append('plan_type', planType);
    try {
      const response = await apiClient.post<FloorPlanChatResponse>(
        '/api/vastu/floor-plan/chat',
        formData,
        { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 65000 }
      );
      return response.data;
    } catch (error: unknown) {
      const axiosError = axios.isAxiosError<{ detail?: string }>(error) ? error : undefined;
      if (axiosError?.response?.data?.detail) {
        throw new Error(axiosError.response.data.detail);
      }
      throw new Error(error instanceof Error ? error.message : 'Plan question failed.');
    }
  },

  async generateFloorPlanConcept(
    image: File,
    recommendations: string[]
  ): Promise<FloorPlanRedesignResponse> {
    validateFloorPlanImage(image);
    const formData = new FormData();
    formData.append('image', image);
    formData.append('recommendations', JSON.stringify(recommendations.slice(0, 5)));
    try {
      const response = await apiClient.post<FloorPlanRedesignResponse>(
        '/api/vastu/floor-plan/redesign',
        formData,
        { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 65000 }
      );
      return response.data;
    } catch (error: unknown) {
      const axiosError = axios.isAxiosError<{ detail?: string }>(error) ? error : undefined;
      if (axiosError?.response?.data?.detail) {
        throw new Error(axiosError.response.data.detail);
      }
      throw new Error(error instanceof Error ? error.message : 'Plan concept generation failed.');
    }
  },

  async generateFloorPlan3DConcept(
    image: File,
    style: string,
    colorPalette: string
  ): Promise<FloorPlan3DConceptResponse> {
    validateFloorPlanImage(image);
    const formData = new FormData();
    formData.append('image', image);
    formData.append('style', style);
    formData.append('color_palette', colorPalette);
    formData.append('plan_type', 'floor_plan');
    try {
      const response = await apiClient.post<FloorPlan3DConceptResponse>(
        '/api/vastu/floor-plan/3d-concept',
        formData,
        { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 310000 }
      );
      return response.data;
    } catch (error: unknown) {
      const axiosError = axios.isAxiosError<{ detail?: string }>(error) ? error : undefined;
      if (axiosError?.response?.data?.detail) {
        throw new Error(axiosError.response.data.detail);
      }
      throw new Error(error instanceof Error ? error.message : 'Furnished 3D concept generation failed.');
    }
  },

  async detectFloorPlanRooms(image: File): Promise<FloorPlanRoomsResponse> {
    validateFloorPlanImage(image);
    const formData = new FormData();
    formData.append('image', image);
    try {
      const response = await apiClient.post<FloorPlanRoomsResponse>(
        '/api/vastu/floor-plan/rooms',
        formData,
        { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 65000 }
      );
      return response.data;
    } catch (error: unknown) {
      const axiosError = axios.isAxiosError<{ detail?: string }>(error) ? error : undefined;
      if (axiosError?.response?.data?.detail) {
        throw new Error(axiosError.response.data.detail);
      }
      throw new Error(error instanceof Error ? error.message : 'Room detection failed.');
    }
  },

  async generateRoomConcept(
    image: File,
    room: FloorPlanRoom,
    style: string,
    colorPalette: string
  ): Promise<FloorPlanRoomConceptResponse> {
    validateFloorPlanImage(image);
    const formData = new FormData();
    formData.append('image', image);
    formData.append('room', JSON.stringify(room));
    formData.append('style', style);
    formData.append('color_palette', colorPalette);
    try {
      const response = await apiClient.post<FloorPlanRoomConceptResponse>(
        '/api/vastu/floor-plan/room-concept',
        formData,
        { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 250000 }
      );
      return response.data;
    } catch (error: unknown) {
      const axiosError = axios.isAxiosError<{ detail?: string }>(error) ? error : undefined;
      if (axiosError?.response?.data?.detail) {
        throw new Error(axiosError.response.data.detail);
      }
      throw new Error(error instanceof Error ? error.message : 'Room concept generation failed.');
    }
  },

  async getVastuScore(direction: string, roomType: string): Promise<{
    direction: string;
    room_type: string;
    vastu_score: number;
    rating: string;
    element: string;
  }> {
    const response = await apiClient.get(
      `/api/vastu/score/${direction}/${roomType}`
    );
    return response.data;
  },

  async getVastuRemedies(direction: string, roomType: string): Promise<{
    direction: string;
    room_type: string;
    current_score: number;
    remedies: string[];
    improvement_potential: number;
  }> {
    const response = await apiClient.get(
      `/api/vastu/remedies/${direction}/${roomType}`
    );
    return response.data;
  },
};

// Error Handler Helper
export const handleApiError = (error: AxiosError): string => {
  if (error.response) {
    // Server returned an error response
    const status = error.response.status;
    const data = error.response.data as any;

    switch (status) {
      case 400:
        return data.detail || 'Invalid request. Please check your input.';
      case 401:
        return 'Session expired. Please log in again.';
      case 403:
        return 'You do not have permission to perform this action.';
      case 404:
        return 'Resource not found.';
      case 429:
        return 'Rate limit exceeded. Please try again later.';
      case 500:
        return 'Server error. Please try again later.';
      default:
        return data.detail || 'An unexpected error occurred.';
    }
  } else if (error.request) {
    // Request was made but no response received
    return 'Network error. Please check your internet connection.';
  } else {
    // Something else happened
    return error.message || 'An unexpected error occurred.';
  }
};

export default apiClient;
