import type { SavedProgram } from "./savedProgram";

export type Importer = (saved: string) => SavedProgram;
