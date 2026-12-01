import { PageMotionProvider } from "@studio/motion/react";
import { Specimen, type SpecimenProps } from "@studio/specimen";

export default function SpecimenIsland(props: SpecimenProps) {
  return (
    <PageMotionProvider>
      <Specimen {...props} />
    </PageMotionProvider>
  );
}
