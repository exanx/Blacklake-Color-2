import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { BinauralAudioEngine } from './binauralAudio';
import {
  CHAPTER_CARDS,
  DIFFICULTY_CONFIG,
  DIRECTORS_PASS_CODE,
  DIRECTORS_PASS_STORAGE_KEY,
  NOTES,
  normalizeDifficulty,
  SAVE_STORAGE_KEY,
  ZONE_METADATA,
} from './storyData';
import { createProceduralTextures, ProceduralTextureSet } from './textures';
import {
  ActiveModal,
  ChapterCardData,
  FloorSurface,
  GameSettings,
  HudSnapshot,
  OnboardingTipData,
  SaveData,
  ZoneId,
} from './types';
import { VhsRenderPipeline } from './vhsRenderer';
import {
  AabbCollider,
  buildZoneWorld,
  BuiltZone,
  SwingingDoor,
  WorldInteractable,
} from './worldBuilder';

const _forwardVec = new THREE.Vector3();
const _rightVec = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _rayCenter = new THREE.Vector2(0, 0);

export type FloorWingWarpId =
  | 'entrance'
  | 'doctor_rooms'
  | 'patient_wing'
  | 'ward1'
  | 'ward2'
  | 'prison'
  | 'medicine'
  | 'autopsy'
  | 'cold_storage'
  | 'basement'
  | 'second_floor'
  | 'second_floor_psych'
  | 'second_floor_wards';

const WING_WARP_COORDS: Record<
  FloorWingWarpId,
  { zone: ZoneId; pos: [number, number, number]; yaw: number; label: string }
> = {
  entrance: { zone: 'first_floor', pos: [2.8, 1.65, 10.8], yaw: 0, label: 'Entrance & Reception' },
  doctor_rooms: { zone: 'first_floor', pos: [1.075, 1.65, -0.8], yaw: 0, label: 'Doctor Consultation Rooms 1–4' },
  patient_wing: { zone: 'first_floor', pos: [-11.3, 1.65, -16.8], yaw: 0, label: 'Patient Wing (Rooms 1–8)' },
  ward1: { zone: 'ward_01', pos: [9.3, 1.65, -2.7], yaw: Math.PI / 2, label: 'Ward 01 Male' },
  ward2: { zone: 'ward_02', pos: [-9.3, 1.65, -4.7], yaw: -Math.PI / 2, label: 'Ward 02 Female' },
  prison: { zone: 'prison', pos: [12.2, 1.65, 0], yaw: Math.PI / 2, label: 'Prisoner Detention Block' },
  medicine: { zone: 'first_floor', pos: [5.4, 1.65, -10.8], yaw: Math.PI / 2, label: 'Medicine Storage Room 01' },
  autopsy: { zone: 'autopsy', pos: [-9.2, 1.65, 0], yaw: -Math.PI / 2, label: 'Autopsy & Room Z' },
  cold_storage: { zone: 'mortuary', pos: [6.2, 1.65, 0], yaw: -Math.PI / 2, label: 'Cold Storage' },
  basement: { zone: 'basement', pos: [23.1, 5.25, 0], yaw: Math.PI / 2, label: 'Hospital Basement' },
  second_floor: { zone: 'second_floor', pos: [4.6, 1.65, 8.3], yaw: Math.PI / 2, label: 'Floor 2X · Elevator Lobby' },
  second_floor_psych: { zone: 'second_floor', pos: [13.2, 1.65, 2.2], yaw: -Math.PI / 2, label: 'Floor 2X · Psychiatry & EEG' },
  second_floor_wards: { zone: 'second_floor', pos: [-13.0, 1.65, 1.5], yaw: Math.PI / 2, label: 'Floor 2X · Mental Wards 2A/2B' },
};

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onOpenModal: (modal: ActiveModal) => void;
  onContextLost: (lost: boolean) => void;
  onSettingsSync?: (settings: GameSettings) => void;
}

export class GameEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: EngineCallbacks;
  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly vhsPipeline: VhsRenderPipeline;
  private readonly textures: ProceduralTextureSet;
  public readonly audio: BinauralAudioEngine;
  private readonly raycaster = new THREE.Raycaster();
  private envMapTex: THREE.Texture | null = null;

  private readonly camcorderSpot: THREE.SpotLight;
  private readonly camcorderSpillSpot: THREE.SpotLight;
  private readonly camcorderFillLight: THREE.PointLight;
  private readonly heavyTorchSpot: THREE.SpotLight;
  private readonly heavyTorchSpill: THREE.SpotLight;
  private readonly camcorderTarget = new THREE.Object3D();
  private readonly ambientLight: THREE.HemisphereLight;

  private currentZone: BuiltZone | null = null;
  private settings: GameSettings;

  // Player & Runtime State
  private isPlaying = false;
  private isPaused = false;
  private pointerLocked = false;
  private draggingLook = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  private zoneId: ZoneId = 'first_floor';
  private playerPos = new THREE.Vector3(2.8, 1.65, 10.8);
  private yaw = 0;
  private pitch = 0;
  private prevYawForBank = 0;
  private rollBank = 0;
  private bobPhase = 0;
  private stepDistAccum = 0;
  private sprintExhausted = false;
  private sprintFovOffset = 0;

  private battery = 100;
  private spareCells = 3;
  private batteryReloading = false;
  private batteryReloadTimer = 0;
  private readonly batteryReloadDuration = 2.2;
  private batteryReloadStartPct = 0;
  private preReloadFlashlight = true;
  private preReloadHeavyTorch = false;
  private preReloadNightVision = false;
  private flashlightOn = true;
  private heavyTorchOn = false;
  private nightVisionOn = false;
  private zoomLevel = 1.0;
  private targetZoom = 1.0;
  private stamina = 100;
  private elapsedTapeSeconds = 0;

  private collectedNotes = new Set<string>();
  private inventoryItems = new Set<string>();
  private unlockedDoors = new Set<string>();
  private solvedPuzzles = new Set<string>();
  private visitedChapters = new Set<ZoneId>();
  private breakerState: [boolean, boolean, boolean] = [false, false, false];
  private activeLightSwitches = new Set<string>();
  private manuallyOffCircuits = new Set<string>();
  private generatorOn = false;
  private hauntCueTimer = 14;
  private secondFloorHaunts: THREE.Object3D[] = [];
  private eegGlanceTimer = 0;
  private ward2bGlanceTimer = 0;
  private ward2bKnockTimer = 6.5;
  private directorsPass = false;
  private autosaveAccum = 0;

  // Overlays
  private prologueActive = false;
  private prologueTimer = 0;
  private prologueCaption: string | null = null;
  private chapterCard: ChapterCardData | null = null;
  private chapterCardTimer = 0;
  private onboardingStep = -1;
  private onboardingStepTimer = 0;
  private activeWhisper: string | null = null;
  private activeWhisperTimer = 0;
  private cutBanner: string | null = null;
  private cutBannerTimer = 0;
  private manualCutTear = 0;
  private hoveredInteractable: WorldInteractable | null = null;
  private firstFloorReturnPos = new THREE.Vector3(2.8, 1.65, 10.8);
  private firstFloorReturnYaw = 0;
  private elevatorRide: {
    timer: number;
    duration: number;
    humPlayed: boolean;
    switched: boolean;
    targetZone: ZoneId;
    shakeY: number;
    shakeRoll: number;
  } | null = null;
  private zoneTransition: {
    phase: 'out' | 'in';
    timer: number;
    durationOut: number;
    durationIn: number;
    targetZone: ZoneId;
    targetPos?: THREE.Vector3;
    targetYaw?: number;
    cutBannerText?: string;
    whisperText?: string;
    triggerChapter?: boolean;
  } | null = null;

  private keys = new Set<string>();
  private touchMoveF = 0;
  private touchMoveR = 0;
  private touchSprinting = false;
  private clock = new THREE.Clock();
  private elapsed = 0;
  private hudEmitAccum = 0;
  private raycastAccum = 0;
  private frameId = 0;
  private disposed = false;

  constructor(
    container: HTMLElement,
    initialSettings: GameSettings,
    callbacks: EngineCallbacks
  ) {
    this.container = container;
    this.settings = {
      ...initialSettings,
      difficulty: normalizeDifficulty(initialSettings.difficulty),
    };
    this.callbacks = callbacks;

    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.directorsPass = this.loadStoredDirectorsPass();
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.5)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.borderColor = '#e8e1e1';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x010202);
    this.scene.fog = new THREE.FogExp2(0x010202, 0.026);

    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.envMapTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envMapTex;
    this.scene.environmentIntensity = 0.008;
    pmremGenerator.dispose();

    this.camera = new THREE.PerspectiveCamera(68, width / height, 0.08, 120);
    this.camera.rotation.order = 'YXZ';

    this.ambientLight = new THREE.HemisphereLight(0xdce6f0, 0x161412, 0.004);
    this.scene.add(this.ambientLight);

    // Sony Betamovie Halogen Lamp + Peripheral Spill + Fill
    this.camcorderSpot = new THREE.SpotLight(0xfff5e4, 7.5, 22, Math.PI / 3.8, 0.58, 1.45);
    this.camcorderSpot.castShadow = false;
    this.scene.add(this.camcorderSpot, this.camcorderTarget);
    this.camcorderSpot.target = this.camcorderTarget;

    this.camcorderSpillSpot = new THREE.SpotLight(0xf6eedf, 2.2, 13, Math.PI / 2.2, 0.85, 1.45);
    this.camcorderSpillSpot.castShadow = false;
    this.camcorderSpillSpot.target = this.camcorderTarget;
    this.scene.add(this.camcorderSpillSpot);

    this.camcorderFillLight = new THREE.PointLight(0xeef5f8, 1.1, 6.2, 1.7);
    this.scene.add(this.camcorderFillLight);

    // Heavy Inspection Torch [Q]
    this.heavyTorchSpot = new THREE.SpotLight(0xfff6e5, 0, 32, Math.PI / 4.2, 0.45, 1.25);
    this.heavyTorchSpot.castShadow = false;
    this.heavyTorchSpot.target = this.camcorderTarget;
    this.scene.add(this.heavyTorchSpot);

    this.heavyTorchSpill = new THREE.SpotLight(0xfff3de, 0, 18, Math.PI / 2.1, 0.8, 1.3);
    this.heavyTorchSpill.castShadow = false;
    this.heavyTorchSpill.target = this.camcorderTarget;
    this.scene.add(this.heavyTorchSpill);

    this.vhsPipeline = new VhsRenderPipeline(width / height);
    this.vhsPipeline.uniforms.uGrain.value = this.settings.vhsGrain;
    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.audio = new BinauralAudioEngine();
    this.audio.setMasterVolume(this.settings.masterVolume);

    this.raycaster.layers.set(1);
    this.raycaster.far = 4.2;

    this.loadZone('first_floor', true);
    this.bindEvents();
    this.emitHud();
    this.startLoop();
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    document.addEventListener('mousemove', this.handleMouseMove);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    canvas.addEventListener('contextmenu', this.handleContextMenu);
    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private unbindEvents(): void {
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    document.removeEventListener('mousemove', this.handleMouseMove);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    canvas.removeEventListener('contextmenu', this.handleContextMenu);
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
  }

  public handleViewportResize(): void {
    this.handleResize();
  }

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.vhsPipeline.updateInternalSize(w / h);
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onContextLost(true);
  };

  private handleContextRestored = (): void => {
    this.callbacks.onContextLost(false);
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handlePointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.emitHud();
  };

  public requestPointerLock(): void {
    if (!this.isPlaying || this.isPaused) return;
    const el = this.renderer.domElement;
    if (document.pointerLockElement !== el && el.requestPointerLock) {
      try {
        const res = el.requestPointerLock() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      } catch {
        // Ignore browser gesture requirement errors
      }
    }
  }

  private exitPointerLock(): void {
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
    this.pointerLocked = false;
  }

  private handleMouseDown = (e: MouseEvent): void => {
    if (!this.isPlaying || this.isPaused) return;
    this.audio.resume();

    if (this.prologueActive) {
      if (e.button === 0) {
        this.skipPrologue(true);
      }
      return;
    }

    if (e.button === 2) {
      this.toggleZoom();
      return;
    }

    if (e.button === 0) {
      if (!this.pointerLocked) {
        this.draggingLook = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        this.requestPointerLock();
      }
      if (this.hoveredInteractable) {
        this.interactWith(this.hoveredInteractable);
      }
    }
  };

  private handleMouseUp = (): void => {
    this.draggingLook = false;
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this.isPlaying || this.isPaused || this.prologueActive) return;

    const sens = 0.0021 * this.settings.mouseSensitivity / Math.max(1, this.zoomLevel * 0.72);
    if (this.pointerLocked) {
      this.yaw -= e.movementX * sens;
      this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * sens, -1.32, 1.32);
    } else if (this.draggingLook) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.yaw -= dx * sens * 1.15;
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sens * 1.15, -1.32, 1.32);
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Escape') {
      if (this.isPlaying && !this.isPaused) {
        e.preventDefault();
        this.setPaused(true);
        this.callbacks.onOpenModal({ type: 'pause' });
      }
      return;
    }

    if (!this.isPlaying || this.isPaused) return;

    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

    if (this.prologueActive) {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyE') {
        e.preventDefault();
        this.skipPrologue(true);
      }
      return;
    }

    this.keys.add(e.code);

    if (e.code === 'KeyE') {
      e.preventDefault();
      this.triggerPrimaryInteract();
    } else if (e.code === 'KeyF') {
      e.preventDefault();
      this.toggleFlashlight();
    } else if (e.code === 'KeyQ') {
      e.preventDefault();
      this.toggleHeavyTorch();
    } else if (e.code === 'KeyN') {
      e.preventDefault();
      this.toggleNightVision();
    } else if (e.code === 'KeyZ') {
      e.preventDefault();
      this.toggleZoom();
    } else if (e.code === 'KeyR') {
      e.preventDefault();
      this.reloadBatteryCell();
    } else if (e.code === 'KeyJ' || e.code === 'Tab') {
      e.preventDefault();
      this.setPaused(true);
      this.callbacks.onOpenModal({ type: 'archive' });
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  public setTouchMove(moveRight: number, moveForward: number, sprinting: boolean): void {
    this.touchMoveR = THREE.MathUtils.clamp(moveRight, -1, 1);
    this.touchMoveF = THREE.MathUtils.clamp(moveForward, -1, 1);
    this.touchSprinting = sprinting;
  }

  public applyTouchLookDelta(dx: number, dy: number): void {
    if (!this.isPlaying || this.isPaused || this.prologueActive) return;
    const sens = 0.0038 * this.settings.mouseSensitivity / Math.max(1, this.zoomLevel * 0.72);
    this.yaw -= dx * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sens, -1.32, 1.32);
  }

  public toggleFlashlight(): void {
    if (!this.isPlaying || this.isPaused || this.batteryReloading) return;
    if (!this.flashlightOn && this.battery <= 0.5 && !this.directorsPass) {
      this.audio.playUiSound('locked');
      this.showWhisper('Betamovie battery empty. Swap a NiCd cell [R].');
      return;
    }
    this.flashlightOn = !this.flashlightOn;
    this.audio.playUiSound('flashlight_toggle');
    this.emitHud();
  }

  public toggleHeavyTorch(): void {
    if (!this.isPlaying || this.isPaused || this.batteryReloading) return;
    if (!this.inventoryItems.has('item_heavy_torch') && !this.directorsPass) {
      this.showWhisper('Heavy Inspection Torch not yet collected (Cell Guards Room).');
      return;
    }
    if (!this.heavyTorchOn && this.battery <= 0.5 && !this.directorsPass) {
      this.audio.playUiSound('locked');
      this.showWhisper('Betamovie battery empty. Swap a NiCd cell [R].');
      return;
    }
    this.heavyTorchOn = !this.heavyTorchOn;
    this.audio.playUiSound('flashlight_toggle');
    this.emitHud();
  }

  public toggleNightVision(): void {
    if (!this.isPlaying || this.isPaused || this.batteryReloading) return;
    if (!this.nightVisionOn && this.battery <= 0.5 && !this.directorsPass) {
      this.audio.playUiSound('locked');
      this.showWhisper('Insufficient battery for IR Gain.');
      return;
    }
    this.nightVisionOn = !this.nightVisionOn;
    this.audio.playUiSound('nv_toggle');
    this.emitHud();
  }

  public toggleZoom(): void {
    if (!this.isPlaying || this.isPaused) return;
    this.targetZoom = this.targetZoom > 1.3 ? 1.0 : 2.1;
    this.audio.playUiSound('click');
    this.emitHud();
  }

  public triggerPrimaryInteract(): void {
    if (!this.isPlaying || this.isPaused) return;
    this.audio.resume();
    if (this.prologueActive) {
      this.skipPrologue(false);
      return;
    }
    if (this.hoveredInteractable) {
      this.interactWith(this.hoveredInteractable);
    }
  }

  public skipPrologue(fromUserGesture = true): void {
    if (!this.prologueActive) return;
    this.prologueActive = false;
    this.prologueCaption = null;
    this.pitch = 0;
    this.onboardingStep = 0;
    this.onboardingStepTimer = 9.0;
    this.triggerChapterCard('first_floor');
    this.showWhisper(
      'Power is out. Sweep your lamp [F] into Reception for the OPD Key, or start the Backup Generator in the East Alcove.'
    );
    if (fromUserGesture) {
      this.requestPointerLock();
    }
    this.emitHud();
  }

  public dismissOnboardingTip(): void {
    this.onboardingStep = -1;
    this.onboardingStepTimer = 0;
    this.emitHud();
  }

  public nextOnboardingTip(): void {
    if (this.onboardingStep < 0) return;
    if (this.onboardingStep >= 2) {
      this.onboardingStep = -1;
      this.onboardingStepTimer = 0;
    } else {
      this.onboardingStep += 1;
      this.onboardingStepTimer = 9.5;
    }
    this.emitHud();
  }

  private triggerChapterCard(zoneId: ZoneId): void {
    if (this.visitedChapters.has(zoneId)) return;
    this.visitedChapters.add(zoneId);
    this.chapterCard = CHAPTER_CARDS[zoneId];
    this.chapterCardTimer = 3.2;
    this.audio.playUiSound('chapter_sting');
    this.emitHud();
  }

  private loadStoredDirectorsPass(): boolean {
    try {
      const raw = localStorage.getItem(DIRECTORS_PASS_STORAGE_KEY);
      return raw === 'true' || raw === '1';
    } catch {
      return false;
    }
  }

  public isDirectorsPassActive(): boolean {
    return this.directorsPass;
  }

  private grantDirectorsPassAccess(): void {
    for (const note of NOTES) {
      this.collectedNotes.add(note.id);
    }
    for (const itemId of [
      'item_opd_key',
      'item_ward1_key',
      'item_nurses_card',
      'item_ward2_key',
      'item_prison_key',
      'item_med_card',
      'item_relay_fuse',
      'item_heavy_torch',
      'item_autopsy_key',
      'item_mortuary_key',
      'item_cold_key',
      'item_exit_key',
      'item_elevator_key',
      'item_2f_director_key',
    ]) {
      this.inventoryItems.add(itemId);
    }
    for (const doorId of [
      'swing_opd_door',
      'door_ward1_enter',
      'swing_nurses_door',
      'door_ward2_enter',
      'door_prison_enter',
      'swing_prison_door',
      'swing_med_door',
      'door_autopsy_enter',
      'door_mortuary_enter',
      'swing_cold_door',
      'door_basement_enter',
      'door_entrance_exit',
      'swing_2f_director_door',
    ]) {
      this.unlockedDoors.add(doorId);
    }
    this.solvedPuzzles.add('service_breaker');
    this.solvedPuzzles.add('keypad_autopsy');
    this.breakerState = [true, false, true];
    this.generatorOn = true;
    for (const cid of [
      'circuit_generator',
      'circuit_lobby',
      'circuit_patient_wing',
      'circuit_opd',
      'circuit_nurses',
      'circuit_ward1',
      'circuit_ward2',
      'circuit_prison',
      'circuit_autopsy',
      'circuit_mortuary',
      'circuit_basement',
      'circuit_2f_admin',
      'circuit_2f_psych',
      'circuit_2f_wards',
    ]) {
      this.activeLightSwitches.add(cid);
    }
    this.manuallyOffCircuits.clear();
    this.spareCells = Math.max(9, this.spareCells);
    this.stamina = 100;
    this.sprintExhausted = false;
    this.syncCurrentZoneState();
  }

  private syncCurrentZoneState(): void {
    const zone = this.currentZone;
    if (!zone) return;

    const powerReady = this.generatorOn || this.directorsPass;

    if (this.directorsPass) {
      for (const item of zone.interactables) {
        if ((item.kind === 'note' || item.kind === 'item' || item.kind === 'battery') && !item.collected) {
          item.collected = true;
          item.mesh.visible = false;
          item.hitBox.layers.disableAll();
        }
      }
      for (const door of zone.swingingDoors) {
        if (door.locked) {
          door.locked = false;
          door.interactable.label = door.interactable.label.replace(' [Locked]', '');
          door.interactable.subLabel = door.isOpen ? 'Close Door' : 'Open Door';
        }
      }
    }

    const genItem = zone.interactables.find((i) => i.id === 'gen_main');
    if (genItem) {
      genItem.label = powerReady
        ? 'Auxiliary Diesel Generator [RUNNING]'
        : 'Auxiliary Diesel Generator [OFFLINE]';
      genItem.subLabel = powerReady
        ? 'Unstable Backup Power Active — Wall Switches Enabled'
        : 'Pull Crank Lever to Restore Emergency Building Power';
      const pilotMat = genItem.mesh.userData.pilotMat as THREE.MeshBasicMaterial | undefined;
      if (pilotMat) {
        pilotMat.color.setHex(powerReady ? 0x34d399 : 0x7f1d1d);
      }
      const leverMesh = genItem.mesh.userData.leverMesh as THREE.Object3D | undefined;
      if (leverMesh) {
        leverMesh.rotation.x = powerReady ? -0.45 : 0.45;
      }
    }

    for (const sw of zone.lightSwitches) {
      const breakerReady =
        !sw.requiresBreakerId || this.solvedPuzzles.has(sw.requiresBreakerId) || this.directorsPass;
      if (!powerReady && sw.requiresGenerator) {
        sw.interactable.subLabel = 'Power Out — Start Backup Generator (East Alcove)';
      } else if (!breakerReady) {
        sw.interactable.subLabel = 'Requires Service Spine Breaker Power';
      } else {
        sw.interactable.subLabel = sw.isOn ? 'Turn Lights OFF' : 'Turn Lights ON';
      }
    }

    const hasWard1 =
      this.inventoryItems.has('item_ward1_key') ||
      this.unlockedDoors.has('door_ward1_enter') ||
      this.directorsPass;
    const ward1Portal = zone.interactables.find((i) => i.id === 'door_ward1_enter');
    if (ward1Portal && hasWard1) {
      ward1Portal.label = 'Ward 01 Male';
      ward1Portal.subLabel = 'Enter Ward 01 Male';
    }

    const hasWard2 =
      this.inventoryItems.has('item_ward2_key') ||
      this.unlockedDoors.has('door_ward2_enter') ||
      this.directorsPass;
    const ward2Portal = zone.interactables.find((i) => i.id === 'door_ward2_enter');
    if (ward2Portal && hasWard2) {
      ward2Portal.label = 'Ward 02 Female';
      ward2Portal.subLabel = 'Enter Ward 02 Female';
    }

    const hasPrison =
      this.inventoryItems.has('item_prison_key') ||
      this.unlockedDoors.has('door_prison_enter') ||
      this.unlockedDoors.has('swing_prison_door') ||
      this.directorsPass;
    const prisonPortal = zone.interactables.find((i) => i.id === 'door_prison_enter');
    if (prisonPortal && hasPrison) {
      prisonPortal.label = 'Prisoner Detention Block';
      prisonPortal.subLabel = 'Enter Cells 1–8, Control Booth & Sanatory';
    }

    const serviceReady = this.solvedPuzzles.has('service_breaker') || this.directorsPass;
    const keypadReady = this.solvedPuzzles.has('keypad_autopsy') || this.directorsPass;
    const hasAutopsyKey = this.inventoryItems.has('item_autopsy_key') || this.directorsPass;
    const autopsyReady =
      this.unlockedDoors.has('door_autopsy_enter') ||
      (serviceReady && keypadReady && hasAutopsyKey) ||
      this.directorsPass;
    const autopsyPortal = zone.interactables.find((i) => i.id === 'door_autopsy_enter');
    if (autopsyPortal && autopsyReady) {
      autopsyPortal.label = 'Autopsy & Prepare Room';
      autopsyPortal.subLabel = 'Enter Autopsy Wing & Room Z';
    }

    const mortuaryReady =
      this.unlockedDoors.has('door_mortuary_enter') ||
      this.inventoryItems.has('item_mortuary_key') ||
      this.directorsPass;
    const mortuaryPortal = zone.interactables.find((i) => i.id === 'door_mortuary_enter');
    if (mortuaryPortal && mortuaryReady) {
      mortuaryPortal.label = 'Mortuary 01 & Cold Storage';
      mortuaryPortal.subLabel = 'Enter Mortuary 01';
    }

    const hasExit = this.inventoryItems.has('item_exit_key') || this.directorsPass;
    const exitDoor = zone.interactables.find((i) => i.id === 'door_entrance_exit');
    if (exitDoor && hasExit) {
      exitDoor.label = 'Main Entrance Exit Doors';
      exitDoor.subLabel = 'Exit & Complete Floor 1X Survey';
    }

    const breakerCabinet = zone.interactables.find((i) => i.id === 'breaker_service_cabinet');
    if (breakerCabinet) {
      const brkPilot = breakerCabinet.mesh.userData.pilotMat as THREE.MeshBasicMaterial | undefined;
      if (brkPilot) {
        brkPilot.color.setHex(serviceReady ? 0x62e894 : 0xe06d44);
      }
      if (serviceReady) {
        breakerCabinet.subLabel = 'Main Relay: ENERGIZED';
      } else if (this.inventoryItems.has('item_relay_fuse')) {
        breakerCabinet.subLabel = 'Install 30A Fuse & Set Main Relay (I UP · II DN · III UP)';
      }
    }

    const elevPanel = zone.interactables.find((i) => i.id === 'elevator_floor_panel');
    if (elevPanel) {
      const hasKey = this.inventoryItems.has('item_elevator_key');
      elevPanel.subLabel =
        this.directorsPass || (powerReady && hasKey)
          ? 'Engage Lift to Floor 2X (Mental Wards & Admin)'
          : !powerReady
            ? 'Requires Backup Generator Power (East Utility Plant)'
            : 'Requires 2F Elevator Override Key (Utility Plant Bench)';
    }

    const keypad = zone.interactables.find((i) => i.id === 'keypad_autopsy');
    if (keypad) {
      const kLed = keypad.mesh.userData.ledMat as THREE.MeshBasicMaterial | undefined;
      if (kLed) {
        kLed.color.setHex(keypadReady ? 0x5ee090 : 0xd98e3b);
      }
      keypad.subLabel = !serviceReady
        ? 'Offline — Energize Service Spine Breaker Cabinet First'
        : keypadReady
          ? 'Code 4812 Verified'
          : 'Enter 4-Digit Code (Doctor Room 3 Board)';
    }
  }

  public directorWarpToWing(wingId: FloorWingWarpId): void {
    if (!this.directorsPass || !this.isPlaying) return;
    const target = WING_WARP_COORDS[wingId];
    if (!target) return;
    this.audio.resume();
    this.prologueActive = false;
    this.prologueCaption = null;
    this.zoneTransition = null;
    this.elevatorRide = null;
    this.audio.playUiSound('unlock');
    if (wingId === 'ward1') {
      this.firstFloorReturnPos.set(-13.35, 1.65, 5.2);
      this.firstFloorReturnYaw = -Math.PI / 2;
    } else if (wingId === 'ward2') {
      this.firstFloorReturnPos.set(13.35, 1.65, 3.2);
      this.firstFloorReturnYaw = Math.PI / 2;
    } else if (wingId === 'prison') {
      this.firstFloorReturnPos.set(-16.1, 1.65, -9.8);
      this.firstFloorReturnYaw = -Math.PI / 2;
    } else if (wingId === 'autopsy') {
      this.firstFloorReturnPos.set(8.15, 1.65, -37.5);
      this.firstFloorReturnYaw = Math.PI / 2;
    } else if (wingId === 'cold_storage') {
      this.firstFloorReturnPos.set(8.15, 1.65, -19.5);
      this.firstFloorReturnYaw = Math.PI / 2;
    } else if (wingId === 'basement') {
      this.firstFloorReturnPos.set(24.0, -1.95, -15.3);
      this.firstFloorReturnYaw = Math.PI;
    } else if (
      wingId === 'second_floor' ||
      wingId === 'second_floor_psych' ||
      wingId === 'second_floor_wards'
    ) {
      this.firstFloorReturnPos.set(5.4, 1.65, 8.3);
      this.firstFloorReturnYaw = Math.PI / 2;
    }
    if (this.zoneId !== target.zone) {
      this.loadZone(target.zone, false);
    }
    this.playerPos.set(target.pos[0], target.pos[1], target.pos[2]);
    this.yaw = target.yaw;
    this.pitch = 0;
    this.cutBanner = `${ZONE_METADATA[target.zone].title.toUpperCase()} // ${target.label.toUpperCase()}`;
    this.cutBannerTimer = 1.8;
    this.manualCutTear = 0.22;
    this.showWhisper(`Director’s Pass warp: ${target.label}.`);
    this.isPaused = false;
    this.saveCheckpoint();
    this.requestPointerLock();
    this.emitHud();
  }

  public setDirectorsPass(enabled: boolean): void {
    this.directorsPass = enabled;
    try {
      localStorage.setItem(DIRECTORS_PASS_STORAGE_KEY, enabled ? 'true' : 'false');
    } catch {
      // Ignore storage quota issues
    }
    if (enabled) {
      this.grantDirectorsPassAccess();
      this.battery = 100;
      this.batteryReloading = false;
      this.audio.playUiSound('unlock');
      if (this.isPlaying) {
        this.showWhisper('Director’s Pass active: all doors unlocked, all logs & gear granted.');
      }
    } else {
      this.audio.playUiSound('click');
      if (this.isPlaying) {
        this.showWhisper('Director’s Pass disabled.');
      }
    }
    this.saveCheckpoint();
    this.emitHud();
  }

  public redeemDirectorCode(code: string): boolean {
    if (code.trim().toLowerCase() === DIRECTORS_PASS_CODE) {
      this.setDirectorsPass(true);
      return true;
    }
    this.audio.playUiSound('locked');
    return false;
  }

  public reloadBatteryCell(): void {
    if (this.batteryReloading) return;
    if (this.directorsPass) {
      this.battery = 100;
      this.showWhisper('Director’s Pass active: unlimited camcorder power.');
      this.emitHud();
      return;
    }
    if (this.spareCells <= 0) {
      this.audio.playUiSound('locked');
      this.showWhisper('No spare NiCd cells remaining.');
      return;
    }
    if (this.battery >= 92) {
      this.showWhisper('Betamovie battery cell is already charged.');
      return;
    }
    this.batteryReloading = true;
    this.batteryReloadTimer = 0;
    this.batteryReloadStartPct = this.battery;
    this.preReloadFlashlight = this.flashlightOn;
    this.preReloadHeavyTorch = this.heavyTorchOn;
    this.preReloadNightVision = this.nightVisionOn;
    this.flashlightOn = false;
    this.heavyTorchOn = false;
    this.nightVisionOn = false;
    this.audio.playUiSound('click');
    this.showWhisper('Swapping spare NiCd battery cell...');
    this.emitHud();
  }

  private isRawVisualsActive(): boolean {
    return this.directorsPass && Boolean(this.settings.rawVisuals);
  }

  public updateSettings(next: GameSettings): void {
    this.settings = {
      ...next,
      difficulty: normalizeDifficulty(next.difficulty),
      rawVisuals: Boolean(next.rawVisuals),
    };
    this.audio.setMasterVolume(next.masterVolume);
    this.vhsPipeline.uniforms.uGrain.value = next.vhsGrain;
    if (this.isRawVisualsActive()) {
      this.cutBanner = null;
      this.manualCutTear = 0;
      this.sprintFovOffset = 0;
      this.rollBank = 0;
    }
    if (this.isPlaying) {
      this.saveCheckpoint();
    }
    this.emitHud();
  }

  public startNewGame(): void {
    this.audio.init();
    this.audio.resume();
    this.isPlaying = true;
    this.isPaused = false;
    this.battery = 100;
    this.spareCells = 3;
    this.batteryReloading = false;
    this.flashlightOn = true;
    this.heavyTorchOn = false;
    this.nightVisionOn = false;
    this.zoomLevel = 1.0;
    this.targetZoom = 1.0;
    this.stamina = 100;
    this.sprintExhausted = false;
    this.elapsedTapeSeconds = 0;

    this.collectedNotes.clear();
    this.inventoryItems.clear();
    this.unlockedDoors.clear();
    this.solvedPuzzles.clear();
    this.visitedChapters.clear();
    this.breakerState = [false, false, false];
    this.generatorOn = false;
    this.hauntCueTimer = 14;
    this.activeLightSwitches = new Set();
    this.manuallyOffCircuits.clear();

    if (this.directorsPass) {
      this.grantDirectorsPassAccess();
    }

    this.loadZone('first_floor', true);
    this.firstFloorReturnPos.set(2.8, 1.65, 10.8);
    this.firstFloorReturnYaw = 0;
    this.zoneTransition = null;
    this.prologueActive = true;
    this.prologueTimer = 0;
    this.prologueCaption = 'FLOOR 1X // ST. LUKE’S HOSPITAL — POWER OUTAGE SURVEY';
    this.chapterCard = null;
    this.onboardingStep = -1;

    this.saveCheckpoint();
    this.requestPointerLock();
    this.emitHud();
  }

  public resumeSavedGame(): boolean {
    try {
      const raw = localStorage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return false;
      const save = JSON.parse(raw) as SaveData;
      this.audio.init();
      this.audio.resume();

      const validZone: ZoneId =
        save.zone === 'ward_01' ||
        save.zone === 'ward_02' ||
        save.zone === 'prison' ||
        save.zone === 'autopsy' ||
        save.zone === 'mortuary' ||
        save.zone === 'basement' ||
        save.zone === 'second_floor'
          ? save.zone
          : 'first_floor';

      this.battery = THREE.MathUtils.clamp(save.battery ?? 100, 10, 100);
      this.spareCells = Math.max(0, save.spareCells ?? 2);
      this.elapsedTapeSeconds = Math.max(0, save.elapsedTapeSeconds ?? 0);
      this.flashlightOn = save.flashlightOn ?? true;
      this.heavyTorchOn = Boolean(save.heavyTorchOn);
      this.nightVisionOn = Boolean(save.nightVisionOn);
      this.collectedNotes = new Set(save.collectedNotes ?? []);
      this.inventoryItems = new Set(save.inventoryItems ?? []);
      this.unlockedDoors = new Set(save.unlockedDoors ?? []);
      this.solvedPuzzles = new Set(save.solvedPuzzles ?? []);
      this.visitedChapters = new Set(
        (save.visitedChapters ?? []).filter(
          (z): z is ZoneId =>
            z === 'first_floor' ||
            z === 'ward_01' ||
            z === 'ward_02' ||
            z === 'prison' ||
            z === 'autopsy' ||
            z === 'mortuary' ||
            z === 'basement' ||
            z === 'second_floor'
        )
      );
      this.breakerState = save.breakerState ?? [false, false, false];
      this.generatorOn = Boolean(save.generatorOn);
      this.activeLightSwitches = new Set(save.activeLightSwitches ?? []);
      this.manuallyOffCircuits.clear();
      if (save.difficulty) {
        const syncedDifficulty = normalizeDifficulty(save.difficulty);
        if (syncedDifficulty !== this.settings.difficulty) {
          this.settings = { ...this.settings, difficulty: syncedDifficulty };
          this.callbacks.onSettingsSync?.(this.settings);
        }
      }
      if (save.directorsPass) {
        this.directorsPass = true;
      }
      if (this.directorsPass) {
        this.grantDirectorsPassAccess();
      }

      if (Array.isArray(save.returnPos) && save.returnPos.length === 3) {
        this.firstFloorReturnPos.set(save.returnPos[0], save.returnPos[1], save.returnPos[2]);
        this.firstFloorReturnYaw = save.returnYaw ?? 0;
      } else if (validZone === 'ward_01') {
        this.firstFloorReturnPos.set(-13.35, 1.65, 5.2);
        this.firstFloorReturnYaw = -Math.PI / 2;
      } else if (validZone === 'ward_02') {
        this.firstFloorReturnPos.set(13.35, 1.65, 3.2);
        this.firstFloorReturnYaw = Math.PI / 2;
      } else if (validZone === 'prison') {
        this.firstFloorReturnPos.set(-16.1, 1.65, -9.8);
        this.firstFloorReturnYaw = -Math.PI / 2;
      } else if (validZone === 'autopsy') {
        this.firstFloorReturnPos.set(8.15, 1.65, -37.5);
        this.firstFloorReturnYaw = Math.PI / 2;
      } else if (validZone === 'mortuary') {
        this.firstFloorReturnPos.set(8.15, 1.65, -19.5);
        this.firstFloorReturnYaw = Math.PI / 2;
      } else if (validZone === 'basement') {
        this.firstFloorReturnPos.set(24.0, -1.95, -15.3);
        this.firstFloorReturnYaw = Math.PI;
      } else if (validZone === 'second_floor') {
        this.firstFloorReturnPos.set(5.4, 1.65, 8.3);
        this.firstFloorReturnYaw = Math.PI / 2;
      } else {
        this.firstFloorReturnPos.set(2.8, 1.65, 10.8);
        this.firstFloorReturnYaw = 0;
      }

      this.isPlaying = true;
      this.isPaused = false;
      this.prologueActive = false;
      this.prologueCaption = null;
      this.zoneTransition = null;
      this.batteryReloading = false;
      this.batteryReloadTimer = 0;
      this.keys.clear();
      this.touchMoveF = 0;
      this.touchMoveR = 0;
      this.touchSprinting = false;
      this.hoveredInteractable = null;
      this.zoomLevel = 1.0;
      this.targetZoom = 1.0;
      this.stamina = 100;
      this.sprintExhausted = false;
      this.cutBanner = null;
      this.cutBannerTimer = 0;
      this.chapterCard = null;
      this.chapterCardTimer = 0;
      this.onboardingStep = -1;

      this.loadZone(validZone, false);
      if (Array.isArray(save.playerPos) && save.playerPos.length === 3) {
        const [sx, sy, sz] = save.playerPos;
        const inNwPatientConnector = sx >= -12.7 && sx <= -9.9 && sz >= -15.5 && sz < -1.8;
        const inNwPatientBay = sx >= -17.3 && sx <= -5.3 && sz >= -33.5 && sz < -15.5;
        const inBasementStairwell = sx >= 22.8 && sx <= 25.2 && sz <= -10.1 && sz >= -16.4;
        if (
          validZone === 'first_floor' &&
          !inNwPatientConnector &&
          !inNwPatientBay &&
          !inBasementStairwell &&
          (sx < -17.4 ||
            (sx < -14.8 && (sz > 0.4 || sz < -13.0)) ||
            (sx >= -14.8 && sx < -8.8 && sz < -1.8))
        ) {
          this.playerPos.set(-16.1, 1.65, -0.65);
          this.yaw = 0;
          this.pitch = 0;
        } else if (validZone === 'first_floor' && sx >= 18.5 && sx <= 29.5 && sz > 0.3 && sz <= 2.2) {
          this.playerPos.set(24.0, 1.65, -1.6);
          this.yaw = save.yaw ?? 0;
          this.pitch = save.pitch ?? 0;
        } else if (validZone === 'first_floor' && sz < -46.5) {
          this.playerPos.set(8.2, 1.65, -37.5);
          this.yaw = save.yaw ?? 0;
          this.pitch = save.pitch ?? 0;
        } else {
          this.playerPos.set(sx, sy, sz);
          this.yaw = save.yaw ?? 0;
          this.pitch = save.pitch ?? 0;
        }
      }
      this.showWhisper(`Resumed at ${ZONE_METADATA[validZone].title}.`);
      this.requestPointerLock();
      this.emitHud();
      return true;
    } catch {
      return false;
    }
  }

  public returnToTitle(): void {
    this.isPlaying = false;
    this.isPaused = false;
    this.prologueActive = false;
    this.prologueCaption = null;
    this.zoneTransition = null;
    this.batteryReloading = false;
    this.batteryReloadTimer = 0;
    this.keys.clear();
    this.touchMoveF = 0;
    this.touchMoveR = 0;
    this.touchSprinting = false;
    this.hoveredInteractable = null;
    this.zoomLevel = 1.0;
    this.targetZoom = 1.0;
    this.stamina = 100;
    this.sprintExhausted = false;
    this.activeWhisper = null;
    this.activeWhisperTimer = 0;
    this.cutBanner = null;
    this.cutBannerTimer = 0;
    this.chapterCard = null;
    this.chapterCardTimer = 0;
    this.onboardingStep = -1;
    this.exitPointerLock();
    this.loadZone('first_floor', true);
    this.emitHud();
  }

  public setPaused(paused: boolean): void {
    this.isPaused = paused;
    if (paused) {
      this.keys.clear();
      this.exitPointerLock();
    }
    this.emitHud();
  }

  public getCollectedNotes(): string[] {
    return Array.from(this.collectedNotes);
  }

  public getBreakerState(_puzzleId: string): [boolean, boolean, boolean] {
    return [...this.breakerState] as [boolean, boolean, boolean];
  }

  public updateBreaker(puzzleId: string, next: [boolean, boolean, boolean]): boolean {
    this.audio.playUiSound('breaker_flip');
    if (puzzleId === 'service_breaker') {
      this.breakerState = [...next] as [boolean, boolean, boolean];
      const solved = next[0] === true && next[1] === false && next[2] === true;
      if (solved && !this.solvedPuzzles.has('service_breaker')) {
        this.solvedPuzzles.add('service_breaker');
        if (this.generatorOn || this.directorsPass) {
          this.activeLightSwitches.add('circuit_autopsy');
          this.activeLightSwitches.add('circuit_mortuary');
          this.manuallyOffCircuits.delete('circuit_autopsy');
          this.manuallyOffCircuits.delete('circuit_mortuary');
        }
        this.audio.playUiSound('unlock');
        if (this.currentZone) {
          const brk = this.currentZone.interactables.find((i) => i.id === 'breaker_service_cabinet');
          if (brk) {
            brk.subLabel = 'Main Relay: ENERGIZED';
          }
        }
        this.syncCurrentZoneState();
        this.showWhisper(
          'Main Relay energized! Autopsy Wing Keypad, Autopsy Wing, Room Z, Mortuary 01 & Cold Storage powered.'
        );
        this.saveCheckpoint();
        this.emitHud();
      }
      return solved;
    }
    return false;
  }

  public solveKeypad(puzzleId: string): void {
    if (puzzleId === 'keypad_autopsy') {
      this.solvedPuzzles.add('keypad_autopsy');
      this.audio.playUiSound('unlock');
      this.syncCurrentZoneState();
      this.showWhisper('Autopsy Wing Keypad verified (4812). Proceed to the Autopsy Wing doors.');
      this.saveCheckpoint();
      this.emitHud();
    }
  }

  private loadZone(zoneId: ZoneId, useDefaultSpawn: boolean): void {
    if (this.currentZone) {
      this.scene.remove(this.currentZone.root);
      this.currentZone.dispose();
      this.currentZone = null;
    }

    this.zoneId = zoneId;
    const built = buildZoneWorld(
      zoneId,
      this.textures,
      {
        collectedNotes: this.collectedNotes,
        inventoryItems: this.inventoryItems,
        unlockedDoors: this.unlockedDoors,
        solvedPuzzles: this.solvedPuzzles,
        activeLightSwitches: this.activeLightSwitches,
        generatorOn: this.generatorOn || this.directorsPass,
        directorsPass: this.directorsPass,
      },
      this.isSoftwareGl
    );
    this.currentZone = built;
    this.scene.add(built.root);
    this.secondFloorHaunts = [];
    this.eegGlanceTimer = 0;
    this.ward2bGlanceTimer = 0;
    if (zoneId === 'second_floor') {
      built.root.traverse((obj) => {
        if (obj.userData?.hauntSilhouette) {
          this.secondFloorHaunts.push(obj);
        }
      });
    }

    this.ambientLight.intensity = built.ambientIntensity;
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.density = built.fogDensity;
    }

    if (useDefaultSpawn) {
      this.playerPos.copy(built.spawnPos);
      this.yaw = built.spawnYaw;
      this.pitch = 0;
    }

    this.syncCurrentZoneState();
    this.hoveredInteractable = null;
  }

  private saveCheckpoint(): void {
    if (!this.isPlaying) return;
    const data: SaveData = {
      zone: this.zoneId,
      playerPos: [this.playerPos.x, this.playerPos.y, this.playerPos.z],
      yaw: this.yaw,
      pitch: this.pitch,
      returnPos: [this.firstFloorReturnPos.x, this.firstFloorReturnPos.y, this.firstFloorReturnPos.z],
      returnYaw: this.firstFloorReturnYaw,
      battery: Math.round(this.battery),
      spareCells: this.spareCells,
      elapsedTapeSeconds: Math.floor(this.elapsedTapeSeconds),
      flashlightOn: this.flashlightOn,
      heavyTorchOn: this.heavyTorchOn,
      nightVisionOn: this.nightVisionOn,
      collectedNotes: Array.from(this.collectedNotes),
      inventoryItems: Array.from(this.inventoryItems),
      unlockedDoors: Array.from(this.unlockedDoors),
      solvedPuzzles: Array.from(this.solvedPuzzles),
      visitedChapters: Array.from(this.visitedChapters),
      breakerState: [...this.breakerState] as [boolean, boolean, boolean],
      activeLightSwitches: Array.from(this.activeLightSwitches),
      generatorOn: this.generatorOn,
      directorsPass: this.directorsPass,
      difficulty: this.settings.difficulty,
    };
    try {
      localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Ignore storage quota issues
    }
  }

  private showWhisper(text: string, duration = 4.4): void {
    this.activeWhisper = text;
    this.activeWhisperTimer = duration;
    this.emitHud();
  }

  private interactWith(item: WorldInteractable): void {
    if (item.collected) return;

    if (item.kind === 'note') {
      const noteId = item.targetId || item.id;
      this.collectedNotes.add(noteId);
      item.collected = true;
      item.mesh.visible = false;
      item.hitBox.layers.disableAll();
      this.audio.playUiSound('tape_insert');
      const noteObj = NOTES.find((n) => n.id === noteId);
      this.showWhisper(`Logged ${noteObj ? noteObj.code : 'Record'}: ${noteObj ? noteObj.title : item.label}`);
      this.setPaused(true);
      this.callbacks.onOpenModal({
        type: 'archive',
        initialNoteId: noteId,
        initialTab: 'records',
      });
      this.saveCheckpoint();
      this.emitHud();
      return;
    }

    if (item.kind === 'battery') {
      this.spareCells += 1;
      this.inventoryItems.add(item.id);
      item.collected = true;
      item.mesh.visible = false;
      item.hitBox.layers.disableAll();
      this.audio.playUiSound('battery_load');
      this.showWhisper(`Collected NiCd cell (${this.spareCells} spare). Press [R] to swap.`);
      this.saveCheckpoint();
      this.emitHud();
      return;
    }

    if (item.kind === 'item') {
      this.inventoryItems.add(item.id);
      item.collected = true;
      item.mesh.visible = false;
      item.hitBox.layers.disableAll();
      this.audio.playUiSound('unlock');

      const pickupMessages: Record<string, string> = {
        item_opd_key: 'Collected OPD Room Key — unlocks OPD Room west of Reception.',
        item_ward1_key: 'Collected Ward 01 Key — unlocks Ward 01 Male (South-West Wing).',
        item_nurses_card: 'Collected Nurses’ Station Keycard — unlocks Nurses’ Station Records (East).',
        item_ward2_key: 'Collected Ward 02 Key — unlocks Ward 02 Female (South-East Wing).',
        item_prison_key: 'Collected Prisoner Block Gate Key — unlocks Prisoner Patients Cells (NW).',
        item_med_card: 'Collected Medicine Storage Keycard — unlocks Medicine Storage Room 01.',
        item_relay_fuse: 'Collected 30A Main Relay Fuse — bring to North Service Spine Breaker Cabinet.',
        item_heavy_torch: 'Collected Heavy Inspection Torch — toggle high-output beam with [Q].',
        item_autopsy_key: 'Collected Autopsy Wing Passkey — pair with keypad 4812 & breaker power.',
        item_mortuary_key: 'Collected Mortuary 01 Key — unlocks Mortuary 01 (North-East Wing).',
        item_cold_key: 'Collected Cold Storage Key — unlocks Cold Storage (Eastern Terminus).',
        item_exit_key: 'Collected Main Entrance Exit Key — return to the South Entrance doors to finish.',
        item_elevator_key: 'Collected 2F Elevator Override Key — use the Patient Elevator panel once building power is restored.',
        item_2f_director_key: 'Collected Director’s Suite Brass Key — unlocks Medical Director’s Office (2F Central Admin).',
      };

      if (item.id === 'item_heavy_torch') {
        this.heavyTorchOn = true;
      }
      this.showWhisper(pickupMessages[item.id] ?? `Collected ${item.label.replace('Collect ', '')}.`);
      this.syncCurrentZoneState();
      this.saveCheckpoint();
      this.emitHud();
      return;
    }

    if (item.kind === 'generator') {
      if (this.generatorOn || this.directorsPass) {
        this.audio.playUiSound('click');
        this.showWhisper('Auxiliary Diesel Generator is already running (building power unstable).');
        return;
      }
      this.generatorOn = true;
      this.activeLightSwitches.add('circuit_generator');
      this.activeLightSwitches.add('circuit_lobby');
      this.manuallyOffCircuits.delete('circuit_generator');
      this.manuallyOffCircuits.delete('circuit_lobby');
      this.audio.playUiSound('alarm_klaxon');
      if (this.currentZone) {
        for (const sw of this.currentZone.lightSwitches) {
          if (sw.circuitId === 'circuit_lobby' || sw.circuitId === 'circuit_generator') {
            sw.isOn = true;
            sw.leverPivot.rotation.x = 0.55;
            sw.indicatorMat.color.setHex(0xf5ecd5);
            sw.interactable.subLabel = 'Turn Lights OFF';
          } else if (!sw.requiresBreakerId || this.solvedPuzzles.has(sw.requiresBreakerId)) {
            sw.indicatorMat.color.setHex(0x3b2220);
          }
        }
        for (const fl of this.currentZone.flickerLights) {
          if (
            !fl.permanentlyDead &&
            (fl.circuitId === 'circuit_generator' || fl.circuitId === 'circuit_lobby')
          ) {
            fl.active = true;
            fl.cutoutTimer = 0;
          }
        }
      }
      this.syncCurrentZoneState();
      this.showWhisper(
        'Backup Generator cranked! Lobby & corridor power restored — circuits are erratic and burnt bulbs remain dead.'
      );
      this.saveCheckpoint();
      this.emitHud();
      return;
    }

    if (item.kind === 'light_switch') {
      const sw = this.currentZone?.lightSwitches.find((s) => s.id === item.id);
      if (!sw) return;
      if (sw.requiresGenerator && !this.generatorOn && !this.directorsPass) {
        this.audio.playUiSound('locked');
        this.showWhisper(
          'Building power is out — start the Auxiliary Diesel Generator in the East Utility Alcove.'
        );
        return;
      }
      if (
        sw.requiresBreakerId &&
        !this.solvedPuzzles.has(sw.requiresBreakerId) &&
        !this.directorsPass
      ) {
        this.audio.playUiSound('locked');
        this.showWhisper('No power — install 30A Fuse & energize Service Spine Breaker Cabinet.');
        return;
      }
      sw.isOn = !sw.isOn;
      if (sw.isOn) {
        this.activeLightSwitches.add(sw.circuitId);
        this.manuallyOffCircuits.delete(sw.circuitId);
      } else {
        this.activeLightSwitches.delete(sw.circuitId);
        this.manuallyOffCircuits.add(sw.circuitId);
      }
      sw.leverPivot.rotation.x = sw.isOn ? 0.55 : -0.55;
      sw.indicatorMat.color.setHex(sw.isOn ? 0xf5ecd5 : 0x3b2220);
      sw.interactable.subLabel = sw.isOn ? 'Turn Lights OFF' : 'Turn Lights ON';
      if (this.currentZone) {
        for (const fl of this.currentZone.flickerLights) {
          if (fl.circuitId === sw.circuitId && !fl.permanentlyDead) {
            fl.active = sw.isOn;
            fl.cutoutTimer = 0;
          }
        }
      }
      this.audio.playUiSound('breaker_flip');
      this.showWhisper(`${sw.interactable.label}: ${sw.isOn ? 'ON' : 'OFF'}.`);
      this.saveCheckpoint();
      this.emitHud();
      return;
    }

    if (item.kind === 'swing_door') {
      const door = this.currentZone?.swingingDoors.find((d) => d.id === item.id);
      if (!door) return;
      this.handleSwingingDoor(door);
      return;
    }

    if (item.kind === 'cell_gate') {
      const doorId = item.targetId || item.id;
      const door = this.currentZone?.slidingDoors.find((d) => d.id === doorId);
      if (!door) return;
      door.isOpen = !door.isOpen;
      door.targetSlide = door.isOpen ? door.slideDist : 0;
      door.collider.active = !door.isOpen;
      door.interactable.subLabel = door.isOpen ? 'Slide Cell Gate Close' : 'Slide Cell Gate Open';
      this.audio.playUiSound(door.isOpen ? 'unlock' : 'click');
      this.showWhisper(`${door.interactable.label} ${door.isOpen ? 'slides open' : 'locks shut'}.`);
      this.emitHud();
      return;
    }

    if (item.kind === 'elevator_door') {
      const doorId = item.targetId || item.id;
      const door = this.currentZone?.slidingDoors.find((d) => d.id === doorId);
      if (!door) return;
      door.isOpen = !door.isOpen;
      door.targetSlide = door.isOpen ? door.slideDist : 0;
      door.collider.active = !door.isOpen;
      door.interactable.subLabel = door.isOpen ? 'Close Elevator Doors' : 'Open Elevator Doors';
      this.audio.playUiSound(door.isOpen ? 'elevator_gate' : 'click');
      if (door.isOpen) {
        if (this.zoneId === 'second_floor') {
          this.showWhisper('Elevator doors slide open into Floor 2X Lobby.');
        } else if (this.directorsPass || (this.generatorOn && this.inventoryItems.has('item_elevator_key'))) {
          this.showWhisper('Patient Elevator doors open — Floor 2X hoist is energized.');
        } else if (this.generatorOn) {
          this.showWhisper('Patient Elevator doors open — Floor 2 keyswitch requires the 2F Override Key.');
        } else {
          this.showWhisper('Pried Patient Elevator doors open — building power is out.');
        }
      }
      this.emitHud();
      return;
    }

    if (item.kind === 'elevator_panel') {
      if (this.elevatorRide || this.zoneTransition) return;
      if (this.zoneId === 'first_floor') {
        if (!this.directorsPass && !this.generatorOn) {
          this.audio.playUiSound('locked');
          this.showWhisper('Elevator hoist offline — start the Auxiliary Diesel Generator in the East Utility Plant.');
          return;
        }
        if (!this.directorsPass && !this.inventoryItems.has('item_elevator_key')) {
          this.audio.playUiSound('locked');
          this.showWhisper('Floor 2 keyswitch locked — find the 2F Elevator Override Key on the Utility Plant workbench.');
          return;
        }
      }

      // Close cab doors and begin mechanical lift transition
      const doorId = this.zoneId === 'second_floor' ? 'sliding_elevator_door_2f' : 'sliding_elevator_door';
      const door = this.currentZone?.slidingDoors.find((d) => d.id === doorId);
      if (door && door.isOpen) {
        door.isOpen = false;
        door.targetSlide = 0;
        door.collider.active = true;
        door.interactable.subLabel = 'Open Elevator Doors';
      }
      this.hoveredInteractable = null;
      this.audio.playUiSound('elevator_gate');
      const targetZone: ZoneId = this.zoneId === 'second_floor' ? 'first_floor' : 'second_floor';
      if (targetZone === 'second_floor') {
        this.firstFloorReturnPos.set(5.4, 1.65, 8.3);
        this.firstFloorReturnYaw = Math.PI / 2;
      }
      this.elevatorRide = {
        timer: 0,
        duration: 2.15,
        humPlayed: false,
        switched: false,
        targetZone,
        shakeY: 0,
        shakeRoll: 0,
      };
      this.showWhisper(targetZone === 'second_floor' ? 'Ascending to Floor 2X...' : 'Descending to Floor 1X...');
      this.emitHud();
      return;
    }

    if (item.kind === 'keypad') {
      if (!this.solvedPuzzles.has('service_breaker') && !this.directorsPass) {
        this.audio.playUiSound('locked');
        this.showWhisper('Keypad offline — energize the Service Spine Breaker Cabinet first.');
        return;
      }
      this.audio.playUiSound('click');
      this.setPaused(true);
      this.callbacks.onOpenModal({
        type: 'keypad',
        puzzleId: 'keypad_autopsy',
        label: 'Autopsy Wing Keypad',
        expectedCode: '4812',
        hint: '4-digit code displayed on the Pathology Board in Doctor Room 3 (Neurology)',
      });
      return;
    }

    if (item.kind === 'breaker') {
      if (!this.inventoryItems.has('item_relay_fuse') && !this.directorsPass) {
        this.audio.playUiSound('locked');
        this.showWhisper('Relay socket empty — find the 30A Main Relay Fuse in Cell Guards Room.');
        return;
      }
      this.audio.playUiSound('click');
      this.setPaused(true);
      this.callbacks.onOpenModal({
        type: 'breaker',
        puzzleId: 'service_breaker',
        title: 'North Service Spine Breaker Cabinet',
        description:
          '30A Fuse installed. Set the three main breakers per Medicine Storage LOG-07 (I UP · II DN · III UP) to energize the Autopsy Wing, Room Z, Mortuary 01, and Cold Storage.',
        solution: [true, false, true],
        energizedLabel: 'Main Relay: ENERGIZED',
        offlineLabel: 'Main Relay: STANDBY',
      });
      return;
    }

    if (item.kind === 'door') {
      this.handleExitPortal(item);
    }
  }

  private handleSwingingDoor(door: SwingingDoor): void {
    if (door.locked) {
      const req = door.requiredItem;
      if (this.directorsPass || (req && this.inventoryItems.has(req))) {
        door.locked = false;
        this.unlockedDoors.add(door.id);
        door.interactable.label = door.interactable.label.replace(' [Locked]', '');
        this.audio.playUiSound('unlock');
        this.showWhisper(`Unlocked ${door.interactable.label}.`);
      } else {
        this.audio.playUiSound('locked');
        this.showWhisper(door.interactable.subLabel || 'Door is locked.');
        return;
      }
    }

    door.isOpen = !door.isOpen;
    const swingDir = door.swingDir ?? 1;
    door.targetAngle = door.isOpen ? 1.48 * swingDir : 0;
    door.collider.active = !door.isOpen;
    door.interactable.subLabel = door.isOpen ? 'Close Door' : 'Open Door';
    this.audio.playUiSound('click');
    this.saveCheckpoint();
    this.emitHud();
  }

  private beginZoneTransition(
    targetZone: ZoneId,
    targetPos?: THREE.Vector3,
    targetYaw?: number,
    cutBannerText?: string,
    whisperText?: string,
    triggerChapter = false
  ): void {
    if (this.zoneTransition) return;
    this.hoveredInteractable = null;
    this.manualCutTear = 0.24;
    this.zoneTransition = {
      phase: 'out',
      timer: 0,
      durationOut: 0.2,
      durationIn: 0.22,
      targetZone,
      targetPos,
      targetYaw,
      cutBannerText,
      whisperText,
      triggerChapter,
    };
  }

  private handleExitPortal(item: WorldInteractable): void {
    if (this.zoneTransition) return;

    if (item.id === 'door_entrance_exit') {
      const hasExitKey = this.inventoryItems.has('item_exit_key') || this.directorsPass;
      if (!hasExitKey) {
        this.audio.playUiSound('locked');
        this.showWhisper('Main Entrance Exit locked — retrieve the Main Entrance Exit Key from Cold Storage.');
        return;
      }
      this.audio.playUiSound('unlock');
      this.setPaused(true);
      this.callbacks.onOpenModal({
        type: 'complete',
        notesFound: this.collectedNotes.size,
        timeSeconds: Math.floor(this.elapsedTapeSeconds),
        doorsUnlocked: this.unlockedDoors.size,
      });
      return;
    }

    if (item.id === 'door_ward1_enter') {
      const hasAccess =
        this.directorsPass ||
        this.unlockedDoors.has('door_ward1_enter') ||
        this.inventoryItems.has('item_ward1_key');
      if (!hasAccess) {
        this.audio.playUiSound('locked');
        this.showWhisper('Ward 01 Male locked — retrieve the Ward 01 Key from the OPD Room.');
        return;
      }
      const firstUnlock = !this.unlockedDoors.has('door_ward1_enter');
      this.unlockedDoors.add('door_ward1_enter');
      this.audio.playUiSound(firstUnlock ? 'unlock' : 'click');
      this.firstFloorReturnPos.set(-13.35, 1.65, 5.2);
      this.firstFloorReturnYaw = -Math.PI / 2;
      this.beginZoneTransition(
        'ward_01',
        undefined,
        undefined,
        'WARD 01 MALE // 8-BED BAY & BATH WING',
        firstUnlock
          ? 'Unlocked Ward 01 Male. Search the nursing desk for the Nurses’ Station Keycard.'
          : 'Entered Ward 01 Male.',
        true
      );
      return;
    }

    if (item.id === 'door_ward2_enter') {
      const hasAccess =
        this.directorsPass ||
        this.unlockedDoors.has('door_ward2_enter') ||
        this.inventoryItems.has('item_ward2_key');
      if (!hasAccess) {
        this.audio.playUiSound('locked');
        this.showWhisper('Ward 02 Female locked — find the Ward 02 Key in Nurses’ Station Records.');
        return;
      }
      const firstUnlock = !this.unlockedDoors.has('door_ward2_enter');
      this.unlockedDoors.add('door_ward2_enter');
      this.audio.playUiSound(firstUnlock ? 'unlock' : 'click');
      this.firstFloorReturnPos.set(13.35, 1.65, 3.2);
      this.firstFloorReturnYaw = Math.PI / 2;
      this.beginZoneTransition(
        'ward_02',
        undefined,
        undefined,
        'WARD 02 FEMALE // 8-BED BAY & BATH WING',
        firstUnlock
          ? 'Unlocked Ward 02 Female. Search the nursing desk for the Medicine Storage Keycard.'
          : 'Entered Ward 02 Female.',
        true
      );
      return;
    }

    if (item.id === 'door_prison_enter') {
      const hasAccess =
        this.directorsPass ||
        this.unlockedDoors.has('door_prison_enter') ||
        this.unlockedDoors.has('swing_prison_door') ||
        this.inventoryItems.has('item_prison_key');
      if (!hasAccess) {
        this.audio.playUiSound('locked');
        this.showWhisper('Prisoner Block locked — find the Prisoner Block Gate Key in Nurses’ Station Records.');
        return;
      }
      const firstUnlock = !this.unlockedDoors.has('door_prison_enter');
      this.unlockedDoors.add('door_prison_enter');
      this.audio.playUiSound(firstUnlock ? 'unlock' : 'click');
      this.firstFloorReturnPos.set(-16.1, 1.65, -9.8);
      this.firstFloorReturnYaw = -Math.PI / 2;
      this.beginZoneTransition(
        'prison',
        undefined,
        undefined,
        'PRISONER BLOCK // CELLS 1-8, GUARDS & SANATORY',
        firstUnlock
          ? 'Unlocked Prisoner Detention Block. Search the glass Guards Control Booth for the 30A Relay Fuse & Heavy Torch.'
          : 'Entered Prisoner Detention Block.',
        true
      );
      return;
    }

    if (item.id === 'door_autopsy_enter') {
      if (!this.directorsPass && !this.unlockedDoors.has('door_autopsy_enter')) {
        if (!this.solvedPuzzles.has('service_breaker')) {
          this.audio.playUiSound('locked');
          this.showWhisper('Autopsy Wing unpowered — energize the Service Spine Breaker Cabinet first.');
          return;
        }
        if (!this.solvedPuzzles.has('keypad_autopsy')) {
          this.audio.playUiSound('locked');
          this.showWhisper('Autopsy Wing keypad locked — enter code 4812 beside the door.');
          return;
        }
        if (!this.inventoryItems.has('item_autopsy_key')) {
          this.audio.playUiSound('locked');
          this.showWhisper('Autopsy Wing locked — find the Autopsy Wing Passkey in Medicine Storage Room 01.');
          return;
        }
      }
      const firstUnlock = !this.unlockedDoors.has('door_autopsy_enter');
      this.unlockedDoors.add('door_autopsy_enter');
      this.audio.playUiSound(firstUnlock ? 'unlock' : 'click');
      this.firstFloorReturnPos.set(8.15, 1.65, -37.5);
      this.firstFloorReturnYaw = Math.PI / 2;
      this.beginZoneTransition(
        'autopsy',
        undefined,
        undefined,
        'AUTOPSY WING // PREPARE ROOM & ROOM Z',
        firstUnlock
          ? 'Unlocked Autopsy & Prepare Room. Inspect Room Z for the Mortuary 01 Key.'
          : 'Entered Autopsy Wing.',
        true
      );
      return;
    }

    if (item.id === 'door_mortuary_enter') {
      const hasAccess =
        this.directorsPass ||
        this.unlockedDoors.has('door_mortuary_enter') ||
        this.inventoryItems.has('item_mortuary_key');
      if (!hasAccess) {
        this.audio.playUiSound('locked');
        this.showWhisper('Mortuary 01 locked — retrieve the Mortuary 01 Key from Room Z (Autopsy Wing).');
        return;
      }
      const firstUnlock = !this.unlockedDoors.has('door_mortuary_enter');
      this.unlockedDoors.add('door_mortuary_enter');
      this.audio.playUiSound(firstUnlock ? 'unlock' : 'click');
      this.firstFloorReturnPos.set(8.15, 1.65, -19.5);
      this.firstFloorReturnYaw = Math.PI / 2;
      this.beginZoneTransition(
        'mortuary',
        undefined,
        undefined,
        'MORTUARY 01 // COLD STORAGE',
        firstUnlock
          ? 'Unlocked Mortuary 01. Find the Cold Storage Key to breach the freezer chamber.'
          : 'Entered Mortuary 01.',
        true
      );
      return;
    }

    if (item.id === 'door_ward1_exit') {
      this.audio.playUiSound('click');
      const retPos = this.firstFloorReturnPos.clone();
      const retYaw = this.firstFloorReturnYaw;
      this.beginZoneTransition(
        'first_floor',
        retPos,
        retYaw,
        'FLOOR 1X // WEST CORRIDOR',
        'Returned to First Floor West Corridor.'
      );
      return;
    }

    if (item.id === 'door_ward2_exit') {
      this.audio.playUiSound('click');
      const retPos = this.firstFloorReturnPos.clone();
      const retYaw = this.firstFloorReturnYaw;
      this.beginZoneTransition(
        'first_floor',
        retPos,
        retYaw,
        'FLOOR 1X // EAST CORRIDOR',
        'Returned to First Floor East Corridor.'
      );
      return;
    }

    if (item.id === 'door_prison_exit') {
      this.audio.playUiSound('click');
      const retPos = this.firstFloorReturnPos.clone();
      const retYaw = this.firstFloorReturnYaw;
      this.beginZoneTransition(
        'first_floor',
        retPos,
        retYaw,
        'FLOOR 1X // WEST CORRIDOR',
        'Returned to Floor 1X West Corridor.'
      );
      return;
    }

    if (item.id === 'door_basement_enter') {
      this.unlockedDoors.add('door_basement_enter');
      this.audio.playUiSound('click');
      this.firstFloorReturnPos.set(24.0, -1.95, -15.3);
      this.firstFloorReturnYaw = Math.PI;
      this.beginZoneTransition(
        'basement',
        undefined,
        undefined,
        'HOSPITAL BASEMENT // BOILER, TUNNELS & LAUNDRY',
        'Descended stairwell into the Hospital Sub-Level Basement.',
        true
      );
      return;
    }

    if (item.id === 'door_basement_exit') {
      this.audio.playUiSound('click');
      const retPos = this.firstFloorReturnPos.clone();
      const retYaw = this.firstFloorReturnYaw;
      this.beginZoneTransition(
        'first_floor',
        retPos,
        retYaw,
        'FLOOR 1X // POWER & UTILITY PLANT',
        'Ascended stairwell to Floor 1X Power & Utility Plant.'
      );
      return;
    }

    if (item.id === 'door_autopsy_exit' || item.id === 'door_mortuary_exit') {
      this.audio.playUiSound('click');
      const retPos = this.firstFloorReturnPos.clone();
      const retYaw = this.firstFloorReturnYaw;
      this.beginZoneTransition(
        'first_floor',
        retPos,
        retYaw,
        'FLOOR 1X // NORTH SERVICE SPINE',
        'Returned to Floor 1X North Service Spine.'
      );
    }
  }

  private resolveAreaLabel(x: number, z: number): string {
    if (this.zoneId === 'ward_01') {
      return x < -11.0 ? 'Ward 1 Bathrooms' : 'Ward 01 Male';
    }
    if (this.zoneId === 'ward_02') {
      return x > 11.0 ? 'Ward 2 Bathrooms' : 'Ward 02 Female';
    }
    if (this.zoneId === 'prison') {
      if (x < -14.0) return 'Cell Guards Control Booth';
      if (x >= 4.6 && z >= 3.2) return 'Prisoner Sanatory Room';
      if (z <= -3.2) {
        if (x < -9.5) return 'Solitary Cell 5';
        if (x < -5.0) return 'Cell 6';
        if (x < -0.5) return 'Cell 7';
        return 'Cell 8';
      }
      if (z >= 3.2) {
        if (x < -9.5) return 'Cell 4';
        if (x < -5.0) return 'Cell 3';
        if (x < -0.5) return 'Cell 2';
        return 'Cell 1';
      }
      if (x >= 4.0) return 'East Entry Hall';
      return 'Grand Cell Hall';
    }
    if (this.zoneId === 'autopsy') {
      return x > 5.0 ? 'Room Z Observation Office' : 'Autopsy & Prepare Room';
    }
    if (this.zoneId === 'mortuary') {
      return x > 4.0 ? 'Cold Storage Freezer' : 'Mortuary 01';
    }
    if (this.zoneId === 'basement') {
      if (x >= 15.6 && z >= -1.35 && z <= 1.35) return 'Stairwell to Floor 1X';
      if (x >= 13.5 && z >= -3.2 && z <= 3.2) return 'Basement Stairwell Landing';
      if (x >= -2.0 && z >= -3.2 && z <= 3.2) return 'Main Pipe Spine';
      if (x < -9.5 && z <= -8.0) return 'Clinical Incinerator Alcove';
      if (x < -2.0) return 'Central Boiler & Chiller Plant';
      if (x >= 2.0 && z > 3.2) return 'Central Laundry & Linen Chute';
      if (x >= 10.0 && z < -8.0) return 'Basement Archive & Supply Vault';
      if (x >= 10.0 && z < -3.2) return 'Basement Maintenance Shop';
      return 'Sub-Level Pipe & Sump Tunnels';
    }
    if (this.zoneId === 'second_floor') {
      if (x >= 6.2 && x <= 8.6 && z >= 7.2 && z <= 9.4) return '2F Patient Elevator Cab';
      if (x >= -6.2 && x <= 6.2 && z >= 5.0) return '2F Elevator Lobby & Reception';
      if (x >= -7.5 && x <= 1.6 && z <= -9.5) return 'Medical Director’s Executive Suite';
      if (x >= -7.5 && x <= 1.6 && z < -2.0) return 'Stenography & Typist Pool';
      if (x > 1.6 && x <= 9.0 && z < -2.0) return 'Records & Billing Archive';
      if (x >= 23.0 && z < -1.5) return 'EEG Examination & Restraint Bay';
      if (x >= 23.0) return 'EEG Observation Control Room';
      if (x > 9.0 && z < -0.5) {
        if (x < 13.6) return 'Psychiatry · Dr. Vance’s Office';
        if (x < 18.2) return 'Psychiatry · Dr. Kessler’s Office';
        return 'Psychiatry · Dr. Mercer’s Office';
      }
      if (x > 9.0) return 'East Psychiatry Suite Corridor';
      if (x < -25.0) return '2F Hydrotherapy Alcove';
      if (x < -10.5 && z < -4.5) {
        if (z <= -11.2) return 'Ward 2B Seclusion Cells (North)';
        if (z >= -7.6 && x < -20.0) return 'Seclusion Cell 2B-4';
        if (z >= -7.6 && x < -15.0) return 'Restraint & Linen Closet';
        return 'Ward 2B Seclusion Corridor';
      }
      if (x < -10.5) return 'Ward 2A Acute Observation Bay';
      if (x < -7.5) return 'Mental Wards Security Airlock';
      return '2F Central Administrative Spine';
    }

    if (z >= 7.2) {
      if (x < -6.2) return 'Entrance Waiting Alcove (West)';
      if (x >= 6.2 && x <= 8.6 && z <= 9.4) return 'Patient Elevator (Out of Service)';
      if (x > 6.2) return 'Entrance Waiting Alcove (East)';
      return 'Entrance · Waiting Seats';
    }

    if (x >= 22.8 && x <= 25.2 && z < -10.1 && z >= -16.4) {
      return 'Basement Stairwell (Utility Plant)';
    }

    if (x >= 18.5 && x <= 29.5 && z >= -10.1 && z <= 0.4) {
      return 'Power & Utility Plant';
    }

    if (z >= 0.4 && z < 7.2) {
      if (x >= -4.6 && x <= 4.6 && z <= 6.8) return 'Reception (Glass Admissions)';
      if (x >= -12.4 && x <= -6.4 && z <= 4.8) return 'OPD Room';
      if (x >= 6.4 && x <= 12.4 && z <= 4.8) return 'Nurses’ Station Records';
      if (x >= -14.8 && x <= 14.8) return 'Corridor (6ft Wide)';
    }

    if (x >= 14.8 && z >= -1.8 && z <= 0.4) {
      return 'East Service Corridor';
    }

    if (x >= -17.4 && x < -14.8 && z >= -13.0 && z < -1.8) {
      return 'Prisoner Block Vestibule';
    }

    if (x >= -17.4 && x <= 14.8 && z >= -1.8 && z < 0.4) {
      return 'Corridor (6ft Wide)';
    }

    if (x >= -12.7 && x <= -9.9 && z >= -33.5 && z < -1.8) {
      return 'Patient Wing Corridor';
    }

    if (x >= -17.3 && x < -12.7 && z >= -33.5 && z <= -15.5) {
      if (z > -20.0) return 'Patient Room 1';
      if (z > -24.5) return 'Patient Room 2';
      if (z > -29.0) return 'Patient Room 3';
      return 'Patient Room 4';
    }

    if (x > -9.9 && x <= -5.3 && z >= -33.5 && z <= -15.5) {
      if (z > -20.0) return 'Patient Room 5';
      if (z > -24.5) return 'Patient Room 6';
      if (z > -29.0) return 'Patient Room 7';
      return 'Patient Room 8';
    }

    if (x > -8.8 && x <= 7.0 && z < -1.8 && z >= -14.0) {
      if (z <= -7.5) return 'Medicine Storage Room 01';
      if (x < -4.85) return 'Doctor Room 1 (Diagnostics)';
      if (x < -0.9) return 'Doctor Room 2 (Radiology)';
      if (x < 3.05) return 'Doctor Room 3 (Neurology)';
      return 'Doctor Room 4 (Cardiology)';
    }

    if (x > 7.0 && x <= 9.4 && z < -1.8 && z >= -46.5) return 'North Service Spine';

    return 'Corridor (6ft Wide)';
  }

  private computeFloorYAt(x: number, z: number): number {
    if (this.zoneId === 'first_floor' && x >= 22.8 && x <= 25.2 && z <= -10.1 && z >= -16.4) {
      const t = THREE.MathUtils.clamp((-10.1 - z) / 4.8, 0, 1);
      return -3.6 * t;
    }
    if (this.zoneId === 'basement' && x >= 15.6 && x <= 24.5 && z >= -1.35 && z <= 1.35) {
      const t = THREE.MathUtils.clamp((x - 15.6) / 6.4, 0, 1);
      return 3.6 * t;
    }
    return 0;
  }

  private computeTargetEyeY(): number {
    return this.computeFloorYAt(this.playerPos.x, this.playerPos.z) + 1.65;
  }

  private isPositionBlocked(x: number, z: number, colliders: AabbCollider[]): boolean {
    const r = 0.34;
    for (const c of colliders) {
      if (!c.active) continue;
      if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) {
        return true;
      }
    }
    return false;
  }

  private resolveFloorSurface(x: number, z: number): FloorSurface {
    const zone = this.currentZone;
    if (!zone) return 'tile';
    for (const sz of zone.surfaceZones) {
      if (x >= sz.minX && x <= sz.maxX && z >= sz.minZ && z <= sz.maxZ) {
        return sz.surface;
      }
    }
    return zone.defaultSurface;
  }

  private isPlayerInLitRoom(): boolean {
    const zone = this.currentZone;
    if (!zone) return false;
    for (const fl of zone.flickerLights) {
      if (fl.permanentlyDead || fl.light.intensity <= 0.25) continue;
      if (fl.roomBounds) {
        for (const b of fl.roomBounds) {
          if (
            this.playerPos.x >= b.minX &&
            this.playerPos.x <= b.maxX &&
            this.playerPos.z >= b.minZ &&
            this.playerPos.z <= b.maxZ
          ) {
            return true;
          }
        }
      } else if (fl.light.position.distanceTo(this.playerPos) < 9.5) {
        return true;
      }
    }
    return false;
  }

  private updatePlayer(dt: number): void {
    const zone = this.currentZone;
    if (!zone) return;

    let moveF = this.touchMoveF;
    let moveR = this.touchMoveR;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveF += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveF -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveR += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveR -= 1;

    const len = Math.hypot(moveF, moveR);
    if (len > 1) {
      moveF /= len;
      moveR /= len;
    }

    const wantSprint =
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprinting) &&
      len > 0.1 &&
      !this.sprintExhausted;

    if (wantSprint && !this.directorsPass) {
      this.stamina = Math.max(0, this.stamina - dt * 22);
      if (this.stamina <= 0.5) {
        this.sprintExhausted = true;
      }
    } else {
      this.stamina = Math.min(100, this.stamina + dt * 26);
      if (this.sprintExhausted && this.stamina >= 28) {
        this.sprintExhausted = false;
      }
    }

    const speed = wantSprint ? 5.6 : 3.55;
    _forwardVec.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    _rightVec.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    const dx = (_forwardVec.x * moveF + _rightVec.x * moveR) * speed * dt;
    const dz = (_forwardVec.z * moveF + _rightVec.z * moveR) * speed * dt;

    let movedDist = 0;
    if (Math.abs(dx) > 0.0001) {
      const nx = this.playerPos.x + dx;
      if (!this.isPositionBlocked(nx, this.playerPos.z, zone.colliders)) {
        movedDist += Math.abs(dx);
        this.playerPos.x = nx;
      }
    }
    if (Math.abs(dz) > 0.0001) {
      const nz = this.playerPos.z + dz;
      if (!this.isPositionBlocked(this.playerPos.x, nz, zone.colliders)) {
        movedDist += Math.abs(dz);
        this.playerPos.z = nz;
      }
    }

    const targetEyeY = this.computeTargetEyeY();
    if (movedDist > 0.0005) {
      this.bobPhase += dt * (wantSprint ? 13.5 : 8.5);
      this.stepDistAccum += movedDist;
      const stepStride = wantSprint ? 1.75 : 1.35;
      if (this.stepDistAccum >= stepStride) {
        this.stepDistAccum = 0;
        const surface = this.resolveFloorSurface(this.playerPos.x, this.playerPos.z);
        this.audio.playFootstep(
          surface,
          { x: this.playerPos.x, y: this.playerPos.y - 1.65, z: this.playerPos.z },
          wantSprint ? 0.36 : 0.22
        );
      }
    }
    const bobOffset = movedDist > 0.0005 ? Math.sin(this.bobPhase) * (wantSprint ? 0.048 : 0.028) : 0;
    this.playerPos.y = THREE.MathUtils.damp(this.playerPos.y, targetEyeY + bobOffset, 12, dt);

    const targetFovOff = wantSprint && !this.isRawVisualsActive() ? 5.5 : 0;
    this.sprintFovOffset = THREE.MathUtils.damp(this.sprintFovOffset, targetFovOff, 8, dt);

    let yawDiff = this.yaw - this.prevYawForBank;
    if (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    if (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.prevYawForBank = this.yaw;
    const targetBank = this.isRawVisualsActive()
      ? 0
      : THREE.MathUtils.clamp(yawDiff * 1.4, -0.04, 0.04);
    this.rollBank = THREE.MathUtils.damp(this.rollBank, targetBank, 10, dt);
  }

  private updateBatteryAndOptics(dt: number): void {
    if (this.batteryReloading) {
      this.batteryReloadTimer += dt;
      const p = THREE.MathUtils.clamp(this.batteryReloadTimer / this.batteryReloadDuration, 0, 1);
      this.battery = THREE.MathUtils.lerp(this.batteryReloadStartPct, 100, p);
      if (this.batteryReloadTimer >= this.batteryReloadDuration) {
        this.batteryReloading = false;
        this.batteryReloadTimer = 0;
        this.battery = 100;
        this.spareCells = Math.max(0, this.spareCells - 1);
        this.flashlightOn = this.preReloadFlashlight;
        this.heavyTorchOn = this.preReloadHeavyTorch;
        this.nightVisionOn = this.preReloadNightVision;
        this.audio.playUiSound('battery_load');
        this.showWhisper(`NiCd cell installed (${this.spareCells} spare remaining).`);
        this.saveCheckpoint();
        this.emitHud();
      }
    } else if (!this.directorsPass) {
      const diffMult = DIFFICULTY_CONFIG[this.settings.difficulty].batteryDrainMult;
      let drain = 0.05;
      if (this.flashlightOn) drain += 0.34;
      if (this.heavyTorchOn) drain += 0.52;
      if (this.nightVisionOn) drain += 0.42;
      this.battery = Math.max(0, this.battery - drain * diffMult * dt);
      if (this.battery <= 0.1) {
        this.flashlightOn = false;
        this.heavyTorchOn = false;
        this.nightVisionOn = false;
      }
    } else {
      this.battery = 100;
    }

    this.zoomLevel = THREE.MathUtils.damp(this.zoomLevel, this.targetZoom, 10, dt);
    const baseFov = 68 / this.zoomLevel + this.sprintFovOffset;
    if (Math.abs(this.camera.fov - baseFov) > 0.05) {
      this.camera.fov = baseFov;
      this.camera.updateProjectionMatrix();
    }

    const shakeY = this.elevatorRide ? this.elevatorRide.shakeY : 0;
    const shakeRoll = this.elevatorRide ? this.elevatorRide.shakeRoll : 0;
    this.camera.position.set(this.playerPos.x, this.playerPos.y + shakeY, this.playerPos.z);
    this.camera.rotation.set(this.pitch, this.yaw, this.rollBank + shakeRoll);

    this.camera.getWorldDirection(_forwardVec);
    this.camcorderSpot.position.copy(this.playerPos);
    this.camcorderSpillSpot.position.copy(this.playerPos);
    this.heavyTorchSpot.position.copy(this.playerPos);
    this.heavyTorchSpill.position.copy(this.playerPos);
    this.camcorderTarget.position.copy(this.playerPos).addScaledVector(_forwardVec, 6.0);
    this.camcorderFillLight.position.copy(this.playerPos).addScaledVector(_forwardVec, 0.4);

    const lowFactor = this.battery < 10 && !this.directorsPass ? 0.55 + Math.random() * 0.45 : 1.0;
    this.camcorderSpot.intensity = this.flashlightOn ? 7.8 * lowFactor : 0;
    this.camcorderSpillSpot.intensity = this.flashlightOn ? 2.4 * lowFactor : 0;
    this.camcorderFillLight.intensity = this.flashlightOn
      ? 1.05 * lowFactor
      : this.heavyTorchOn
        ? 0.55 * lowFactor
        : 0;

    this.heavyTorchSpot.intensity = this.heavyTorchOn ? 14.5 * lowFactor : 0;
    this.heavyTorchSpill.intensity = this.heavyTorchOn ? 4.2 * lowFactor : 0;
  }

  private updateWorldAnimations(dt: number): void {
    const zone = this.currentZone;
    if (!zone) return;

    for (const d of zone.swingingDoors) {
      d.currentAngle = THREE.MathUtils.damp(d.currentAngle, d.targetAngle, 10, dt);
      d.pivot.rotation.y = d.baseRotY + d.currentAngle;
      if (d.secondPivot && d.secondBaseRotY !== undefined) {
        d.secondPivot.rotation.y = d.secondBaseRotY - d.currentAngle;
      }
    }

    for (const sd of zone.slidingDoors) {
      sd.currentSlide = THREE.MathUtils.damp(sd.currentSlide, sd.targetSlide, 8, dt);
      if (sd.axis === 'z') {
        sd.leftLeaf.position.z = sd.leftClosedCoord - sd.currentSlide;
        if (sd.rightLeaf && sd.rightClosedCoord !== undefined) {
          sd.rightLeaf.position.z = sd.rightClosedCoord + sd.currentSlide;
        }
      } else {
        sd.leftLeaf.position.x = sd.leftClosedCoord - sd.currentSlide;
        if (sd.rightLeaf && sd.rightClosedCoord !== undefined) {
          sd.rightLeaf.position.x = sd.rightClosedCoord + sd.currentSlide;
        }
      }
    }

    const raw = this.isRawVisualsActive();
    const powerOnline = this.generatorOn || this.directorsPass;
    let nearbyLit = false;

    for (const fl of zone.flickerLights) {
      const canRunFull = !fl.permanentlyDead && fl.active && (!fl.requiresGenerator || powerOnline);
      const isSwitchedOff = Boolean(fl.circuitId && this.manuallyOffCircuits.has(fl.circuitId));
      const canEmergencyGlow =
        !fl.permanentlyDead &&
        !canRunFull &&
        !isSwitchedOff &&
        (fl.emergencyIntensity ?? 0) > 0;

      if (!canRunFull && !canEmergencyGlow) {
        fl.light.intensity = 0;
        if (fl.bulbMat) {
          fl.bulbMat.color.setHex(0x0b0d0e);
        }
        continue;
      }

      if (canEmergencyGlow) {
        const w = Math.sin(this.elapsed * (fl.speed * 0.65) + fl.phase);
        fl.light.intensity = (fl.emergencyIntensity ?? 0.6) * (0.9 + w * 0.08);
        if (fl.bulbMat) {
          fl.bulbMat.color.setHex(fl.litColorHex ?? 0xf6ebd2).multiplyScalar(0.32);
        }
        if (fl.light.intensity > 0.25 && fl.light.position.distanceTo(this.playerPos) < 11.5) {
          nearbyLit = true;
        }
        continue;
      }

      if ((fl.cutoutTimer ?? 0) > 0) {
        fl.cutoutTimer = Math.max(0, (fl.cutoutTimer ?? 0) - dt);
        fl.light.intensity = 0;
        if (fl.bulbMat) {
          fl.bulbMat.color.setHex(0x0b0d0e);
        }
        continue;
      }

      if (fl.unstableFlicker && this.isPlaying && !raw) {
        fl.nextCutoutCooldown = (fl.nextCutoutCooldown ?? 16) - dt;
        if (fl.nextCutoutCooldown <= 0) {
          fl.cutoutTimer = 3.2 + Math.random() * 9.5;
          fl.nextCutoutCooldown = 14 + Math.random() * 28;
          if (fl.light.position.distanceTo(this.playerPos) < 14) {
            this.audio.playSpatialCue('static_pop', fl.light.position, 0.55);
          }
          fl.light.intensity = 0;
          if (fl.bulbMat) {
            fl.bulbMat.color.setHex(0x0b0d0e);
          }
          continue;
        }
      }

      if (fl.strobePulse) {
        if (raw) {
          fl.light.intensity = fl.baseIntensity * 0.7;
          if (fl.bulbMat) {
            fl.bulbMat.color.setHex(fl.litColorHex ?? 0xff3b30);
          }
        } else {
          const pulse = Math.pow(Math.max(0, Math.sin(this.elapsed * fl.speed)), 6);
          fl.light.intensity = fl.baseIntensity * (0.14 + pulse * 0.92);
          if (fl.bulbMat) {
            fl.bulbMat.color.setHex(pulse > 0.25 ? (fl.litColorHex ?? 0xff3b30) : 0x330707);
          }
        }
      } else if (fl.steady && !fl.unstableFlicker) {
        fl.light.intensity = fl.baseIntensity;
        if (fl.bulbMat) {
          fl.bulbMat.color.setHex(fl.litColorHex ?? 0xf6ebd2).multiplyScalar(0.75);
        }
      } else {
        const w1 = Math.sin(this.elapsed * fl.speed * 2.1 + fl.phase);
        const w2 = Math.sin(this.elapsed * fl.speed * 7.4 + fl.phase * 2.3);
        const stutter = Math.sin(this.elapsed * 19.3 + fl.phase) > 0.93 ? 0.35 : 1.0;
        const mult = THREE.MathUtils.clamp((0.86 + w1 * 0.14 + w2 * 0.12) * stutter, 0.28, 1.08);
        fl.light.intensity = fl.baseIntensity * mult;
        if (fl.bulbMat) {
          fl.bulbMat.color.setHex(fl.litColorHex ?? 0xf6ebd2).multiplyScalar(0.75);
        }
      }

      if (fl.light.intensity > 0.25 && fl.light.position.distanceTo(this.playerPos) < 11.5) {
        nearbyLit = true;
      }
    }

    const targetAmb = raw ? 0.38 : !this.isPlaying ? 0.025 : nearbyLit ? 0.018 : 0.004;
    const targetEnv = raw ? 0.45 : !this.isPlaying ? 0.02 : nearbyLit ? 0.026 : 0.006;
    this.ambientLight.intensity = THREE.MathUtils.damp(this.ambientLight.intensity, targetAmb, 6, dt);
    this.scene.environmentIntensity = THREE.MathUtils.damp(
      this.scene.environmentIntensity,
      targetEnv,
      6,
      dt
    );

    if (this.isPlaying && !this.isPaused && !this.prologueActive) {
      this.hauntCueTimer -= dt;
      if (this.hauntCueTimer <= 0) {
        this.hauntCueTimer = 14 + Math.random() * 14;
        const cues: Array<
          'drip' | 'pipe_creak' | 'floorboard_creak' | 'knock' | 'whisper' | 'metal_scrape'
        > = ['drip', 'pipe_creak', 'floorboard_creak', 'knock', 'whisper', 'metal_scrape'];
        const cue = cues[Math.floor(Math.random() * cues.length)];
        const ang = Math.random() * Math.PI * 2;
        const dist = 5.5 + Math.random() * 5.5;
        this.audio.playSpatialCue(
          cue,
          {
            x: this.playerPos.x + Math.cos(ang) * dist,
            y: 1.4,
            z: this.playerPos.z + Math.sin(ang) * dist,
          },
          0.48
        );
      }
    }

    if (this.zoneId === 'second_floor' && this.isPlaying && !this.isPaused && !this.elevatorRide) {
      this.camera.getWorldDirection(_forwardVec);
      for (const haunt of this.secondFloorHaunts) {
        if (!haunt.visible) continue;
        const hid = haunt.userData.hauntId as string | undefined;
        const dist = haunt.position.distanceTo(this.playerPos);
        if (hid === 'haunt_2f_eeg') {
          const watchingThroughGlass =
            this.playerPos.x >= 22.8 &&
            this.playerPos.z >= -1.4 &&
            this.playerPos.z <= 2.2 &&
            _forwardVec.z < -0.45;
          if (watchingThroughGlass || dist < 4.5) {
            this.eegGlanceTimer += dt;
            if (this.eegGlanceTimer >= 0.45 || dist < 3.4) {
              haunt.visible = false;
              this.manualCutTear = 0.24;
              this.audio.playSpatialCue('whisper', haunt.position, 0.72);
            }
          }
        } else if (hid === 'haunt_2f_ward2b') {
          const inHall =
            this.playerPos.x <= -16.2 &&
            this.playerPos.z >= -11.4 &&
            this.playerPos.z <= -7.4 &&
            _forwardVec.x < -0.4;
          if (inHall || dist < 6.8) {
            this.ward2bGlanceTimer += dt;
            if (this.ward2bGlanceTimer >= 0.42 || dist < 5.2) {
              haunt.visible = false;
              this.manualCutTear = 0.28;
              this.audio.playSpatialCue('static_pop', haunt.position, 0.7);
              this.audio.playSpatialCue('whisper', haunt.position, 0.68);
            }
          }
        }
      }

      if (this.playerPos.x <= -13.0 && this.playerPos.z >= -12.5 && this.playerPos.z <= -6.2) {
        this.ward2bKnockTimer -= dt;
        if (this.ward2bKnockTimer <= 0) {
          this.ward2bKnockTimer = 9 + Math.random() * 9;
          const is2b4 = this.playerPos.x < -19.5;
          this.audio.playSpatialCue(
            'knock',
            { x: is2b4 ? -22.5 : -17.7, y: 1.3, z: is2b4 ? -7.6 : -11.2 },
            0.78
          );
        }
      }
    }

    if (zone.particles) {
      const posAttr = zone.particles.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const drift = (zone.particleDriftY ?? -0.014) * dt;
      for (let i = 1; i < arr.length; i += 3) {
        arr[i] += drift;
        if (arr[i] < 0.25) arr[i] = 3.4;
      }
      posAttr.needsUpdate = true;
    }
  }

  private updateInteractionRaycast(): void {
    const zone = this.currentZone;
    if (!zone || this.prologueActive) {
      this.hoveredInteractable = null;
      return;
    }

    this.raycaster.setFromCamera(_rayCenter, this.camera);
    this.raycaster.layers.set(1);
    const hits = this.raycaster.intersectObjects(zone.root.children, true);
    let found: WorldInteractable | null = null;
    let targetDist = Infinity;
    for (const hit of hits) {
      const obj = hit.object.userData.interactable as WorldInteractable | undefined;
      if (obj && !obj.collected) {
        found = obj;
        targetDist = hit.distance;
        break;
      }
    }

    if (found) {
      let secondaryPivot: THREE.Object3D | undefined;
      if (found.kind === 'swing_door') {
        const door = zone.swingingDoors.find((d) => d.interactable === found);
        secondaryPivot = door?.secondPivot;
      }

      const isSelfOrChild = (obj: THREE.Object3D): boolean => {
        let cur: THREE.Object3D | null = obj;
        while (cur) {
          if (cur === found!.mesh || (secondaryPivot && cur === secondaryPivot)) {
            return true;
          }
          cur = cur.parent;
        }
        return false;
      };

      try {
        this.raycaster.layers.set(0);
        const occHits = this.raycaster.intersectObjects(zone.root.children, true);
        for (const occHit of occHits) {
          if (occHit.distance >= targetDist - 0.06) break;
          const obj = occHit.object;
          if (obj instanceof THREE.Points) continue;
          if (obj.userData.interactable) continue;
          if (!obj.visible) continue;
          if (isSelfOrChild(obj)) continue;
          found = null;
          break;
        }
      } finally {
        this.raycaster.layers.set(1);
      }
    }

    if (found !== this.hoveredInteractable) {
      this.hoveredInteractable = found;
      this.emitHud();
    }
  }

  private updateAudioBeds(): void {
    this.camera.getWorldDirection(_forwardVec);
    _rightVec.crossVectors(_forwardVec, _upVec).normalize();
    this.audio.updateListener(this.playerPos, _forwardVec, _upVec);
    this.audio.updateAtmosphere(this.zoneId, 0.08, this.nightVisionOn);
  }

  private getObjectiveWhisper(): string {
    if (this.zoneId === 'second_floor') {
      if (!this.inventoryItems.has('item_2f_director_key')) {
        return 'Explore Psychiatry East & Ward 2B West, and search Dr. Mercer’s Office for the Director’s Suite Brass Key.';
      }
      if (!this.unlockedDoors.has('swing_2f_director_door')) {
        return 'Return to Central Admin and unlock the Medical Director’s Executive Suite.';
      }
      return 'Take the 1970s Patient Elevator back down to Floor 1X whenever ready to resume your main survey.';
    }
    if (!this.inventoryItems.has('item_opd_key')) {
      return 'Step north into Reception and collect the OPD Room Key from the desk.';
    }
    if (!this.inventoryItems.has('item_ward1_key')) {
      return 'Unlock the OPD Room (west of Reception) and collect the Ward 01 Key.';
    }
    if (!this.inventoryItems.has('item_nurses_card')) {
      return 'Unlock Ward 01 Male (South-West Wing) to collect the Nurses’ Station Keycard.';
    }
    if (!this.inventoryItems.has('item_ward2_key') || !this.inventoryItems.has('item_prison_key')) {
      return 'Unlock Nurses’ Station Records (east of Reception) for Ward 02 & Prisoner Block keys.';
    }
    if (!this.inventoryItems.has('item_med_card')) {
      return 'Unlock Ward 02 Female (South-East Wing) for the Medicine Storage Keycard.';
    }
    if (!this.inventoryItems.has('item_relay_fuse')) {
      return 'Enter Prisoner Patients Cells (NW) and search Cell Guards for the 30A Main Relay Fuse.';
    }
    if (!this.inventoryItems.has('item_autopsy_key')) {
      return 'Unlock Medicine Storage Room 01 (North Service Spine) for the Autopsy Wing Passkey.';
    }
    if (!this.solvedPuzzles.has('service_breaker')) {
      return 'Install the 30A Fuse in the North Service Spine Breaker Cabinet (I UP · II DN · III UP).';
    }
    if (!this.solvedPuzzles.has('keypad_autopsy')) {
      return 'Check Doctor Room 3 (Neurology) for the code (4812) and enter it on the Autopsy Wing Keypad.';
    }
    if (!this.inventoryItems.has('item_mortuary_key')) {
      return 'Unlock Autopsy & Prepare Room and search Room Z for the Mortuary 01 Key.';
    }
    if (!this.inventoryItems.has('item_cold_key')) {
      return 'Unlock Mortuary 01 (North-East) to collect the Cold Storage Key.';
    }
    if (!this.inventoryItems.has('item_exit_key')) {
      return 'Enter Cold Storage at the eastern terminus to retrieve the Main Entrance Exit Key.';
    }
    return 'Return to the South Entrance Exit Doors with the Exit Key to complete the Floor 1X survey.';
  }

  private getOnboardingTip(): OnboardingTipData | null {
    if (this.onboardingStep === 0) {
      return {
        stepLabel: 'GUIDE 1/3',
        title: 'Sony Betamovie Optics',
        detail: 'Walk with WASD, look with Mouse/Touch, toggle Lamp [F], IR Gain [N], and 6x Optical Zoom [Z / Right-Click].',
      };
    }
    if (this.onboardingStep === 1) {
      return {
        stepLabel: 'GUIDE 2/3',
        title: 'Floor Plan 1X Blueprint',
        detail: 'Open the Floor Plan 1X Map & Facility Logs anytime with [J]. Follow the blue doors wing by wing.',
      };
    }
    if (this.onboardingStep === 2) {
      return {
        stepLabel: 'GUIDE 3/3',
        title: 'East Wing & Cold Storage',
        detail: 'Energize the North Service Spine breaker, unlock the Autopsy Wing, Mortuary 01, Cold Storage, and return to Entrance.',
      };
    }
    return null;
  }

  private emitHud(): void {
    const meta = ZONE_METADATA[this.zoneId];
    const hasOpdKey = this.inventoryItems.has('item_opd_key') || this.directorsPass;
    const hasWard1Key = this.inventoryItems.has('item_ward1_key') || this.directorsPass;
    const hasNursesCard = this.inventoryItems.has('item_nurses_card') || this.directorsPass;
    const hasWard2Key = this.inventoryItems.has('item_ward2_key') || this.directorsPass;
    const hasPrisonKey = this.inventoryItems.has('item_prison_key') || this.directorsPass;
    const hasMedCard = this.inventoryItems.has('item_med_card') || this.directorsPass;
    const hasRelayFuse = this.inventoryItems.has('item_relay_fuse') || this.directorsPass;
    const hasHeavyTorch = this.inventoryItems.has('item_heavy_torch') || this.directorsPass;
    const hasAutopsyKey = this.inventoryItems.has('item_autopsy_key') || this.directorsPass;
    const hasMortuaryKey = this.inventoryItems.has('item_mortuary_key') || this.directorsPass;
    const hasColdKey = this.inventoryItems.has('item_cold_key') || this.directorsPass;
    const hasExitKey = this.inventoryItems.has('item_exit_key') || this.directorsPass;
    const servicePowerOn = this.solvedPuzzles.has('service_breaker') || this.directorsPass;
    const generatorOn = this.generatorOn || this.directorsPass;
    const autopsyUnlocked =
      (servicePowerOn && this.solvedPuzzles.has('keypad_autopsy') && hasAutopsyKey) || this.directorsPass;

    this.callbacks.onHudUpdate({
      isPlaying: this.isPlaying,
      isPaused: this.isPaused,
      pointerLocked: this.pointerLocked,
      zone: this.zoneId,
      zoneTitle: meta.title,
      areaLabel: this.resolveAreaLabel(this.playerPos.x, this.playerPos.z),
      battery: Math.round(this.battery),
      spareCells: this.spareCells,
      flashlightOn: this.flashlightOn,
      hasHeavyTorch,
      heavyTorchOn: this.heavyTorchOn,
      nightVisionOn: this.nightVisionOn,
      lowLightWarning: !this.isPlayerInLitRoom() && !this.flashlightOn && !this.heavyTorchOn,
      directorsPass: this.directorsPass,
      rawVisuals: this.settings.rawVisuals,
      zoomLevel: this.zoomLevel,
      stamina: Math.round(this.stamina),
      elapsedTapeSeconds: Math.floor(this.elapsedTapeSeconds),
      targetPrompt: this.hoveredInteractable ? this.hoveredInteractable.label : null,
      targetSubPrompt: this.hoveredInteractable?.subLabel ?? null,
      objectiveWhisper: this.getObjectiveWhisper(),
      whisperText: this.activeWhisper,
      collectedNotesCount: this.collectedNotes.size,
      cutBanner: this.cutBanner,
      prologueActive: this.prologueActive,
      prologueCaption: this.prologueCaption,
      chapterCard: this.chapterCard,
      onboardingTip: this.getOnboardingTip(),
      isReloadingBattery: this.batteryReloading,
      batteryReloadProgress: this.batteryReloading
        ? THREE.MathUtils.clamp(this.batteryReloadTimer / this.batteryReloadDuration, 0, 1)
        : 0,
      difficulty: this.settings.difficulty,
      generatorOn,
      hasOpdKey,
      hasWard1Key,
      hasNursesCard,
      hasWard2Key,
      hasPrisonKey,
      hasMedCard,
      hasRelayFuse,
      hasAutopsyKey,
      hasMortuaryKey,
      hasColdKey,
      hasExitKey,
      servicePowerOn,
      autopsyUnlocked,
    });
  }

  private startLoop(): void {
    const afterDraw = (cb: () => void) => {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const st = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (st === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (this.disposed) return;
      const dt = Math.min(this.clock.getDelta(), 0.08);
      this.elapsed += dt;

      if (!this.isPlaying) {
        // Title Screen architectural preview inside Entrance looking toward Reception
        const previewAngle = Math.sin(this.elapsed * 0.16) * 0.32;
        this.camera.position.set(1.8 + Math.sin(this.elapsed * 0.12) * 1.2, 1.85, 10.6);
        this.camera.rotation.set(-0.04, previewAngle, 0);
        this.camcorderSpot.position.copy(this.camera.position);
        this.camcorderSpillSpot.position.copy(this.camera.position);
        this.camera.getWorldDirection(_forwardVec);
        this.camcorderTarget.position.copy(this.camera.position).addScaledVector(_forwardVec, 6.0);
        this.camcorderSpot.intensity = 6.5;
        this.camcorderSpillSpot.intensity = 2.0;
        this.camcorderFillLight.position.copy(this.camera.position);
        this.camcorderFillLight.intensity = 1.0;
        this.updateWorldAnimations(dt);
      } else if (!this.isPaused) {
        if (this.prologueActive) {
          this.prologueTimer += dt;
          const p = THREE.MathUtils.clamp(this.prologueTimer / 3.2, 0, 1);
          this.camera.position.set(2.8, 1.65, 10.8);
          this.camera.rotation.set(THREE.MathUtils.lerp(-0.18, 0, p), 0, 0);
          this.camcorderSpot.position.copy(this.camera.position);
          this.camcorderSpillSpot.position.copy(this.camera.position);
          this.camera.getWorldDirection(_forwardVec);
          this.camcorderTarget.position.copy(this.camera.position).addScaledVector(_forwardVec, 6);
          this.camcorderFillLight.position.copy(this.camera.position).addScaledVector(_forwardVec, 0.4);
          this.camcorderSpot.intensity = 7.8;
          this.camcorderSpillSpot.intensity = 2.4;
          this.camcorderFillLight.intensity = 1.05;
          this.heavyTorchSpot.intensity = 0;
          this.heavyTorchSpill.intensity = 0;
          if (this.prologueTimer >= 3.2) {
            this.skipPrologue(false);
          }
        } else {
          this.elapsedTapeSeconds += dt;
          if (this.elevatorRide) {
            const ride = this.elevatorRide;
            ride.timer += dt;
            if (!ride.humPlayed && ride.timer >= 0.25) {
              ride.humPlayed = true;
              this.audio.playUiSound('elevator_hum');
            }
            if (!this.isRawVisualsActive() && ride.timer >= 0.22 && ride.timer < 1.78) {
              const env = Math.sin(
                THREE.MathUtils.clamp((ride.timer - 0.22) / 1.56, 0, 1) * Math.PI
              );
              ride.shakeY = Math.sin(ride.timer * 32) * 0.015 * env;
              ride.shakeRoll = Math.cos(ride.timer * 21) * 0.005 * env;
            } else {
              ride.shakeY = 0;
              ride.shakeRoll = 0;
            }
            if (!ride.switched && ride.timer >= 1.35) {
              ride.switched = true;
              this.loadZone(ride.targetZone, true);
              if (ride.targetZone === 'first_floor') {
                this.playerPos.set(7.4, 1.65, 8.3);
                this.yaw = Math.PI / 2;
                this.pitch = 0;
              }
              this.manualCutTear = 0.26;
              this.audio.playUiSound('elevator_chime');
              const destDoorId =
                ride.targetZone === 'second_floor'
                  ? 'sliding_elevator_door_2f'
                  : 'sliding_elevator_door';
              const destDoor = this.currentZone?.slidingDoors.find((d) => d.id === destDoorId);
              if (destDoor) {
                destDoor.isOpen = true;
                destDoor.targetSlide = destDoor.slideDist;
                destDoor.collider.active = false;
                destDoor.interactable.subLabel = 'Close Elevator Doors';
              }
              this.audio.playUiSound('elevator_gate');
              if (ride.targetZone === 'second_floor') {
                this.triggerChapterCard('second_floor');
              }
              this.cutBanner =
                ride.targetZone === 'second_floor'
                  ? 'FLOOR 2X // MENTAL WARDS, PSYCHIATRY & ADMIN'
                  : 'FLOOR 1X // ENTRANCE & RECEPTION';
              this.cutBannerTimer = 2.0;
              this.saveCheckpoint();
              this.emitHud();
            }
            if (ride.timer >= ride.duration) {
              const arrived2f = ride.targetZone === 'second_floor';
              this.elevatorRide = null;
              this.showWhisper(
                arrived2f
                  ? 'Arrived at Floor 2X — Mental Wards, Psychiatry & Admin.'
                  : 'Returned to Floor 1X Elevator Lobby.'
              );
            }
            this.updateBatteryAndOptics(dt);
            this.updateWorldAnimations(dt);
            this.updateAudioBeds();
          } else if (this.zoneTransition) {
            const tr = this.zoneTransition;
            tr.timer += dt;
            if (tr.phase === 'out' && tr.timer >= tr.durationOut) {
              this.loadZone(tr.targetZone, !tr.targetPos);
              if (tr.targetPos) {
                this.playerPos.copy(tr.targetPos);
                this.yaw = tr.targetYaw ?? 0;
                this.pitch = 0;
              }
              if (tr.cutBannerText) {
                this.cutBanner = tr.cutBannerText;
                this.cutBannerTimer = 2.0;
              }
              if (tr.triggerChapter) {
                this.triggerChapterCard(tr.targetZone);
              }
              if (tr.whisperText) {
                this.showWhisper(tr.whisperText);
              }
              this.manualCutTear = 0.2;
              this.saveCheckpoint();
              this.emitHud();
              tr.phase = 'in';
              tr.timer = 0;
            } else if (tr.phase === 'in' && tr.timer >= tr.durationIn) {
              this.zoneTransition = null;
              this.emitHud();
            }
            this.updateBatteryAndOptics(dt);
            this.updateWorldAnimations(dt);
            this.updateAudioBeds();
          } else {
            this.updatePlayer(dt);
            this.updateBatteryAndOptics(dt);
            this.updateWorldAnimations(dt);
            this.updateAudioBeds();

            this.raycastAccum += dt;
            if (this.raycastAccum >= 0.06) {
              this.raycastAccum = 0;
              this.updateInteractionRaycast();
            }
          }

          if (this.activeWhisperTimer > 0) {
            this.activeWhisperTimer -= dt;
            if (this.activeWhisperTimer <= 0) {
              this.activeWhisper = null;
              this.emitHud();
            }
          }
          if (this.cutBannerTimer > 0) {
            this.cutBannerTimer -= dt;
            if (this.cutBannerTimer <= 0) {
              this.cutBanner = null;
              this.emitHud();
            }
          }
          if (this.chapterCardTimer > 0) {
            this.chapterCardTimer -= dt;
            if (this.chapterCardTimer <= 0) {
              this.chapterCard = null;
              this.emitHud();
            }
          }
          if (this.onboardingStep >= 0) {
            this.onboardingStepTimer -= dt;
            if (this.onboardingStepTimer <= 0) {
              this.nextOnboardingTip();
            }
          }

          this.autosaveAccum += dt;
          if (this.autosaveAccum >= 8.0) {
            this.autosaveAccum = 0;
            this.saveCheckpoint();
          }
        }
      }

      // Sony Betamovie Analog Shader Uniforms
      this.manualCutTear = Math.max(0, this.manualCutTear - dt * 0.45);
      const raw = this.isRawVisualsActive();
      let blackout = 0;
      if (this.zoneTransition) {
        const maxBlackout = raw ? 0.25 : this.settings.reducedFlash ? 0.55 : 1.0;
        if (this.zoneTransition.phase === 'out') {
          blackout =
            THREE.MathUtils.clamp(this.zoneTransition.timer / this.zoneTransition.durationOut, 0, 1) *
            maxBlackout;
        } else {
          blackout =
            (1 -
              THREE.MathUtils.clamp(
                this.zoneTransition.timer / this.zoneTransition.durationIn,
                0,
                1
              )) *
            maxBlackout;
        }
      }
      this.vhsPipeline.uniforms.uTime.value = this.elapsed;
      this.vhsPipeline.uniforms.uNightVision.value = this.nightVisionOn ? 1 : 0;
      this.vhsPipeline.uniforms.uZoom.value = this.zoomLevel;
      this.vhsPipeline.uniforms.uTrackingTear.value = raw ? 0 : 0.025 + this.manualCutTear;
      this.vhsPipeline.uniforms.uSanityWarp.value = 0;
      this.vhsPipeline.uniforms.uFlash.value = 0;
      this.vhsPipeline.uniforms.uBlackout.value = blackout;
      this.vhsPipeline.uniforms.uLockerSlits.value = 0;

      if (raw) {
        this.renderer.setRenderTarget(null);
        this.renderer.render(this.scene, this.camera);
      } else {
        this.vhsPipeline.render(this.renderer, this.scene, this.camera);
      }

      this.hudEmitAccum += dt;
      if (this.isPlaying && this.hudEmitAccum >= 0.16) {
        this.hudEmitAccum = 0;
        this.emitHud();
      }

      if (this.isSoftwareGl) {
        afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.unbindEvents();
    this.exitPointerLock();
    if (this.currentZone) {
      this.currentZone.dispose();
    }
    if (this.envMapTex) {
      this.envMapTex.dispose();
    }
    this.textures.dispose();
    this.vhsPipeline.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
