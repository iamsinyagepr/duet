import { type DartDiagnostic } from "../../lib/studio/dartCompiler";


/** One compilation, whichever compiler produced it. */
export interface FlutterBuild {
  success: boolean;
  /** Every project file, at paths inside the project. */
  files: { path: string; source: string }[];
  diagnostics: DartDiagnostic[];
  documents: { documentId: string; className: string; path: string }[];
  archiveName: string;
}

export { compileRequest, browserBuild, useFlutterBuild, flutterProject, flutterArchive } from "../../console/functions/studio/use-flutter-build/index";
export { serverCompileEnabled } from "../../console/constants/studio/use-flutter-build/index";
