import "@studio/motion";
declare module "@studio/motion" {
  interface MotionTokens {
    duration: "duration.fast" | "duration.base" | "duration.slow" | "duration.stagger";
    ease: "ease.out" | "ease.in-out";
    distance: "text.caption" | "text.small" | "text.body" | "text.lead" | "text.h3" | "text.h2" | "text.h1" | "text.wordmark" | "space.2xs" | "space.xs" | "space.sm" | "space.md" | "space.lg" | "space.xl" | "space.2xl" | "space.section" | "space.lift" | "space.nudge" | "radius.card" | "radius.pill" | "radius.field" | "grid.gutter" | "grid.margin" | "grid.max-width";
  }
}
