import React, { useCallback } from "react";
import { AbsoluteFill, Audio, staticFile, useCurrentFrame } from "remotion";
import { ShortsSafeLabel, StageDoc3D } from "../shared/doc3d/StageDoc3D";
import { createFlyoverBridgeWorld, getV7ShotAt } from "./world";

export const EpV7JembatanLayangShort: React.FC = () => {
  const frame = useCurrentFrame();
  const shot = getV7ShotAt(frame);
  const createWorld = useCallback(() => createFlyoverBridgeWorld(), []);

  return (
    <AbsoluteFill>
      <Audio src={staticFile("episodes/ep_v7_jembatan_layang_gantung/audio_mix.m4a")} />
      <StageDoc3D
        use3D={true}
        createWorld={createWorld}
        backgroundHex={shot.mood === "golden_hour" ? "#e29a68" : "#7bb8ec"}
        cinematicPost={false}
        dofStrength={0}
        gradePreset="day"
        hookTitle={{
          line1: "JEMBATAN LAYANG",
          line2: "TANPA TIANG?!",
          durationFrames: 84,
        }}
        renderOverlay={(f) => {
          // Show clean Shorts-safe engineering callout pill after Frame 0 hook clears
          if (f < 92) return null;
          const active = getV7ShotAt(f);
          return <ShortsSafeLabel text={active.onScreenLabel} position="top" accentColor="#FFD426" />;
        }}
      />
    </AbsoluteFill>
  );
};
