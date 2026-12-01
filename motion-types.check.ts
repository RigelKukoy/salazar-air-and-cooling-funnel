import { useRef } from "react";
import { useMotion } from "@studio/motion/react";

export function MotionTypesCheck() {
  const ref = useRef<HTMLHeadingElement | null>(null);
  // @ts-expect-error motion option values must be token names, never raw values
  useMotion(ref, "reveal", { duration: "300ms", ease: "ease.out" });
  void ref;
  return null;
}
