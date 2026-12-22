import type { PointerEvent as ReactPointerEvent } from 'react';

/** For what floats over the page: a press on it is not one on the page. */
export const stopPress = (e: ReactPointerEvent) => e.stopPropagation();
