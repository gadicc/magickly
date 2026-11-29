/**
 * The full window's dialog as a chunk of its own (plan 104): the one
 * dynamic import `FullWindow` makes, in a module of its own so that a
 * test can hold the chunk back or fail it.
 */
export const importDialog = () => import("@mui/material/Dialog");
