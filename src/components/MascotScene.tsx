import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, type VRM } from '@pixiv/three-vrm';

export type MascotState = 'idle' | 'listening' | 'thinking' | 'pointing' | 'speaking';

export interface MascotSceneProps {
  state: MascotState;
  pointDirection?: 'left' | 'right' | null;
  visemeLevel?: number;
  customModelUrl?: string | null;
  customImageUrl?: string | null;
  compact?: boolean;
}

const isSoftwareGl = (() => {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
})();

function StudioEnvironment() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    return () => {
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);
  return null;
}

/**
 * Software-WebGL frame pacer: waits for the CPU frame fence before scheduling
 * the next `invalidate()` tick so headless SwiftShader stays responsive.
 */
function SoftwareFramePacer() {
  const { gl, invalidate } = useThree();
  useEffect(() => {
    if (!isSoftwareGl) return;
    let alive = true;
    let timerId = 0;

    const scheduleNext = () => {
      if (!alive) return;
      const context = gl.getContext() as WebGL2RenderingContext;
      if (typeof context.fenceSync === 'function') {
        const sync = context.fenceSync(context.SYNC_GPU_COMMANDS_COMPLETE, 0);
        context.flush();
        const poll = () => {
          if (!alive) {
            if (sync) context.deleteSync(sync);
            return;
          }
          const status = sync ? context.getSyncParameter(sync, context.SYNC_STATUS) : context.SIGNALED;
          if (status === context.UNSIGNALED) {
            timerId = window.setTimeout(poll, 8);
          } else {
            if (sync) context.deleteSync(sync);
            timerId = window.setTimeout(() => {
              if (alive) {
                invalidate();
                scheduleNext();
              }
            }, 90);
          }
        };
        timerId = window.setTimeout(poll, 8);
      } else {
        timerId = window.setTimeout(() => {
          if (alive) {
            invalidate();
            scheduleNext();
          }
        }, 120);
      }
    };

    invalidate();
    scheduleNext();
    return () => {
      alive = false;
      window.clearTimeout(timerId);
    };
  }, [gl, invalidate]);
  return null;
}

/**
 * Composite 12-part procedural companion robot (Kiro) with distinct PBR roughness/metalness,
 * articulated visor eyes, blinking eyelids, live viseme lip-sync mouth equalizer,
 * halo listening ring, and directional pointing arm.
 */
function ProceduralKiro({
  state,
  pointDirection,
  visemeLevel = 0,
}: {
  state: MascotState;
  pointDirection?: 'left' | 'right' | null;
  visemeLevel?: number;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftEyeRef = useRef<THREE.Mesh>(null);
  const rightEyeRef = useRef<THREE.Mesh>(null);
  const mouthBarRefs = useRef<(THREE.Mesh | null)[]>([null, null, null, null, null]);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const antennaTipRef = useRef<THREE.Mesh>(null);

  const materials = useMemo(() => {
    const shell = new THREE.MeshPhysicalMaterial({
      color: '#e6edf5',
      roughness: 0.34,
      metalness: 0.08,
      clearcoat: 0.65,
      clearcoatRoughness: 0.2,
    });
    const darkTrim = new THREE.MeshStandardMaterial({
      color: '#1b2432',
      roughness: 0.62,
      metalness: 0.35,
    });
    const brushedMetal = new THREE.MeshStandardMaterial({
      color: '#94a3b8',
      roughness: 0.22,
      metalness: 0.88,
    });
    const visorGlass = new THREE.MeshPhysicalMaterial({
      color: '#0b1220',
      roughness: 0.1,
      metalness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });
    const accentGlow = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#38bdf8',
      emissiveIntensity: 1.8,
      roughness: 0.2,
      metalness: 0.1,
    });
    const mouthGlow = new THREE.MeshStandardMaterial({
      color: '#7dd3fc',
      emissive: '#38bdf8',
      emissiveIntensity: 1.5,
      roughness: 0.25,
      metalness: 0.0,
    });
    const ringGlow = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#38bdf8',
      emissiveIntensity: 1.1,
      roughness: 0.3,
      metalness: 0.4,
      transparent: true,
      opacity: 0.72,
    });
    return { shell, darkTrim, brushedMetal, visorGlass, accentGlow, mouthGlow, ringGlow };
  }, []);

  useEffect(() => {
    return () => {
      Object.values(materials).forEach((m) => m.dispose());
    };
  }, [materials]);

  const targetColor = useMemo(() => new THREE.Color(), []);

  useFrame((clockState, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clockState.clock.elapsedTime;

    // Color-code mascot visor accent strictly to match real state
    const hex =
      state === 'listening'
        ? '#34d399'
        : state === 'thinking'
          ? '#a78bfa'
          : state === 'pointing'
            ? '#fbbf24'
            : '#38bdf8';
    targetColor.set(hex);
    materials.accentGlow.color.lerp(targetColor, Math.min(1, dt * 8));
    materials.accentGlow.emissive.lerp(targetColor, Math.min(1, dt * 8));
    materials.ringGlow.emissive.lerp(targetColor, Math.min(1, dt * 8));
    materials.ringGlow.color.lerp(targetColor, Math.min(1, dt * 8));

    if (rootRef.current) {
      const floatAmp = state === 'speaking' ? 0.065 : state === 'thinking' ? 0.08 : 0.05;
      const floatSpeed = state === 'thinking' ? 3.2 : 1.9;
      rootRef.current.position.y = -0.06 + Math.sin(t * floatSpeed) * floatAmp;

      const targetTiltZ =
        state === 'listening' ? 0.08 : state === 'pointing' ? (pointDirection === 'left' ? 0.1 : -0.1) : 0;
      rootRef.current.rotation.z = THREE.MathUtils.damp(rootRef.current.rotation.z, targetTiltZ, 6, dt);
    }

    if (headRef.current) {
      const yawTarget =
        state === 'pointing'
          ? pointDirection === 'left'
            ? -0.34
            : 0.34
          : state === 'thinking'
            ? Math.sin(t * 2.2) * 0.22
            : Math.sin(t * 0.7) * 0.1;
      const pitchTarget =
        state === 'listening'
          ? -0.12
          : state === 'speaking'
            ? Math.sin(t * 8.0) * 0.05
            : Math.sin(t * 1.1) * 0.04;
      headRef.current.rotation.y = THREE.MathUtils.damp(headRef.current.rotation.y, yawTarget, 7, dt);
      headRef.current.rotation.x = THREE.MathUtils.damp(headRef.current.rotation.x, pitchTarget, 7, dt);
    }

    // Natural eye blinking + expressive listening widen
    const blinkCycle = t % 4.2;
    const blinking = blinkCycle > 4.02 && blinkCycle < 4.16;
    const eyeScaleY = blinking ? 0.12 : state === 'listening' ? 1.25 : state === 'thinking' ? 0.78 : 1.0;
    if (leftEyeRef.current && rightEyeRef.current) {
      leftEyeRef.current.scale.y = THREE.MathUtils.damp(leftEyeRef.current.scale.y, eyeScaleY, 16, dt);
      rightEyeRef.current.scale.y = THREE.MathUtils.damp(rightEyeRef.current.scale.y, eyeScaleY, 16, dt);
    }

    // Lip-sync viseme mouth equalizer bars
    const activeAmp = state === 'speaking' ? Math.max(0.25, visemeLevel) : state === 'listening' ? 0.18 : 0.0;
    mouthBarRefs.current.forEach((bar, idx) => {
      if (!bar) return;
      const wave =
        state === 'speaking'
          ? Math.abs(Math.sin(t * 14 + idx * 0.9)) * activeAmp
          : state === 'listening'
            ? Math.abs(Math.sin(t * 6 + idx * 1.1)) * 0.22
            : state === 'thinking'
              ? (idx === Math.floor((t * 5) % 5) ? 0.35 : 0.08)
              : 0.04;
      const scaleTarget = 0.22 + wave * 1.85;
      bar.scale.y = THREE.MathUtils.damp(bar.scale.y, scaleTarget, 18, dt);
      bar.visible = state === 'speaking' || state === 'listening' || state === 'thinking' || idx === 2;
    });

    // Articulated pointing arms
    if (rightArmRef.current && leftArmRef.current) {
      const pointRight = state === 'pointing' && pointDirection !== 'left';
      const pointLeft = state === 'pointing' && pointDirection === 'left';

      rightArmRef.current.rotation.z = THREE.MathUtils.damp(
        rightArmRef.current.rotation.z,
        pointRight ? 1.25 : -0.22 + Math.sin(t * 2) * 0.06,
        8,
        dt
      );
      rightArmRef.current.rotation.x = THREE.MathUtils.damp(
        rightArmRef.current.rotation.x,
        pointRight ? -0.35 : 0.08,
        8,
        dt
      );

      leftArmRef.current.rotation.z = THREE.MathUtils.damp(
        leftArmRef.current.rotation.z,
        pointLeft ? -1.25 : 0.22 - Math.sin(t * 2) * 0.06,
        8,
        dt
      );
      leftArmRef.current.rotation.x = THREE.MathUtils.damp(
        leftArmRef.current.rotation.x,
        pointLeft ? -0.35 : 0.08,
        8,
        dt
      );
    }

    if (ringRef.current) {
      ringRef.current.rotation.z = t * (state === 'thinking' ? 2.4 : 0.65);
      const scale =
        state === 'listening' ? 1.08 + Math.sin(t * 8) * 0.06 : state === 'speaking' ? 1.04 + visemeLevel * 0.08 : 0.96;
      ringRef.current.scale.setScalar(THREE.MathUtils.damp(ringRef.current.scale.x, scale, 10, dt));
    }

    if (antennaTipRef.current) {
      antennaTipRef.current.position.y = 1.03 + Math.sin(t * 4) * 0.015;
    }
  });

  return (
    <group ref={rootRef} position={[0, 0, 0]}>
      {/* Head Assembly */}
      <group ref={headRef} position={[0, 0.36, 0]}>
        {/* 1. Primary sculpted ceramic head shell */}
        <mesh material={materials.shell} castShadow receiveShadow scale={[1.18, 0.95, 0.92]}>
          <sphereGeometry args={[0.62, 32, 24]} />
        </mesh>

        {/* 2. Dark anodized visor bezel */}
        <mesh position={[0, -0.02, 0.31]} material={materials.darkTrim} scale={[1.02, 0.72, 0.56]}>
          <sphereGeometry args={[0.56, 28, 22]} />
        </mesh>

        {/* 3. Glossy optical visor glass */}
        <mesh position={[0, -0.02, 0.36]} material={materials.visorGlass} scale={[0.96, 0.64, 0.52]}>
          <sphereGeometry args={[0.53, 28, 22]} />
        </mesh>

        {/* 4–5. Expressive luminous eyes */}
        <mesh ref={leftEyeRef} position={[-0.2, 0.05, 0.61]} material={materials.accentGlow}>
          <capsuleGeometry args={[0.052, 0.065, 8, 16]} />
        </mesh>
        <mesh ref={rightEyeRef} position={[0.2, 0.05, 0.61]} material={materials.accentGlow}>
          <capsuleGeometry args={[0.052, 0.065, 8, 16]} />
        </mesh>

        {/* 6. Viseme lip-sync mouth equalizer strip */}
        <group position={[0, -0.15, 0.6]}>
          {[-0.12, -0.06, 0, 0.06, 0.12].map((xPos, idx) => (
            <mesh
              key={idx}
              ref={(el) => {
                mouthBarRefs.current[idx] = el;
              }}
              position={[xPos, 0, 0]}
              material={materials.mouthGlow}
            >
              <boxGeometry args={[0.032, 0.052, 0.018]} />
            </mesh>
          ))}
        </group>

        {/* 7–8. Brushed aluminum acoustic ear pods */}
        <mesh position={[-0.73, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={materials.brushedMetal} castShadow>
          <cylinderGeometry args={[0.19, 0.22, 0.16, 24]} />
        </mesh>
        <mesh position={[0.73, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={materials.brushedMetal} castShadow>
          <cylinderGeometry args={[0.19, 0.22, 0.16, 24]} />
        </mesh>

        {/* Ear accent rings */}
        <mesh position={[-0.81, 0, 0]} rotation={[0, Math.PI / 2, 0]} material={materials.accentGlow}>
          <torusGeometry args={[0.12, 0.018, 12, 24]} />
        </mesh>
        <mesh position={[0.81, 0, 0]} rotation={[0, Math.PI / 2, 0]} material={materials.accentGlow}>
          <torusGeometry args={[0.12, 0.018, 12, 24]} />
        </mesh>

        {/* 9. Sensor antenna mast & glowing tip */}
        <mesh position={[0, 0.78, -0.06]} material={materials.brushedMetal}>
          <cylinderGeometry args={[0.025, 0.04, 0.36, 16]} />
        </mesh>
        <mesh ref={antennaTipRef} position={[0, 1.03, -0.06]} material={materials.accentGlow}>
          <sphereGeometry args={[0.075, 20, 16]} />
        </mesh>
      </group>

      {/* 10. Neck collar joint */}
      <mesh position={[0, -0.25, 0]} material={materials.darkTrim}>
        <cylinderGeometry args={[0.21, 0.28, 0.16, 24]} />
      </mesh>

      {/* 11. Floating torso pod */}
      <mesh position={[0, -0.58, 0]} material={materials.shell} castShadow scale={[1.05, 0.92, 0.85]}>
        <sphereGeometry args={[0.38, 28, 22]} />
      </mesh>
      <mesh position={[0, -0.56, 0.3]} material={materials.darkTrim} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.11, 0.11, 0.04, 20]} />
      </mesh>
      <mesh position={[0, -0.56, 0.325]} material={materials.accentGlow} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.065, 0.065, 0.02, 20]} />
      </mesh>

      {/* 12. Articulated side arms / pointing hands */}
      <group ref={leftArmRef} position={[-0.5, -0.48, 0]}>
        <mesh position={[0, -0.14, 0]} material={materials.brushedMetal}>
          <capsuleGeometry args={[0.075, 0.22, 8, 16]} />
        </mesh>
        <mesh position={[0, -0.32, 0.02]} material={materials.accentGlow}>
          <sphereGeometry args={[0.06, 16, 12]} />
        </mesh>
      </group>

      <group ref={rightArmRef} position={[0.5, -0.48, 0]}>
        <mesh position={[0, -0.14, 0]} material={materials.brushedMetal}>
          <capsuleGeometry args={[0.075, 0.22, 8, 16]} />
        </mesh>
        <mesh position={[0, -0.32, 0.02]} material={materials.accentGlow}>
          <sphereGeometry args={[0.06, 16, 12]} />
        </mesh>
      </group>

      {/* Grounding hover halo ring */}
      <mesh ref={ringRef} position={[0, -1.04, 0]} rotation={[Math.PI / 2, 0, 0]} material={materials.ringGlow}>
        <torusGeometry args={[0.56, 0.022, 12, 40]} />
      </mesh>
    </group>
  );
}

/**
 * Loads user-supplied `.glb` (Ready Player Me / custom) or `.vrm` (`@pixiv/three-vrm`)
 * avatars and drives mouth-flap viseme expressions during TTS playback.
 */
function CustomAvatarModel({
  url,
  state,
  visemeLevel = 0,
  onError,
}: {
  url: string;
  state: MascotState;
  visemeLevel?: number;
  onError: (msg: string) => void;
}) {
  const [loadedScene, setLoadedScene] = useState<THREE.Object3D | null>(null);
  const vrmRef = useRef<VRM | null>(null);
  const groupRef = useRef<THREE.Group>(null);

  useEffect(() => {
    let cancelled = false;
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));

    loader.load(
      url,
      (gltf) => {
        if (cancelled) return;
        const vrm = (gltf.userData as { vrm?: VRM }).vrm ?? null;
        const root = vrm ? vrm.scene : gltf.scene;

        // Normalize avatar bounds cleanly into mascot viewport
        const box = new THREE.Box3().setFromObject(root);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z, 0.01);
        const normScale = 2.0 / maxDim;
        root.scale.setScalar(normScale);
        root.position.sub(center.multiplyScalar(normScale));
        if (vrm) {
          root.rotation.y = Math.PI;
        }
        vrmRef.current = vrm;
        setLoadedScene(root);
      },
      undefined,
      (err) => {
        if (!cancelled) {
          onError(err instanceof Error ? err.message : 'Unable to parse custom 3D avatar.');
        }
      }
    );

    return () => {
      cancelled = true;
      vrmRef.current = null;
    };
  }, [url, onError]);

  useFrame((clockState, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clockState.clock.elapsedTime;
    if (groupRef.current) {
      groupRef.current.position.y = Math.sin(t * 2) * 0.05;
      if (state === 'thinking') {
        groupRef.current.rotation.y = Math.sin(t * 2) * 0.25;
      } else {
        groupRef.current.rotation.y = THREE.MathUtils.damp(groupRef.current.rotation.y, 0, 6, dt);
      }
    }
    const vrm = vrmRef.current;
    if (vrm) {
      vrm.update(dt);
      const expr = vrm.expressionManager;
      if (expr) {
        const mouthOpen = state === 'speaking' ? Math.min(1, visemeLevel * 1.15) : 0;
        expr.setValue('aa', mouthOpen);
        const blink = t % 4.0 > 3.86 ? 1 : 0;
        expr.setValue('blink', blink);
        expr.update();
      }
    }
  });

  if (!loadedScene) return null;
  return (
    <group ref={groupRef}>
      <primitive object={loadedScene} />
    </group>
  );
}

export function MascotScene({
  state,
  pointDirection = null,
  visemeLevel = 0,
  customModelUrl = null,
  customImageUrl = null,
  compact = false,
}: MascotSceneProps) {
  const [modelError, setModelError] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    setModelError(null);
  }, [customModelUrl]);

  // Custom user-uploaded mascot image mode (PNG/JPG/WebP/GIF)
  if (customImageUrl) {
    const accentBorder =
      state === 'listening'
        ? 'rgba(52, 211, 153, 0.75)'
        : state === 'thinking'
          ? 'rgba(167, 139, 250, 0.75)'
          : state === 'pointing'
            ? 'rgba(251, 191, 36, 0.75)'
            : 'rgba(56, 189, 248, 0.55)';
    const scaleBoost =
      state === 'speaking'
        ? 1 + Math.min(0.08, visemeLevel * 0.08)
        : state === 'listening'
          ? 1.04
          : 1;
    const tilt =
      state === 'pointing'
        ? pointDirection === 'left'
          ? -5
          : 5
        : state === 'listening'
          ? -2.5
          : 0;

    return (
      <div
        className="relative w-full h-full flex items-center justify-center p-2 select-none"
        data-testid="mascot-canvas"
        data-mascot-state={state}
      >
        <div
          className={`relative flex items-center justify-center rounded-2xl overflow-hidden kiro-mascot-float transition-transform duration-150 ${
            compact ? 'w-[126px] h-[126px]' : 'w-[144px] h-[144px]'
          }`}
          style={{
            transform: `scale(${scaleBoost}) rotate(${tilt}deg)`,
            boxShadow: `0 0 ${state === 'speaking' ? 28 + visemeLevel * 20 : 18}px ${accentBorder}`,
            border: `1.5px solid ${accentBorder}`,
          }}
        >
          <img
            src={customImageUrl}
            alt="Custom HeyKiro companion mascot"
            className="w-full h-full object-cover"
            referrerPolicy="no-referrer"
          />
        </div>
      </div>
    );
  }

  if (contextLost) {
    return (
      <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
        WebGL context paused
      </div>
    );
  }

  return (
    <div
      className="relative w-full h-full select-none"
      data-testid="mascot-canvas"
      data-mascot-state={state}
    >
      <Canvas
        frameloop={isSoftwareGl ? 'demand' : 'always'}
        dpr={isSoftwareGl ? 1 : [1, 2]}
        camera={{ position: [0, 0.06, compact ? 4.35 : 4.1], fov: 38 }}
        gl={{
          alpha: true,
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: true,
        }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.08;
          gl.outputColorSpace = THREE.SRGBColorSpace;
          gl.domElement.addEventListener('webglcontextlost', (e) => {
            e.preventDefault();
            setContextLost(true);
          });
          gl.domElement.addEventListener('webglcontextrestored', () => {
            setContextLost(false);
          });
        }}
        style={{ background: 'transparent' }}
      >
        <StudioEnvironment />
        <SoftwareFramePacer />

        {/* Three-point studio lighting with warm/cool contrast */}
        <hemisphereLight args={['#bae6fd', '#0f172a', 1.15]} />
        <directionalLight position={[3.5, 4.5, 3.8]} intensity={2.1} color="#fff5e6" />
        <directionalLight position={[-3.5, 1.5, -2.5]} intensity={1.1} color="#7dd3fc" />

        {customModelUrl && !modelError ? (
          <CustomAvatarModel
            url={customModelUrl}
            state={state}
            visemeLevel={visemeLevel}
            onError={setModelError}
          />
        ) : (
          <ProceduralKiro
            state={state}
            pointDirection={pointDirection}
            visemeLevel={visemeLevel}
          />
        )}

        <ContactShadows
          position={[0, -1.16, 0]}
          opacity={0.35}
          scale={2.8}
          blur={2.4}
          far={2.6}
          color="#020617"
        />
      </Canvas>
      {modelError && (
        <div className="absolute bottom-1 inset-x-1 rounded bg-rose-950/90 px-2 py-1 text-[10px] text-rose-200 text-center">
          Fallback avatar active
        </div>
      )}
    </div>
  );
}
