import React from "react";
import { Composition } from "remotion";
import { EpV7BatuRelKeretaShort } from "./EpV7BatuRelKeretaShort";
import { EP_RAIL_TOTAL_FRAMES } from "./world";

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="EpV7BatuRelKeretaShort"
      component={EpV7BatuRelKeretaShort}
      durationInFrames={EP_RAIL_TOTAL_FRAMES}
      fps={30}
      width={1080}
      height={1920}
    />
  );
};
