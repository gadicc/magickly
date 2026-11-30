/**
 * The entry popup's ways out of the page (plan 112), in a module of their
 * own so that a test can hold the view's chunk back or fail it, as
 * `fullWindowDialog.ts` lets the 3D view's tests do, and see where a
 * failed load sends the reader.
 */

/** The popup's view, fetched when a page first asks for an entry. */
export const importEntryPopupView = () => import("./EntryPopupView");

/** Goes to an address: the entry's page, when the popup cannot load. */
export const goTo = (href: string) => window.location.assign(href);
