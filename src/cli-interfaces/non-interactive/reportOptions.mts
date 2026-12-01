import { errorMessage, WitcherSetupError } from "../../errors.mjs";
import { ReporterFormat, RunReport } from "../../reporting/report.mjs";
import { writeReportSync } from "../../reporting/write.mjs";
import { WITCHER_VERSION } from "../../version.mjs";

export type ReportOptions = { format: ReporterFormat; outputPath: string };

export const EXITED_EARLY_MESSAGE = "Witcher exited before the test run finished: a request never completed or failed.";

// --reporter and --output: both or neither.
export function resolveReportOptions(args: { reporter?: string; output?: string }): ReportOptions | undefined {
  const reporter = args.reporter || undefined;
  const output = args.output || undefined;
  if (reporter === undefined && output === undefined) {
    return undefined;
  }
  if (reporter === undefined || output === undefined) {
    throw new WitcherSetupError(
      "--reporter and --output must be used together, e.g. --reporter junit --output witcher.xml",
    );
  }
  return { format: reporter as ReporterFormat, outputPath: output };
}

// Writes the report; a failure is a setup error (exit code 2) naming the path.
export function writeReport(report: RunReport, options: ReportOptions): void {
  try {
    writeReportSync(report, options.format, options.outputPath, WITCHER_VERSION);
  } catch (e) {
    throw new WitcherSetupError(`Could not write the report to ${options.outputPath}: ${errorMessage(e)}`, {
      cause: e,
    });
  }
}

// Writes the report and never throws: on failure prints why and returns false (the caller exits with code 2).
// Also used by the exit handler of a run that never finished.
export function tryWriteReport(getReport: () => RunReport, options: ReportOptions): boolean {
  try {
    writeReport(getReport(), options);
    return true;
  } catch (e) {
    console.error(`Error: ${errorMessage(e)}`);
    return false;
  }
}
