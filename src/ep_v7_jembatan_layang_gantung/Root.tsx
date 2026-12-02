import React from "react";
import { Composition } from "remotion";
import { EpV7JembatanLayangShort } from "./EpV7JembatanLayangShort";
import { EP_V7_TOTAL_FRAMES } from "./world";

export const EpV7Root: React.FC = () => {
  return (
    <Composition
      id="EpV7JembatanLayangShort"
      component={EpV7JembatanLayangShort}
      durationInFrames={EP_V7_TOTAL_FRAMES}
      fps={30}
      width={1080}
      height={1920}
    />
  );
};
