/**
 * The 3D view's lazily loaded dialogs, in a module of their own so that a
 * test can hold a chunk back or fail it: the full window's (plan 104),
 * the one dynamic import `FullWindow` makes, and the keys' (plan 110),
 * whose chunk shares MUI's `Dialog` with the window's and adds the
 * keyboard's drawing and table.
 */
export const importDialog = () => import("@mui/material/Dialog");
export const importKeys = () => import("./KeysDialog");
