/** What browsers say when a part of the app that is fetched on first use cannot be had (Chrome, Firefox, Safari). */
const PART_MISSING = /dynamically imported module|importing a module script failed/i;

/** What to tell the user when an action failed: `otherwise`, unless reopening the app is what helps. */
export const failureText = (error: unknown, otherwise: string) =>
  error instanceof Error && PART_MISSING.test(error.message) ? 'Volti could not load the part it needs for this. Close Volti, open it again and retry.' : otherwise;
