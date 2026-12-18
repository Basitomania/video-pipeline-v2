// The shots' code is checked by remotion/ with its own settings; here only what the player needs of it.
declare module "@engine/size" {}
declare module "@engine/types" { export type Timeline = { durationInFrames: number; fps: number; width: number; height: number } }
declare module "@engine/Documentary" { import type { ComponentType } from "react"; export const Documentary: ComponentType<{ project: string; timeline: unknown }> }
