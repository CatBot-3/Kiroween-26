// Two parts of the home page show things on the one 3D TTY: the simulator (section 3) and the
// diagram's playback (section 1). The playback wins while it plays, and afterwards while the
// simulator is idle, so the display keeps the typed word; the simulator wins once it is used.
import type { TtyScene, Visual } from '../device/scene.ts';

export class VisualMux {
  private scene: TtyScene | null = null;
  private sim: Partial<Visual> = {};
  private simActive = false;
  private flow: Partial<Visual> | null = null;
  private flowPlaying = false;

  attach(scene: TtyScene | null): void {
    this.scene = scene;
    this.apply();
  }

  setSim(v: Partial<Visual>, active: boolean): void {
    this.sim = v;
    this.simActive = active;
    this.apply();
  }

  setFlow(v: Partial<Visual> | null, playing: boolean): void {
    this.flow = v;
    this.flowPlaying = playing;
    this.apply();
  }

  private apply(): void {
    if (!this.scene) return;
    const flowWins = !!this.flow && (this.flowPlaying || !this.simActive);
    this.scene.setVisual(flowWins ? { ...this.sim, ...this.flow } : this.sim);
  }
}
