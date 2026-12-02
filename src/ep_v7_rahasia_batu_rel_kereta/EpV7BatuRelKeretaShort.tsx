import React, { useCallback } from "react";
import { AbsoluteFill, Audio, staticFile, useCurrentFrame } from "remotion";
import { ShortsSafeLabel, StageDoc3D } from "../shared/doc3d/StageDoc3D";
import { createRailwayBallastWorld, getRailShotAt } from "./world";

export const EpV7BatuRelKeretaShort: React.FC = () => {
  const frame = useCurrentFrame();
  const shot = getRailShotAt(frame);
  const createWorld = useCallback(() => createRailwayBallastWorld(), []);

  return (
    <AbsoluteFill>
      <Audio src={staticFile("episodes/ep_v7_rahasia_batu_rel_kereta/audio_mix.m4a")} />
      <StageDoc3D
        use3D={true}
        createWorld={createWorld}
        backgroundHex={shot.mood === "golden_hour" ? "#e29a68" : "#7bb8ec"}
        cinematicPost={false}
        dofStrength={0}
        gradePreset="day"
        hookTitle={{
          line1: "KENAPA REL PAKAI",
          line2: "BATU KERIKIL?!",
          durationFrames: 80,
        }}
        renderOverlay={(f) => {
          if (f < 84) return null;
          const active = getRailShotAt(f);
          const accent =
            active.id.startsWith("S03")
              ? "#FF7B72"
              : active.id === "S04a"
                ? "#38D9FF"
                : "#FFD426";
          return <ShortsSafeLabel text={active.onScreenLabel} position="top" accentColor={accent} />;
        }}
      />
    </AbsoluteFill>
  );
};
