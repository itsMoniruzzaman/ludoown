import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  HOME_STRETCH_COORDS,
  MAIN_TRACK_COORDS,
  STAR_TRACK_INDICES,
  START_TRACK_INDICES,
  YARD_SLOT_COORDS,
  getTokenBoardCoord,
} from '../engine/ludoEngine';
import { soundFX } from '../lib/soundEffects';
import type { PlayerColor, RoomPlayer } from '../types/game';

interface LudoBoard3DProps {
  players: RoomPlayer[];
  myUserId: string;
  currentTurnSeat: number | null;
  validTokenIndices: number[];
  canSelectToken: boolean;
  onSelectToken: (tokenIndex: number) => void;
}

const BOARD_WORLD_SIZE = 15; // 15x15 world units (1 unit per tile)
const BOARD_THICKNESS = 0.55;

const COLOR_HEX: Record<PlayerColor, string> = {
  red: '#e11d24',
  green: '#008a3b',
  yellow: '#facc15',
  blue: '#29a8df',
};

const PAWN_THREE_COLOR: Record<PlayerColor, number> = {
  red: 0xe11d24,
  green: 0x009944,
  yellow: 0xf5c400,
  blue: 0x1ea7e1,
};

const STACK_OFFSETS: ReadonlyArray<[number, number]> = [
  [-0.2, -0.2],
  [0.2, -0.2],
  [-0.2, 0.2],
  [0.2, 0.2],
  [0, 0],
];

function coordToWorld(row: number, col: number): { x: number; z: number } {
  return {
    x: col - 7,
    z: row - 7,
  };
}

/**
 * Generates a crisp 2048x2048 procedural Ludo King board texture on an offscreen canvas.
 */
function createLudoBoardTexture(): THREE.CanvasTexture {
  const size = 2048;
  const cell = size / 15;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // White board base
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  // Helper: draw 5-point outlined star
  const drawStar = (cx: number, cy: number, outerR: number, innerR: number) => {
    ctx.beginPath();
    for (let i = 0; i < 10; i += 1) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = (Math.PI / 5) * i - Math.PI / 2;
      const x = cx + r * Math.cos(angle);
      const y = cy + r * Math.sin(angle);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#334155';
    ctx.stroke();
  };

  // Helper: draw directional entry arrow
  const drawArrow = (
    row: number,
    col: number,
    dir: 'right' | 'down' | 'left' | 'up',
    color: string
  ) => {
    const cx = (col + 0.5) * cell;
    const cy = (row + 0.5) * cell;
    const angle =
      dir === 'right' ? 0 : dir === 'down' ? Math.PI / 2 : dir === 'left' ? Math.PI : -Math.PI / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.strokeStyle = color;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-cell * 0.25, 0);
    ctx.lineTo(cell * 0.22, 0);
    ctx.moveTo(cell * 0.05, -cell * 0.16);
    ctx.lineTo(cell * 0.22, 0);
    ctx.lineTo(cell * 0.05, cell * 0.16);
    ctx.stroke();
    ctx.restore();
  };

  // 52-square main track
  MAIN_TRACK_COORDS.forEach((coord, idx) => {
    const x = coord.col * cell;
    const y = coord.row * cell;
    let fill = '#ffffff';
    if (idx === START_TRACK_INDICES.red) fill = COLOR_HEX.red;
    else if (idx === START_TRACK_INDICES.green) fill = COLOR_HEX.green;
    else if (idx === START_TRACK_INDICES.yellow) fill = COLOR_HEX.yellow;
    else if (idx === START_TRACK_INDICES.blue) fill = COLOR_HEX.blue;

    ctx.fillStyle = fill;
    ctx.fillRect(x, y, cell, cell);

    // Subtle glossy tile inner bevel
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 2, y + 2, cell - 4, cell - 4);

    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y, cell, cell);

    if (STAR_TRACK_INDICES.has(idx)) {
      drawStar(x + cell / 2, y + cell / 2, cell * 0.34, cell * 0.15);
    }
  });

  // Entry arrows
  drawArrow(7, 0, 'right', COLOR_HEX.red);
  drawArrow(0, 7, 'down', COLOR_HEX.green);
  drawArrow(7, 14, 'left', '#b45309');
  drawArrow(14, 7, 'up', COLOR_HEX.blue);

  // Colored home stretches
  (Object.keys(HOME_STRETCH_COORDS) as PlayerColor[]).forEach((color) => {
    HOME_STRETCH_COORDS[color].forEach((coord) => {
      const x = coord.col * cell;
      const y = coord.row * cell;
      ctx.fillStyle = COLOR_HEX[color];
      ctx.fillRect(x, y, cell, cell);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, cell, cell);
    });
  });

  // Center 3x3 Home triangles
  const cx = 7.5 * cell;
  const cy = 7.5 * cell;
  const drawTri = (x1: number, y1: number, x2: number, y2: number, fill: string) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(cx, cy);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 4;
    ctx.stroke();
  };
  drawTri(6 * cell, 6 * cell, 6 * cell, 9 * cell, COLOR_HEX.red);
  drawTri(6 * cell, 6 * cell, 9 * cell, 6 * cell, COLOR_HEX.green);
  drawTri(9 * cell, 6 * cell, 9 * cell, 9 * cell, COLOR_HEX.yellow);
  drawTri(6 * cell, 9 * cell, 9 * cell, 9 * cell, COLOR_HEX.blue);

  // Four 6x6 corner yards
  const yards: Array<{ color: PlayerColor; col: number; row: number }> = [
    { color: 'red', col: 0, row: 0 },
    { color: 'green', col: 9, row: 0 },
    { color: 'yellow', col: 9, row: 9 },
    { color: 'blue', col: 0, row: 9 },
  ];

  yards.forEach(({ color, col, row }) => {
    const x = col * cell;
    const y = row * cell;
    ctx.fillStyle = COLOR_HEX[color];
    ctx.fillRect(x, y, 6 * cell, 6 * cell);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 5;
    ctx.strokeRect(x, y, 6 * cell, 6 * cell);

    // Inner sharp white yard square
    const pad = cell * 0.92;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x + pad, y + pad, 6 * cell - pad * 2, 6 * cell - pad * 2);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
    ctx.lineWidth = 4;
    ctx.strokeRect(x + pad, y + pad, 6 * cell - pad * 2, 6 * cell - pad * 2);

    // 4 colored circular bases
    YARD_SLOT_COORDS[color].forEach((slot) => {
      const sx = (slot.col + 0.5) * cell;
      const sy = (slot.row + 0.5) * cell;
      ctx.beginPath();
      ctx.arc(sx, sy, cell * 0.42, 0, Math.PI * 2);
      ctx.fillStyle = COLOR_HEX[color];
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.22)';
      ctx.lineWidth = 5;
      ctx.stroke();
    });
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/**
 * Builds a sculpted 3D glossy Ludo pawn using LatheGeometry + silver collar + invisible tap cylinder.
 */
function createPawnMesh(color: PlayerColor, tokenIndex: number): THREE.Group {
  const group = new THREE.Group();

  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.36, 0.0),
    new THREE.Vector2(0.36, 0.08),
    new THREE.Vector2(0.28, 0.16),
    new THREE.Vector2(0.18, 0.48),
    new THREE.Vector2(0.14, 0.66),
    new THREE.Vector2(0.26, 0.78),
    new THREE.Vector2(0.29, 0.92),
    new THREE.Vector2(0.22, 1.07),
    new THREE.Vector2(0.0, 1.14),
  ];

  const latheGeo = new THREE.LatheGeometry(profile, 28);
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: PAWN_THREE_COLOR[color],
    roughness: 0.16,
    metalness: 0.12,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
  });
  const body = new THREE.Mesh(latheGeo, bodyMat);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Silver metallic collar ring
  const collarGeo = new THREE.TorusGeometry(0.21, 0.045, 12, 24);
  const collarMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    metalness: 0.85,
    roughness: 0.18,
  });
  const collar = new THREE.Mesh(collarGeo, collarMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.66;
  group.add(collar);

  // Animated golden selection ring at pawn base (hidden unless selectable)
  const ringGeo = new THREE.TorusGeometry(0.46, 0.055, 12, 32);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xfde047,
    transparent: true,
    opacity: 0.95,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.05;
  ring.visible = false;
  ring.name = 'selectionRing';
  group.add(ring);

  // Generous invisible touch hit-target cylinder for effortless mobile tapping
  const hitGeo = new THREE.CylinderGeometry(0.54, 0.54, 1.45, 12);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitMesh = new THREE.Mesh(hitGeo, hitMat);
  hitMesh.position.y = 0.7;
  hitMesh.userData = { color, tokenIndex };
  hitMesh.name = 'hitTarget';
  group.add(hitMesh);

  return group;
}

interface PawnAnimState {
  color: PlayerColor;
  tokenIndex: number;
  currentProgress: number;
  targetProgress: number;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  hopT: number; // 0..1 during active hop
  isHopping: boolean;
  mesh: THREE.Group;
  selectable: boolean;
}

interface SparkParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
}

export function LudoBoard3D({
  players,
  myUserId,
  validTokenIndices,
  canSelectToken,
  onSelectToken,
}: LudoBoard3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const playersRef = useRef<RoomPlayer[]>(players);
  const myUserIdRef = useRef(myUserId);
  const validIndicesRef = useRef(validTokenIndices);
  const canSelectRef = useRef(canSelectToken);
  const onSelectRef = useRef(onSelectToken);

  const pawnsMapRef = useRef<Map<string, PawnAnimState>>(new Map());
  const spawnBurstRef = useRef<((pos: THREE.Vector3, colorHex: number) => void) | null>(null);

  useEffect(() => {
    playersRef.current = players;
    myUserIdRef.current = myUserId;
    validIndicesRef.current = validTokenIndices;
    canSelectRef.current = canSelectToken;
    onSelectRef.current = onSelectToken;

    // Update target progress & selectability flags on existing 3D pawns
    const pawnsMap = pawnsMapRef.current;
    for (const p of players) {
      const isMine = p.user_id === myUserId;
      for (let tIdx = 0; tIdx < 4; tIdx += 1) {
        const key = `${p.color}-${tIdx}`;
        const st = pawnsMap.get(key);
        if (!st) continue;
        const nextTarget = p.tokens[tIdx];
        if (nextTarget === -1 && st.targetProgress >= 0) {
          // Captured! Spawn 3D particle burst at current location
          spawnBurstRef.current?.(st.mesh.position.clone(), PAWN_THREE_COLOR[p.color]);
        }
        st.targetProgress = nextTarget;
        st.selectable = canSelectToken && isMine && validTokenIndices.includes(tIdx);
        const ring = st.mesh.getObjectByName('selectionRing');
        if (ring) ring.visible = st.selectable;
      }
    }
  }, [canSelectToken, myUserId, onSelectToken, players, validTokenIndices]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();

    // Perspective camera angled cleanly to show 3D pawn height, shadows & gold rim
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    camera.position.set(0, 22.8, 7.6);
    camera.lookAt(0, 0, 0.35);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.appendChild(renderer.domElement);

    // Rich 3-point game lighting
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x1e3a8a, 0.9);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xfff7ed, 1.35);
    dirLight.position.set(7, 22, 10);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 1024;
    dirLight.shadow.mapSize.height = 1024;
    dirLight.shadow.camera.near = 5;
    dirLight.shadow.camera.far = 45;
    const d = 10;
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    dirLight.shadow.bias = -0.0005;
    scene.add(dirLight);

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.45);
    rimLight.position.set(-10, 12, -10);
    scene.add(rimLight);

    // 3D Gold-rimmed Board Slab
    const boardGroup = new THREE.Group();
    const boardTexture = createLudoBoardTexture();

    const frameGeo = new THREE.BoxGeometry(
      BOARD_WORLD_SIZE + 0.9,
      BOARD_THICKNESS,
      BOARD_WORLD_SIZE + 0.9
    );
    const goldFrameMat = new THREE.MeshStandardMaterial({
      color: 0xf4c430,
      metalness: 0.72,
      roughness: 0.24,
    });
    const frameMesh = new THREE.Mesh(frameGeo, goldFrameMat);
    frameMesh.position.y = -BOARD_THICKNESS / 2;
    frameMesh.receiveShadow = true;
    boardGroup.add(frameMesh);

    const surfaceGeo = new THREE.PlaneGeometry(BOARD_WORLD_SIZE, BOARD_WORLD_SIZE);
    const surfaceMat = new THREE.MeshStandardMaterial({
      map: boardTexture,
      roughness: 0.35,
      metalness: 0.05,
    });
    const surfaceMesh = new THREE.Mesh(surfaceGeo, surfaceMat);
    surfaceMesh.rotation.x = -Math.PI / 2;
    surfaceMesh.position.y = 0.01;
    surfaceMesh.receiveShadow = true;
    boardGroup.add(surfaceMesh);

    scene.add(boardGroup);

    // Pawn container & sync helper
    const pawnsGroup = new THREE.Group();
    scene.add(pawnsGroup);
    const pawnsMap = new Map<string, PawnAnimState>();
    pawnsMapRef.current = pawnsMap;

    const ensurePawnsExist = () => {
      for (const p of playersRef.current) {
        const isMine = p.user_id === myUserIdRef.current;
        for (let tIdx = 0; tIdx < 4; tIdx += 1) {
          const key = `${p.color}-${tIdx}`;
          if (pawnsMap.has(key)) continue;
          const mesh = createPawnMesh(p.color, tIdx);
          const prog = p.tokens[tIdx];
          const coord = getTokenBoardCoord(p.color, tIdx, prog);
          const world = coordToWorld(coord.row, coord.col);
          mesh.position.set(world.x, 0.01, world.z);
          const selectable =
            canSelectRef.current && isMine && validIndicesRef.current.includes(tIdx);
          const ring = mesh.getObjectByName('selectionRing');
          if (ring) ring.visible = selectable;

          pawnsGroup.add(mesh);
          pawnsMap.set(key, {
            color: p.color,
            tokenIndex: tIdx,
            currentProgress: prog,
            targetProgress: prog,
            fromPos: new THREE.Vector3(world.x, 0.01, world.z),
            toPos: new THREE.Vector3(world.x, 0.01, world.z),
            hopT: 1,
            isHopping: false,
            mesh,
            selectable,
          });
        }
      }
    };
    ensurePawnsExist();

    // 3D Spark Particle Bursts
    const particles: SparkParticle[] = [];
    const sparkGeo = new THREE.SphereGeometry(0.12, 8, 8);
    spawnBurstRef.current = (pos: THREE.Vector3, colorHex: number) => {
      for (let i = 0; i < 14; i += 1) {
        const mat = new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xfde047 : colorHex });
        const m = new THREE.Mesh(sparkGeo, mat);
        m.position.copy(pos).add(new THREE.Vector3(0, 0.5, 0));
        scene.add(m);
        const angle = (Math.PI * 2 * i) / 14;
        const speed = 2.4 + Math.random() * 2.2;
        particles.push({
          mesh: m,
          vel: new THREE.Vector3(
            Math.cos(angle) * speed,
            4.2 + Math.random() * 2.5,
            Math.sin(angle) * speed
          ),
          life: 1.0,
        });
      }
    };

    // Resize handling
    const handleResize = () => {
      const w = container.clientWidth || 360;
      const h = container.clientHeight || 360;
      camera.aspect = w / h;
      // Fit full 15.9-unit board cleanly regardless of portrait/landscape aspect
      const minDim = Math.min(w, h);
      const scaleFactor = w < h ? h / minDim : 1;
      const dist = 22.8 * Math.max(1, scaleFactor * 0.92);
      camera.position.set(0, dist, dist * 0.34);
      camera.lookAt(0, 0, 0.3);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    handleResize();
    const resizeObs = new ResizeObserver(handleResize);
    resizeObs.observe(container);

    // Raycaster pointer picking for tapping 3D pawns
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    const onPointerDown = (ev: PointerEvent) => {
      if (!canSelectRef.current) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const hitTargets: THREE.Object3D[] = [];
      for (const st of pawnsMap.values()) {
        if (st.selectable) {
          const ht = st.mesh.getObjectByName('hitTarget');
          if (ht) hitTargets.push(ht);
        }
      }

      const hits = raycaster.intersectObjects(hitTargets, false);
      if (hits.length > 0) {
        const idx = hits[0].object.userData.tokenIndex as number | undefined;
        if (typeof idx === 'number') {
          onSelectRef.current(idx);
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);

    // Main 60fps 3D animation loop
    let animFrame = 0;
    let lastTime = performance.now();

    const animate = (now: number) => {
      animFrame = window.requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      ensurePawnsExist();

      // Compute stack offsets for stationary pawns sharing the same tile
      const buckets = new Map<string, PawnAnimState[]>();
      for (const st of pawnsMap.values()) {
        const coord = getTokenBoardCoord(st.color, st.tokenIndex, st.currentProgress);
        const bKey = `${coord.row.toFixed(1)}_${coord.col.toFixed(1)}`;
        const arr = buckets.get(bKey) ?? [];
        arr.push(st);
        buckets.set(bKey, arr);
      }

      for (const st of pawnsMap.values()) {
        // Start next step-by-step hop if behind target
        if (!st.isHopping && st.currentProgress !== st.targetProgress) {
          let nextStep = st.targetProgress;
          if (st.targetProgress === -1) {
            nextStep = -1;
          } else if (st.currentProgress === -1 && st.targetProgress >= 0) {
            nextStep = 0;
          } else if (st.currentProgress < st.targetProgress) {
            nextStep = st.currentProgress + 1;
          }

          const nextCoord = getTokenBoardCoord(st.color, st.tokenIndex, nextStep);
          const nextWorld = coordToWorld(nextCoord.row, nextCoord.col);
          st.fromPos.copy(st.mesh.position);
          st.fromPos.y = 0.01;
          st.toPos.set(nextWorld.x, 0.01, nextWorld.z);
          st.currentProgress = nextStep;
          st.hopT = 0;
          st.isHopping = true;
          soundFX.playTokenHop(nextStep);
        }

        if (st.isHopping) {
          st.hopT = Math.min(1, st.hopT + dt * 7.2); // ~138ms per crisp parabolic 3D hop
          st.mesh.position.lerpVectors(st.fromPos, st.toPos, st.hopT);
          st.mesh.position.y = 0.01 + Math.sin(st.hopT * Math.PI) * 0.9;
          const stretch = 1 + Math.sin(st.hopT * Math.PI) * 0.14;
          st.mesh.scale.set(1 / Math.sqrt(stretch), stretch, 1 / Math.sqrt(stretch));

          if (st.hopT >= 1) {
            st.isHopping = false;
            st.mesh.position.copy(st.toPos);
            st.mesh.scale.set(1, 1, 1);
          }
        } else {
          // Smoothly settle into stack offset & bob slightly if selectable
          const coord = getTokenBoardCoord(st.color, st.tokenIndex, st.currentProgress);
          const bKey = `${coord.row.toFixed(1)}_${coord.col.toFixed(1)}`;
          const group = buckets.get(bKey) ?? [st];
          const idxInGroup = group.indexOf(st);
          const [ox, oz] =
            group.length <= 1 ? [0, 0] : STACK_OFFSETS[idxInGroup % STACK_OFFSETS.length];
          const base = coordToWorld(coord.row, coord.col);
          const targetX = base.x + ox;
          const targetZ = base.z + oz;

          st.mesh.position.x += (targetX - st.mesh.position.x) * Math.min(1, dt * 12);
          st.mesh.position.z += (targetZ - st.mesh.position.z) * Math.min(1, dt * 12);

          const scaleVal = group.length > 1 ? 0.82 : 1;
          st.mesh.scale.setScalar(scaleVal);

          if (st.selectable) {
            st.mesh.position.y = 0.08 + Math.abs(Math.sin(now * 0.006)) * 0.28;
            const ring = st.mesh.getObjectByName('selectionRing');
            if (ring) {
              ring.rotation.z = now * 0.003;
            }
          } else {
            st.mesh.position.y = 0.01;
          }
        }
      }

      // Update 3D spark particles
      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const pt = particles[i];
        pt.life -= dt * 1.4;
        if (pt.life <= 0) {
          scene.remove(pt.mesh);
          (pt.mesh.material as THREE.Material).dispose();
          particles.splice(i, 1);
          continue;
        }
        pt.vel.y -= 12 * dt;
        pt.mesh.position.addScaledVector(pt.vel, dt);
        pt.mesh.scale.setScalar(Math.max(0.01, pt.life));
      }

      renderer.render(scene, camera);
    };

    animFrame = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(animFrame);
      resizeObs.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      boardTexture.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      className="relative mx-auto aspect-square w-full max-w-[min(98vw,560px)] cursor-pointer touch-none"
      aria-label="3D WebGL Ludo Board"
    />
  );
}
