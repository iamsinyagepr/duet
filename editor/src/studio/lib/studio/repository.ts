// Synced from Upskale Studio (upskaleapp/src/lib/studio/repository.ts). Edit it there, then npm run sync.
import type { StorageMode, StudioSnapshot } from "./types";
export interface StudioRepository {
  readonly mode: StorageMode;
  load(): Promise<StudioSnapshot>;
  save(snapshot: StudioSnapshot): Promise<void>;
  /** For a store whose mode changes after a save resolves (uploads in the background). */
  onModeChange?(listener: (mode: StorageMode) => void): () => void;
}
