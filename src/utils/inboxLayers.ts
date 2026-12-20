/** The catalog is an ordinary fixed dialog, not a browser top-layer dialog.
 * Portaled drag visuals must appear above it while remaining pointer-transparent. */
export const PROCESS_CATALOG_Z_INDEX = 2000;
export const INBOX_DRAG_MARKER_Z_INDEX = PROCESS_CATALOG_Z_INDEX + 1;
export const INBOX_DRAG_GHOST_Z_INDEX = PROCESS_CATALOG_Z_INDEX + 2;
