import React, { useEffect, useState } from 'react';
import { Compass, FileText, MapPin, X } from 'lucide-react';
import { FloorWingWarpId } from '../game/GameEngine';
import { NOTES, ZONE_METADATA } from '../game/storyData';
import { ZoneId } from '../game/types';

interface ArchiveModalProps {
  collectedNoteIds: string[];
  currentZone: ZoneId;
  areaLabel: string;
  initialNoteId?: string;
  initialTab?: 'blueprint' | 'records';
  directorsPass?: boolean;
  onWarpWing?: (wingId: FloorWingWarpId) => void;
  onClose: () => void;
}

const WING_WARPS: Array<{ id: FloorWingWarpId; label: string }> = [
  { id: 'entrance', label: 'Entrance' },
  { id: 'doctor_rooms', label: 'Doctor Rms' },
  { id: 'patient_wing', label: 'Patients 1-8' },
  { id: 'ward1', label: 'Ward 01' },
  { id: 'ward2', label: 'Ward 02' },
  { id: 'prison', label: 'Cells' },
  { id: 'medicine', label: 'Med Stor' },
  { id: 'autopsy', label: 'Autopsy' },
  { id: 'cold_storage', label: 'Cold Stor' },
  { id: 'basement', label: 'Basement' },
  { id: 'second_floor', label: '2F Admin' },
  { id: 'second_floor_psych', label: '2F Psych' },
  { id: 'second_floor_wards', label: '2F Wards' },
];

const WING_DIRECTORY = [
  {
    name: 'Entrance, Reception & 1970s Elevator',
    sector: 'South Center',
    detail: 'Waiting hall leading to glass-protected Reception (OPD Key on counter) and the west-facing 1970s walnut-and-brass patient elevator up to Floor 2X.',
  },
  {
    name: 'Floor 2X — Mental Wards, Psychiatry & Admin',
    sector: 'Second Floor (Elevator)',
    detail: 'Central Administrative Hub & Director’s Suite, East Psychiatry & EEG Observation Suite, and West Mental Wards 2A/2B with padded seclusion cells.',
  },
  {
    name: 'Doctor Consultation Rooms 1–4',
    sector: 'North Central',
    detail: 'Four specialty consultation offices (Diagnostics, Radiology, Neurology, Cardiology) with exam couches; Doctor Room 3 holds the Autopsy code (4812).',
  },
  {
    name: 'North-West Patient Wing (Rooms 1–8)',
    sector: 'North-West Wing',
    detail: 'Long double-loaded inpatient corridor off the main corridor housing eight private patient rooms (1–4 west, 5–8 east), well clear of the Autopsy Wing.',
  },
  {
    name: 'Power & Utility Plant + Basement Stairwell',
    sector: 'East Utility Plant',
    detail: 'Generator room with diesel engine, HV switchgear, step-down transformer, bulk fuel tanks, and stairwell portal down to the Hospital Basement.',
  },
  {
    name: 'OPD Room & Nurses’ Station',
    sector: 'Flanking Reception',
    detail: 'OPD Room (west) holds Ward 01 Key; Nurses’ Station Records (east) holds Ward 02 & Prisoner Block keys.',
  },
  {
    name: 'Ward 01 Male, Ward 02 Female & Service Spine',
    sector: 'SW, SE & NE Wings',
    detail: 'General 8-bed wards, Prisoner Block (NW), Hospital Basement, and North Service Spine portals to Autopsy / Room Z and Mortuary 01 / Cold Storage.',
  },
];

export const ArchiveModal: React.FC<ArchiveModalProps> = ({
  collectedNoteIds,
  currentZone,
  areaLabel,
  initialNoteId,
  initialTab,
  directorsPass = false,
  onWarpWing,
  onClose,
}) => {
  const available = NOTES.filter((n) => collectedNoteIds.includes(n.id));
  const [activeTab, setActiveTab] = useState<'blueprint' | 'records'>(
    initialNoteId ? 'records' : initialTab ?? 'blueprint'
  );
  const [selectedId, setSelectedId] = useState<string>(
    initialNoteId && collectedNoteIds.includes(initialNoteId)
      ? initialNoteId
      : available[0]?.id ?? ''
  );
  const [blueprintError, setBlueprintError] = useState(false);

  const selectedNote = available.find((n) => n.id === selectedId) ?? null;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#050608]/90 p-2.5 sm:p-4 md:p-8 text-[#E8E6E1]">
      <div className="flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden border border-[#2C3540] bg-[#090B0E]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E242B] px-4 py-3 sm:px-6 sm:py-4">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <Compass className="h-4 w-4 text-[#F59E0B] shrink-0" />
            <h2 className="font-display text-xl sm:text-2xl font-semibold text-white">
              St. Luke’s Hospital — Floor 1X Blueprint &amp; Logs
            </h2>
            <span className="font-mono-osd text-[11px] sm:text-xs text-[#9CA3AF] tabular-nums">
              {available.length} of {NOTES.length} Logs
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex border border-[#232A33] bg-[#0E1217]">
              <button
                type="button"
                onClick={() => setActiveTab('blueprint')}
                className={`px-3 py-1.5 font-mono-osd text-xs transition-colors whitespace-nowrap ${
                  activeTab === 'blueprint'
                    ? 'bg-[#F59E0B] font-semibold text-black'
                    : 'text-[#D1D5DB] hover:text-white'
                }`}
              >
                Floor Plan 1X
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('records')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 font-mono-osd text-xs transition-colors whitespace-nowrap ${
                  activeTab === 'records'
                    ? 'bg-[#F59E0B] font-semibold text-black'
                    : 'text-[#D1D5DB] hover:text-white'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                Facility Logs
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[36px] items-center gap-1.5 border border-[#2C3540] bg-[#14181F] px-3 py-1.5 font-mono-osd text-xs text-[#E8E6E1] hover:border-[#F59E0B] hover:text-white whitespace-nowrap shrink-0"
            >
              <X className="h-3.5 w-3.5" />
              Close
            </button>
          </div>
        </div>

        {/* Current Location Strip (+ Wing Warp when Director's Pass active) */}
        <div className="flex flex-wrap items-center justify-between gap-2 shrink-0 border-b border-[#1E242B] bg-[#0E1217] px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-2 font-mono-osd text-xs">
            <MapPin className="h-3.5 w-3.5 text-[#F59E0B] shrink-0" />
            <span className="text-[#F59E0B]">{ZONE_METADATA[currentZone].title.toUpperCase()}</span>
            <span className="text-[#4B5563]">·</span>
            <span className="text-white">{areaLabel}</span>
          </div>

          {directorsPass && onWarpWing && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono-osd text-[10px] text-[#F59E0B] mr-1">WARP:</span>
              {WING_WARPS.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => onWarpWing(w.id)}
                  className="border border-[#2C3540] bg-[#14181F] px-2 py-1 font-mono-osd text-[10px] text-[#E8E6E1] hover:border-[#F59E0B] hover:text-white whitespace-nowrap shrink-0"
                >
                  {w.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Tab Content */}
        {activeTab === 'blueprint' ? (
          <div className="vhs-scroll min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
            <div className="border border-[#2C3540] bg-[#050608] p-2 sm:p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1 font-mono-osd text-[11px] text-[#9CA3AF]">
                <span className="text-[#F59E0B]">ST. LUKE’S HOSPITAL — FLOOR PLAN 1X</span>
                <span>SINGLE GROUND LEVEL · CONTINUOUS CORRIDOR LOOP</span>
              </div>
              {blueprintError ? (
                <div className="flex min-h-[220px] items-center justify-center border border-[#1E242B] bg-[#0E1217] p-6 text-center font-mono-osd text-xs text-[#9CA3AF]">
                  Architectural blueprint sheet unavailable. Use the wing directory below for navigation.
                </div>
              ) : (
                <img
                  src="/assets/aistudio/elevatorx_abc3235c.jpg"
                  alt="St. Luke's Hospital Floor Plan 1X with Elevator"
                  referrerPolicy="no-referrer"
                  onError={() => setBlueprintError(true)}
                  className="mx-auto max-h-[46dvh] w-full object-contain bg-[#EAE5D9]"
                />
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {WING_DIRECTORY.map((wing) => (
                <div key={wing.name} className="border border-[#232A33] bg-[#0E1217] p-3 space-y-1">
                  <div className="font-mono-osd text-[10px] tracking-wider text-[#F59E0B] uppercase">
                    {wing.sector}
                  </div>
                  <div className="text-xs font-semibold text-white">{wing.name}</div>
                  <p className="text-[11px] leading-relaxed text-[#9CA3AF]">{wing.detail}</p>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col md:grid md:grid-cols-3">
            <div className="vhs-scroll max-h-[24dvh] shrink-0 overflow-y-auto border-b border-[#1E242B] md:max-h-none md:border-b-0 md:border-r">
              {NOTES.map((note) => {
                const owned = collectedNoteIds.includes(note.id);
                const active = note.id === selectedId;
                return (
                  <button
                    key={note.id}
                    type="button"
                    disabled={!owned}
                    onClick={() => owned && setSelectedId(note.id)}
                    className={`flex w-full flex-col items-start gap-1 border-b border-[#1E242B] px-4 py-3 sm:px-5 sm:py-3.5 text-left transition-colors ${
                      !owned
                        ? 'cursor-not-allowed opacity-35'
                        : active
                          ? 'bg-[#14181F] text-white'
                          : 'hover:bg-[#0E1217] text-[#D1D5DB]'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between font-mono-osd text-[11px]">
                      <span className={active ? 'text-[#F59E0B]' : 'text-[#9CA3AF]'}>{note.code}</span>
                      <span>{owned ? note.date : 'UNREAD'}</span>
                    </div>
                    <div className="text-sm font-medium">{owned ? note.title : 'Uncollected Facility Log'}</div>
                  </button>
                );
              })}
            </div>

            <div className="vhs-scroll min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 md:col-span-2">
              {selectedNote ? (
                <div className="space-y-4 sm:space-y-5 bg-[#EAE5D9] p-4 sm:p-6 text-[#181614]">
                  <div className="border-b border-black/20 pb-3">
                    <div className="flex items-center justify-between font-mono-osd text-xs text-[#6B2D24]">
                      <span>{selectedNote.code}</span>
                      <span>{selectedNote.date}</span>
                    </div>
                    <h3 className="font-display mt-1 text-2xl sm:text-3xl font-bold text-[#11100E]">
                      {selectedNote.title}
                    </h3>
                    <div className="mt-1 text-xs font-medium text-[#4A4640]">
                      Source: {selectedNote.author}
                    </div>
                  </div>

                  <div className="space-y-3 text-sm leading-relaxed text-[#22201D]">
                    {selectedNote.body.map((para, i) => (
                      <p key={i}>{para}</p>
                    ))}
                  </div>

                  {selectedNote.clueHighlight && (
                    <div className="border border-[#B45309]/40 bg-[#F59E0B]/15 p-3 font-mono-osd text-xs font-semibold text-[#181614]">
                      Note: {selectedNote.clueHighlight}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-[#9CA3AF]">
                  No facility logs collected yet. Inspect folders and clipboards on desks as you explore.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
