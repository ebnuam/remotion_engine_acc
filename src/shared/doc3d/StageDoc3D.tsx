// Isolated Cinematic PBR 3D Stage V6 for Kok Iso Yo?
// Upgraded with:
// - Procedural Sky/Studio IBL Environment Map (PMREMGenerator) for realistic reflections & bounce light (anti-Roblox flat look)
// - Built-in Cinematic Post-Processing (Bloom + Filmic Color Grading + Selective Depth-of-Field LensBlur + Film Grain)
// - Zero cartoon outlines, soft PCF shadows, safe CPU VPS WebGL (--gl=swangle) compatibility
// - Strictly separated from src/shared/kokisoyo25d/Stage25D.tsx (frozen episodes remain untouched).

import React, { useEffect, useLayoutEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { AbsoluteFill, continueRender, delayRender, useCurrentFrame, useVideoConfig } from "remotion";
import { ThreeCanvas } from "@remotion/three";
import { useThree } from "@react-three/fiber";
import { EffectComposer } from "@react-three/postprocessing";
import { BlendFunction, BloomEffect, ToneMappingEffect, ToneMappingMode } from "postprocessing";
import { GradeEffect, GRADES, GRADE_STRENGTH, LensBlur } from "../kokisoyo25d/postfx";

export interface DocWorldAdapter {
  root: THREE.Object3D;
  load?: () => Promise<void>;
  update(frame: number, fps: number, camera: THREE.PerspectiveCamera, scene: THREE.Scene): void;
  dispose?: () => void;
}

/**
 * Generates a lightweight procedural sky-ground-sun studio environment cubemap via PMREMGenerator
 * so every MeshStandardMaterial/MeshPhysicalMaterial gets rich sky reflections, specular rim,
 * and soft ambient bounce (eliminating flat plastic "Roblox" shading).
 */
function buildProceduralEnvMap(gl: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(gl);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x8ec5f0);

  // Sky hemisphere dome
  const skyGeo = new THREE.SphereGeometry(20, 24, 16);
  const skyMat = new THREE.MeshBasicMaterial({ color: 0x9fd0f7, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  // Warm key sun bounce panel
  const sunPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 14),
    new THREE.MeshBasicMaterial({ color: 0xfff3d4, side: THREE.DoubleSide })
  );
  sunPanel.position.set(10, 12, 10);
  sunPanel.lookAt(0, 0, 0);
  envScene.add(sunPanel);

  // Cool sky fill panel opposite sun
  const fillPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 12),
    new THREE.MeshBasicMaterial({ color: 0x7cb8eb, side: THREE.DoubleSide })
  );
  fillPanel.position.set(-12, 6, -8);
  fillPanel.lookAt(0, 0, 0);
  envScene.add(fillPanel);

  // Warm ground bounce reflector
  const groundPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(36, 36),
    new THREE.MeshBasicMaterial({ color: 0x7a7468, side: THREE.DoubleSide })
  );
  groundPanel.rotation.x = -Math.PI / 2;
  groundPanel.position.y = -6;
  envScene.add(groundPanel);

  const envRT = pmrem.fromScene(envScene, 0.04);
  skyGeo.dispose();
  skyMat.dispose();
  pmrem.dispose();
  return envRT;
}

interface DocInnerProps {
  createWorld: () => DocWorldAdapter;
  backgroundHex: string;
  cinematicPost: boolean;
  dofStrength: number;
  gradePreset: "day" | "golden";
}

const DocInner: React.FC<DocInnerProps> = ({
  createWorld,
  backgroundHex,
  cinematicPost,
  dofStrength,
  gradePreset,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { camera, scene, gl, advance, invalidate } = useThree();

  const world = useMemo(() => createWorld(), [createWorld]);
  const [ready, setReady] = useState(!world.load);
  const [handle] = useState(() => (world.load ? delayRender("Loading StageDoc3D PBR assets") : null));

  useLayoutEffect(() => {
    gl.toneMapping = cinematicPost ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.02;
    gl.outputColorSpace = THREE.SRGBColorSpace;
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;

    const envRT = buildProceduralEnvMap(gl);
    scene.environment = envRT.texture;
    if ("environmentIntensity" in scene) {
      (scene as THREE.Scene & { environmentIntensity?: number }).environmentIntensity = 0.66;
    }
    return () => {
      scene.environment = null;
      envRT.dispose();
    };
  }, [gl, scene, cinematicPost]);

  const postFx = useMemo(() => {
    if (!cinematicPost) return null;
    const bloom = new BloomEffect({
      blendFunction: BlendFunction.ADD,
      intensity: 0.26,
      luminanceThreshold: 0.92,
      luminanceSmoothing: 0.24,
      mipmapBlur: true,
      levels: 5,
      radius: 0.52,
    });
    const lens = dofStrength > 0 ? new LensBlur({ maxCoC: 14, nearScale: 0.85 }) : null;
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    const grade = new GradeEffect(
      gradePreset === "golden" ? GRADES.golden : GRADES.day,
      gradePreset === "golden" ? GRADE_STRENGTH.golden * 0.58 : GRADE_STRENGTH.day * 0.48
    );
    return { bloom, lens, tone, grade };
  }, [cinematicPost, dofStrength, gradePreset]);

  // Load async 3D assets (GLB + PBR textures) first, then flip ready=true
  useEffect(() => {
    let mounted = true;
    if (world.load) {
      world
        .load()
        .then(() => {
          if (mounted) setReady(true);
        })
        .catch((err) => {
          console.error("StageDoc3D asset load error:", err);
          if (mounted) setReady(true);
        });
    }
    return () => {
      mounted = false;
      world.dispose?.();
    };
  }, [world]);

  // Synchronously update camera, lighting, pose & visibility before paint
  const cam = camera as THREE.PerspectiveCamera;
  scene.background = new THREE.Color(backgroundHex);
  world.update(frame, fps, cam, scene);

  // Focus selective Depth-of-Field lens blur smoothly on hero distance when enabled
  if (postFx?.lens) {
    const focusDist = Number((cam.userData as { heroFocusDistance?: number }).heroFocusDistance) || 18;
    postFx.lens.focus = Math.max(1.2, focusDist);
    postFx.lens.cInf = dofStrength;
  }

  // Release delayRender ONLY AFTER React commits ready=true and ThreeCanvas renders via advance()
  useEffect(() => {
    if (!ready) return;
    world.update(frame, fps, cam, scene);
    advance(performance.now());
    invalidate();
    if (handle === null) return;
    let cancelled = false;
    const raf1 = requestAnimationFrame(() => {
      advance(performance.now());
      const raf2 = requestAnimationFrame(() => {
        if (!cancelled) continueRender(handle);
      });
      if (cancelled) cancelAnimationFrame(raf2);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);
    };
  }, [ready, handle, world, frame, fps, cam, scene, advance, invalidate]);

  return (
    <>
      <primitive object={world.root} dispose={null} />
      {postFx ? (
        <EffectComposer multisampling={postFx.lens ? 4 : 0}>
          {postFx.lens ? <primitive object={postFx.lens.pre} dispose={null} /> : <></>}
          {postFx.lens ? <primitive object={postFx.lens.main} dispose={null} /> : <></>}
          <primitive object={postFx.bloom} dispose={null} />
          <primitive object={postFx.tone} dispose={null} />
          <primitive object={postFx.grade} dispose={null} />
        </EffectComposer>
      ) : null}
    </>
  );
};

/** YouTube Shorts / Reels safe zone margins on virtual 1080x1920 canvas (clears top bar, right action buttons, bottom channel UI). */
export const SHORTS_SAFE_ZONE = Object.freeze({
  topPx: 165,
  rightPx: 175,
  bottomPx: 480,
  leftPx: 64,
});

/** Reusable Shorts-safe short engineering callout pill (2-4 words max, guaranteed clear of Shorts UI). */
export const ShortsSafeLabel: React.FC<{
  text: string;
  position?: "top" | "lower";
  accentColor?: string;
}> = ({ text, position = "top", accentColor = "#FFD426" }) => {
  const clean = String(text || "").trim();
  if (!clean) return null;
  const isTop = position === "top";
  return (
    <div
      style={{
        position: "absolute",
        ...(isTop ? { top: SHORTS_SAFE_ZONE.topPx + 12 } : { bottom: SHORTS_SAFE_ZONE.bottomPx + 18 }),
        left: SHORTS_SAFE_ZONE.leftPx,
        right: SHORTS_SAFE_ZONE.rightPx,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          backgroundColor: "rgba(14, 20, 30, 0.84)",
          borderLeft: `6px solid ${accentColor}`,
          borderRadius: 14,
          padding: "12px 22px",
          color: "#FFFFFF",
          fontFamily: "'Montserrat', 'Inter', sans-serif",
          fontWeight: 900,
          fontSize: 34,
          letterSpacing: "0.02em",
          textTransform: "uppercase",
          textShadow: "0 3px 10px rgba(0,0,0,0.65)",
          boxShadow: "0 10px 26px rgba(0,0,0,0.38)",
        }}
      >
        {clean}
      </div>
    </div>
  );
};

export interface HookTitleConfig {
  line1: string;
  line2?: string;
  /** How many frames the Frame 0 uniform profile title stays visible (default 66 frames = 2.2s). */
  durationFrames?: number;
}

export interface StageDoc3DProps {
  /** When false, ThreeCanvas is NOT mounted at all so 2D editorial shots render at full CPU speed. */
  use3D: boolean;
  createWorld?: () => DocWorldAdapter;
  backgroundHex?: string;
  /** Enables built-in cinematic Bloom + ACES Filmic ToneMapping + Color Grading + optional LensBlur DOF. */
  cinematicPost?: boolean;
  /** Subtle depth-of-field bokeh intensity (0 = crisp everywhere, 0.14 = subtle cinematic bokeh). */
  dofStrength?: number;
  /** Cinematic color grade palette preset. */
  gradePreset?: "day" | "golden";
  /** Subtle cinematic film grain opacity (0 = off, default 0.025). */
  grainOpacity?: number;
  /** Subtle photographic edge vignette (0 = off, default 0.16). */
  vignetteStrength?: number;
  /**
   * Signature Uniform Frame 0 Profile Hook Title (white line 1 + #FFD426 yellow punchline line 2,
   * thick dark outline, full opacity right on Frame 0 so Reels/Shorts profile grids are 100% uniform).
   */
  hookTitle?: string | HookTitleConfig;
  /** Virtual 1080x1920 scaled editorial overlay or full 2D view. */
  renderOverlay?: (frame: number, fps: number) => React.ReactNode;
}

function splitUniformHookTitle(input: string | HookTitleConfig): {
  line1: string;
  line2: string;
  durationFrames: number;
} {
  if (typeof input !== "string") {
    return {
      line1: input.line1.trim(),
      line2: (input.line2 || "").trim(),
      durationFrames: input.durationFrames ?? 66,
    };
  }
  const words = input.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 2) {
    return { line1: words.join(" "), line2: "", durationFrames: 66 };
  }
  const mid = Math.ceil(words.length / 2);
  return {
    line1: words.slice(0, mid).join(" "),
    line2: words.slice(mid).join(" "),
    durationFrames: 66,
  };
}

export const StageDoc3D: React.FC<StageDoc3DProps> = ({
  use3D,
  createWorld,
  backgroundHex = "#8ec5f0",
  cinematicPost = true,
  dofStrength = 0.0,
  gradePreset = "day",
  grainOpacity = 0.024,
  vignetteStrength = 0.16,
  hookTitle,
  renderOverlay,
}) => {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const uiScale = width / 1080;

  const parsedHook = useMemo(() => (hookTitle ? splitUniformHookTitle(hookTitle) : null), [hookTitle]);
  const hookExitStart = parsedHook ? Math.max(24, parsedHook.durationFrames - 10) : 0;
  const hookVisible = parsedHook ? frame < parsedHook.durationFrames : false;
  const hookExitT =
    parsedHook && frame >= hookExitStart
      ? Math.min(1, (frame - hookExitStart) / Math.max(1, parsedHook.durationFrames - hookExitStart))
      : 0;
  const hookOpacity = 1 - hookExitT * hookExitT;
  const hookTranslateY = -hookExitT * 26;
  const hookScale = 1 - hookExitT * 0.06;
  const maxHookChars = parsedHook ? Math.max(parsedHook.line1.length, parsedHook.line2.length) : 16;
  const hookFontSize = maxHookChars > 24 ? 62 : maxHookChars > 18 ? 70 : 78;

  return (
    <AbsoluteFill style={{ background: backgroundHex, overflow: "hidden" }}>
      {use3D && createWorld ? (
        <AbsoluteFill>
          <ThreeCanvas
            width={width}
            height={height}
            shadows
            gl={{
              antialias: !cinematicPost,
              stencil: false,
              powerPreference: "high-performance",
              toneMapping: cinematicPost ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping,
              toneMappingExposure: 1.08,
            }}
            camera={{ fov: 36, near: 0.08, far: 480 }}
          >
            <DocInner
              createWorld={createWorld}
              backgroundHex={backgroundHex}
              cinematicPost={cinematicPost}
              dofStrength={dofStrength}
              gradePreset={gradePreset}
            />
          </ThreeCanvas>
        </AbsoluteFill>
      ) : null}

      {/* Natural soft optical vignette (only subtle cinematic framing on 3D shots) */}
      {use3D && vignetteStrength > 0 ? (
        <AbsoluteFill
          style={{
            pointerEvents: "none",
            background: `radial-gradient(ellipse at 50% 48%, rgba(0,0,0,0) 56%, rgba(10,16,24,${vignetteStrength}) 100%)`,
            zIndex: 15,
          }}
        />
      ) : null}

      {/* Virtual 1080x1920 Editorial Layer (Maps, Data, Hairline Callouts, Safe-Zone Typography) */}
      {(renderOverlay || hookVisible) ? (
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: 1080,
            height: 1920,
            transform: `scale(${uiScale})`,
            transformOrigin: "top left",
            pointerEvents: "none",
            zIndex: 30,
          }}
        >
          {renderOverlay ? renderOverlay(frame, fps) : null}
          {hookVisible && parsedHook ? (
            <div
              style={{
                position: "absolute",
                top: 196,
                left: 64,
                right: 112,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                textAlign: "center",
                opacity: hookOpacity,
                transform: `translateY(${hookTranslateY}px) scale(${hookScale})`,
                zIndex: 38,
              }}
            >
              <div
                style={{
                  fontFamily: "'Montserrat', 'Inter', 'Arial Black', sans-serif",
                  fontWeight: 900,
                  fontSize: hookFontSize,
                  lineHeight: 1.12,
                  letterSpacing: "-0.015em",
                  color: "#FFFFFF",
                  WebkitTextStroke: "5px #141820",
                  paintOrder: "stroke fill",
                  textShadow: "0 8px 22px rgba(8,12,20,0.72), 0 3px 0 #141820",
                }}
              >
                {parsedHook.line1}
              </div>
              {parsedHook.line2 ? (
                <div
                  style={{
                    fontFamily: "'Montserrat', 'Inter', 'Arial Black', sans-serif",
                    fontWeight: 900,
                    fontSize: hookFontSize,
                    lineHeight: 1.12,
                    letterSpacing: "-0.015em",
                    color: "#FFD426",
                    WebkitTextStroke: "5px #141820",
                    paintOrder: "stroke fill",
                    textShadow: "0 8px 22px rgba(8,12,20,0.72), 0 3px 0 #141820",
                    marginTop: 4,
                  }}
                >
                  {parsedHook.line2}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Lightweight tiled documentary film grain */}
      {grainOpacity > 0 ? (
        <svg
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            opacity: grainOpacity,
            pointerEvents: "none",
            zIndex: 45,
            mixBlendMode: "overlay",
          }}
        >
          <defs>
            <filter id="docGrainTile">
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.82"
                numOctaves="2"
                seed={17}
                stitchTiles="stitch"
              />
            </filter>
            <pattern id="docGrainPat" width="160" height="160" patternUnits="userSpaceOnUse">
              <rect width="160" height="160" filter="url(#docGrainTile)" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#docGrainPat)" />
        </svg>
      ) : null}
    </AbsoluteFill>
  );
};
