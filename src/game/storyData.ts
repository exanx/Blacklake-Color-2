import {
  ChapterCardData,
  DifficultyMode,
  GameSettings,
  NoteRecord,
  TouchControlMode,
  ZoneId,
} from './types';

export const TOUCH_MODE_ORDER: TouchControlMode[] = ['auto', 'on', 'off'];

export function normalizeTouchControls(value: unknown): TouchControlMode {
  return value === 'on' || value === 'off' ? value : 'auto';
}

export const DIFFICULTY_ORDER: DifficultyMode[] = ['easy', 'normal', 'hard'];

export const DIFFICULTY_CONFIG: Record<
  DifficultyMode,
  {
    label: string;
    shortDesc: string;
    batteryDrainMult: number;
  }
> = {
  easy: {
    label: 'Relaxed',
    shortDesc: '0.6x gentle camcorder battery drain',
    batteryDrainMult: 0.6,
  },
  normal: {
    label: 'Standard',
    shortDesc: '1.0x realistic Betamovie battery drain',
    batteryDrainMult: 1.0,
  },
  hard: {
    label: 'Extended',
    shortDesc: '1.5x brisk battery drain',
    batteryDrainMult: 1.5,
  },
};

export function normalizeDifficulty(value: unknown): DifficultyMode {
  return value === 'normal' || value === 'hard' ? value : 'easy';
}

export const ZONE_METADATA: Record<
  ZoneId,
  { title: string; subtitle: string; tapeMarker: string }
> = {
  first_floor: {
    title: 'St. Luke’s Hospital — First Floor (Plan 1X)',
    subtitle: 'Ground Level · Reception, Doctor Suite, 8-Room Patient Wing & Service Spine',
    tapeMarker: 'S-BETA // FLOOR 1X',
  },
  second_floor: {
    title: 'St. Luke’s Hospital — Second Floor (Plan 2X)',
    subtitle: 'Upper Psychiatric Level · Admin Hub, Psychiatrist Suite & Mental Wards 2A–2B',
    tapeMarker: 'S-BETA // FLOOR 2X',
  },
  ward_01: {
    title: 'St. Luke’s Hospital — Ward 01 Male',
    subtitle: 'South-West Wing · 8-Bed Patient Bay & Ward 1 Bathrooms',
    tapeMarker: 'S-BETA // WARD 01 MALE',
  },
  ward_02: {
    title: 'St. Luke’s Hospital — Ward 02 Female',
    subtitle: 'South-East Wing · 8-Bed Patient Bay & Ward 2 Bathrooms',
    tapeMarker: 'S-BETA // WARD 02 FEMALE',
  },
  prison: {
    title: 'St. Luke’s Hospital — Prisoner Block',
    subtitle: 'North-West Wing · Grand Cell Hall, Control Booth & Sanatory',
    tapeMarker: 'S-BETA // PRISONER BLOCK',
  },
  autopsy: {
    title: 'St. Luke’s Hospital — Autopsy & Room Z',
    subtitle: 'North-East Pathology Suite · Preparation Bay & Observation Office',
    tapeMarker: 'S-BETA // AUTOPSY & ROOM Z',
  },
  mortuary: {
    title: 'St. Luke’s Hospital — Mortuary 01 & Cold Storage',
    subtitle: 'Easternmost Wing · Cadaver Drawer Hall & Walk-In Freezer',
    tapeMarker: 'S-BETA // MORTUARY & COLD STOR',
  },
  basement: {
    title: 'St. Luke’s Hospital — Sub-Level Basement',
    subtitle: 'Sub-Level · Boiler Plant, Pipe Tunnels, Laundry & Storage',
    tapeMarker: 'S-BETA // BASEMENT',
  },
};

export const CHAPTER_CARDS: Record<ZoneId, ChapterCardData> = {
  first_floor: {
    number: 'Floor 1X',
    title: 'St. Luke’s Hospital',
    subtitle: 'Abandoned Ground Level · Mains Power Out',
  },
  second_floor: {
    number: 'Floor 2X',
    title: 'Psychiatric & Admin Level',
    subtitle: 'Mental Wards 2A–2B, Psychiatry Suite & Director’s Offices',
  },
  ward_01: {
    number: 'Ward 01',
    title: 'Ward 01 Male',
    subtitle: '8-Bed Clinical Bay & Tiled Bath Wing',
  },
  ward_02: {
    number: 'Ward 02',
    title: 'Ward 02 Female',
    subtitle: '8-Bed Clinical Bay & Tiled Bath Wing',
  },
  prison: {
    number: 'Detention',
    title: 'Prisoner Block',
    subtitle: 'Cells 1–8, Control Booth & Sanatory Room',
  },
  autopsy: {
    number: 'Pathology',
    title: 'Autopsy & Room Z',
    subtitle: 'Surgical Prep Tables, Specimen Shelves & Room Z',
  },
  mortuary: {
    number: 'Mortuary',
    title: 'Mortuary 01 & Cold Storage',
    subtitle: 'Refrigerated Cadaver Bays & Sub-Zero Chamber',
  },
  basement: {
    number: 'Sub-Level',
    title: 'Hospital Basement',
    subtitle: 'Boiler Plant, Pipe Tunnels, Laundry & Storage',
  },
};

export const NOTES: NoteRecord[] = [
  {
    id: 'note_reception',
    code: 'LOG-01',
    title: 'Reception Booth — Blackout & Wing Log',
    author: 'Front Desk · St. Luke’s Hospital',
    date: 'Final Shift',
    zone: 'first_floor',
    body: [
      'Mains grid failed across every wing at 02:14. The reinforced glass barrier around Reception was fractured during evacuation; staff slipped out through the side gate leaving the OPD Room brass key behind the counter.',
      'An auxiliary Diesel Backup Generator sits inside the East Power & Utility Plant past Nurses’ Station alongside the high-voltage switchgear, transformer, and basement stairwell door. The 2F Elevator Override Key was also locked away on the utility workbench.',
    ],
    clueHighlight: 'OPD Key behind Reception Glass | Diesel Generator & 2F Elevator Key in East Power & Utility Plant',
  },
  {
    id: 'note_opd',
    code: 'LOG-02',
    title: 'OPD Room — Outpatient Intake',
    author: 'Outpatient Department · St. Luke’s Hospital',
    date: 'Clinical Log',
    zone: 'first_floor',
    body: [
      'Outpatient consultations route east-to-west along the 6ft loop corridor. Ward 01 Male and its attached bathrooms occupy the far south-west wing.',
      'The Ward 01 Male key is stored on the OPD examination desk.',
    ],
    clueHighlight: 'Ward 01 Key -> Unlock Ward 01 Male (South-West Wing)',
  },
  {
    id: 'note_ward1',
    code: 'LOG-03',
    title: 'Ward 01 Male — Nursing Handover',
    author: 'Day Charge Nurse · St. Luke’s Hospital',
    date: 'Ward Log',
    zone: 'ward_01',
    body: [
      'Ward 01 Male houses eight curtained patient beds with private nightstands and connects through double corridor doors to a separate door leading into Ward 1 Bathrooms and enclosed toilet stalls.',
      'The Nurses’ Station Records keycard was left on the ward nursing desk. Bring it east across Reception’s corridor to open Nurses’ Station Records.',
    ],
    clueHighlight: 'Nurses’ Station Keycard -> Unlock Nurses’ Station Records (East of Reception)',
  },
  {
    id: 'note_nurses',
    code: 'LOG-04',
    title: 'Nurses’ Station Records — Wing Keys',
    author: 'Head Nurse · St. Luke’s Hospital',
    date: 'Records Binder',
    zone: 'first_floor',
    body: [
      'Nurses’ Station Records maintains charts for both general wards and the secure north-west prisoner detention block.',
      'Both the Ward 02 Female key and the Prisoner Block Gate key are logged on the records desk.',
    ],
    clueHighlight: 'Ward 02 Key (East Wing) & Prisoner Block Key (North-West Wing)',
  },
  {
    id: 'note_ward2',
    code: 'LOG-05',
    title: 'Ward 02 Female — Pharmacy Supply Note',
    author: 'Ward 02 Nursing Desk · St. Luke’s Hospital',
    date: 'Supply Memo',
    zone: 'ward_02',
    body: [
      'Ward 02 Female houses eight curtained patient bays beyond its double corridor doors, with a dedicated door opening east into Ward 2 Bathrooms and enclosed toilet stalls.',
      'The Medicine Storage Room 01 keycard was transferred here for safekeeping after inventory.',
    ],
    clueHighlight: 'Medicine Storage Keycard -> Unlock Medicine Storage Room 01 (North Spine)',
  },
  {
    id: 'note_guards',
    code: 'LOG-06',
    title: 'Cell Guards Station — Power & Cell Roster',
    author: 'Security Desk · St. Luke’s Hospital',
    date: 'Block Roster',
    zone: 'prison',
    body: [
      'Eight barred detention cells (Cells 1–8, including reinforced Solitary Cell 5 under red strobe) flank the Grand Cell Hall alongside the open Prisoner Sanatory Room.',
      'Facilities stored the spare 30A Main Relay Fuse and a Heavy Inspection Torch [Q] inside the glass-fronted Cell Guards Control Booth overlooking the corridor.',
    ],
    clueHighlight: '30A Main Relay Fuse & Heavy Torch [Q] -> North Service Spine Breaker Cabinet',
  },
  {
    id: 'note_medicine',
    code: 'LOG-07',
    title: 'Medicine Storage Room 01 — Breaker Schedule',
    author: 'Chief Pharmacist · St. Luke’s Hospital',
    date: 'Maintenance Slip',
    zone: 'first_floor',
    body: [
      'The North Service Spine outside Medicine Storage houses the Main Breaker Cabinet feeding the Autopsy Wing, Room Z, Mortuary 01, and Cold Storage.',
      'With the Backup Generator running, install the 30A Relay Fuse and configure Breakers to: I UP (ON) · II DOWN (OFF) · III UP (ON). Doctor Room 3 (Neurology) holds the Autopsy keypad code.',
    ],
    clueHighlight: 'Generator ON + Breakers: I UP · II DN · III UP | Doctor Room 3 Code: 4812',
  },
  {
    id: 'note_autopsy',
    code: 'LOG-08',
    title: 'Autopsy & Prepare Room / Room Z',
    author: 'Pathology Staff · St. Luke’s Hospital',
    date: 'Pathology Log',
    zone: 'autopsy',
    body: [
      'Dual stainless autopsy tables and overhead surgical dish lamps occupy the main preparation hall. Only half the ballasts still catch current; the rest stay dead.',
      'Inside Room Z behind the wired observation glass, the Mortuary 01 brass key rests on the supervisor desk.',
    ],
    clueHighlight: 'Mortuary 01 Key -> Unlock Mortuary 01 Portal (North Service Spine)',
  },
  {
    id: 'note_mortuary',
    code: 'LOG-09',
    title: 'Mortuary 01 — Refrigerated Drawer Index',
    author: 'Mortuary Attendant · St. Luke’s Hospital',
    date: 'Bay Register',
    zone: 'mortuary',
    body: [
      'Two twelve-bay refrigerated cadaver banks line Mortuary 01 opposite three stainless embalming tables. Several drawer latches gave way after power failed.',
      'Use the Cold Storage key from the mortuary registrar desk to unseal the freezer door at the east end of the hall.',
    ],
    clueHighlight: 'Cold Storage Key -> Open Insulated Freezer Door (East Mortuary Wall)',
  },
  {
    id: 'note_cold_storage',
    code: 'LOG-10',
    title: 'Cold Storage — Final Facility Clearance',
    author: 'Facilities Superintendent · St. Luke’s Hospital',
    date: 'Inspection Complete',
    zone: 'mortuary',
    body: [
      'Cold Storage marks the easternmost terminus of Floor 1X. Rusted specimen racks and frosted canisters fill the sub-zero chamber.',
      'Retrieve the Main Entrance Exit Key from the insulated shelf, return through the North Service Spine, and unseal the south Entrance doors.',
    ],
    clueHighlight: 'Main Entrance Exit Key -> Return to South Entrance Doors to Complete Survey',
  },
  {
    id: 'note_basement',
    code: 'LOG-11',
    title: 'Sub-Level Engineering & Boiler Log',
    author: 'Chief Stationary Engineer · St. Luke’s Hospital',
    date: 'Plant Shift Log',
    zone: 'basement',
    body: [
      'Steam headers, chilled-water mains, duplex sump pumps, and the Central Hospital Laundry all feed out of this sub-level basement beneath the East Power & Utility Plant.',
      'Even after the 02:14 outage, both riveted coal-to-oil conversion boilers kept residual pressure while the incinerator damper was jammed shut. Spare NiCd cells for night crews remain stocked on the maintenance workbench.',
    ],
    clueHighlight: 'Basement Loop: Main Pipe Spine -> Boiler & Incinerator Plant / Sump Tunnels / Laundry / Storage',
  },
  {
    id: 'note_2f_lobby',
    code: 'LOG-12',
    title: '2F Reception — Shaft Lockout Order',
    author: 'Floor 2X Control Desk · St. Luke’s Hospital',
    date: '02:14 Lockout',
    zone: 'second_floor',
    body: [
      'Hoist brakes were engaged from the ground-floor switchgear at 02:14 when Ward 2B failed to answer roll call. Boarded exterior shutters seal the upper lobby against outside visibility.',
      'Check the Central Admin Records Archive and Typist Pool north of the rotunda for transfer manifests and executive office access.',
    ],
    clueHighlight: 'Search Central Records Archive -> East Psychiatry Suite -> Director’s Executive Office',
  },
  {
    id: 'note_2f_records',
    code: 'LOG-13',
    title: 'Records & Billing Archive — Transfer Ledger',
    author: 'Administrative Clerk · St. Luke’s Hospital',
    date: 'Restricted Ledger',
    zone: 'second_floor',
    body: [
      'Twelve behavioral charts marked "TRANSFERRED — WARD 2B / SOLITARY 5" were pulled off the ground-floor ledger earlier this week. Chief Psychiatrist Dr. Mercer confiscated the Director’s Office Key before sealing the East Suite.',
      'Follow the east corridor past Psychiatry Reception into Dr. Mercer’s consultation office and the EEG Observation Bay.',
    ],
    clueHighlight: 'Director’s Office Key -> Inside Dr. Mercer’s Office (East Psychiatry Suite)',
  },
  {
    id: 'note_2f_psychiatry',
    code: 'LOG-14',
    title: 'Dr. Mercer’s Tape Log — Patient 204 & EEG Spike',
    author: 'Dr. A. Mercer · Chief Psychiatrist',
    date: 'Clinical Tape 204',
    zone: 'second_floor',
    body: [
      'Patient 204’s nocturnal EEG delta bursts synchronized across all three observation bays precisely as the mains voltage collapsed. Every subject in Ward 2B reported footsteps stopping behind the smoked one-way glass.',
      'I have locked the Director’s mahogany suite; take the brass key on my desk if administration refuses to shut down Ward 2B.',
    ],
    clueHighlight: 'Director’s Office Key collected -> Unlock Director’s Executive Suite (North-Central)',
  },
  {
    id: 'note_2f_ward2b',
    code: 'LOG-15',
    title: 'Ward 2B Seclusion Desk — Night Restraint Log',
    author: 'Psychiatric Night Nurse · St. Luke’s Hospital',
    date: 'Ward 2B Log',
    zone: 'second_floor',
    body: [
      'All four padded seclusion cells (2B-1 through 2B-4) were checked at 01:55, yet something keeps tapping from the inside of Cell 2B-2 even with the steel hatch bolted.',
      'Hydrotherapy tubs at the far west end began overflowing with rust-dark water ten minutes before the elevator shaft locked.',
    ],
    clueHighlight: 'Mental Wards 2A–2B & Hydrotherapy Alcove (West Wing)',
  },
  {
    id: 'note_2f_director',
    code: 'LOG-16',
    title: 'Director’s Executive Suite — 02:14 Containment Memo',
    author: 'Hospital Director · St. Luke’s Hospital',
    date: 'Sealed Dossier',
    zone: 'second_floor',
    body: [
      'If this dossier is read after evacuation, understand that Floor 2X was never meant to remain connected to public wards. Sub-level steam lines, Prisoner Solitary 5, and Ward 2B share one vertical shaft.',
      'Seal the elevator panel behind you on your way down to Floor 1X and vacate via the South Entrance.',
    ],
    clueHighlight: 'Return to the 1970s Patient Elevator Cab to descend back to Floor 1X',
  },
];

export const SAVE_STORAGE_KEY = 'st_lukes_hospital_1x_save_v1';
export const SETTINGS_STORAGE_KEY = 'st_lukes_hospital_settings_v1';
export const DIRECTORS_PASS_STORAGE_KEY = 'st_lukes_hospital_directors_pass_v1';
export const DIRECTORS_PASS_CODE = 'paranormal';

export const DEFAULT_SETTINGS: GameSettings = {
  difficulty: 'easy',
  touchControls: 'auto',
  masterVolume: 0.85,
  mouseSensitivity: 1.0,
  vhsGrain: 0.55,
  reducedFlash: false,
  showControlsHint: true,
  rawVisuals: false,
};
