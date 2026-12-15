'use client';

import { useState } from 'react';
import RoomPlanner3D from '@/features/roomPlanner/RoomPlanner3D';
import { sampleBedroomScene } from '@/features/roomPlanner/sampleBedroomScene';

export default function RoomPlannerPreviewPage() {
  const [plannerOpen, setPlannerOpen] = useState(true);

  return (
    <main className="min-h-screen bg-[#F4EFE6] p-8 text-[#1F1F1F]">
      <h1 className="text-2xl font-bold">Interactive 3D Room Planner Preview</h1>
      <p className="mt-2 text-sm text-gray-600">
        An illustrative sample scene for exploring the planner's appearance and controls.
      </p>
      {!plannerOpen && (
        <button
          onClick={() => setPlannerOpen(true)}
          className="mt-5 rounded-xl bg-[#C6A75E] px-4 py-2 font-semibold text-white"
        >
          Open bedroom planner
        </button>
      )}
      {plannerOpen && (
        <RoomPlanner3D
          designImage="/room-planner/sample-bedroom-reference.svg"
          designLabel="Warm contemporary bedroom · sample"
          initialScene={sampleBedroomScene}
          onClose={() => setPlannerOpen(false)}
        />
      )}
    </main>
  );
}
