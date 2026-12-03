/**
 * QA verbosity contract: QA_VERBOSE non-empty and not "0" expands full output.
 * The default tier keeps tool-native quiet flags and one summary line per step.
 */
export function isVerbose(): boolean {
  const value = process.env.QA_VERBOSE;
  return typeof value === 'string' && value !== '' && value !== '0';
}
