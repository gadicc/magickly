/**
 * A prerendered map an entry fetches when it first shows, once a page
 * load: "In the Keys" (`keys.json`), "Other spellings" (`spellings.json`).
 * The page's address may hold the reader's search, so the request sends
 * only the origin as its Referer; a failure is forgotten, so the next
 * entry tries again.
 */
export function fetchOnce<T>(url: string) {
  let loading: Promise<T> | undefined;
  return {
    load: () => {
      loading ??= fetch(url, { referrerPolicy: "origin" })
        .then((response) => {
          if (!response.ok) throw new Error(`${url}: ${response.status}`);
          return response.json() as Promise<T>;
        })
        .catch((error) => {
          loading = undefined;
          throw error;
        });
      return loading;
    },
    /** Forgets it, so the next load fetches again (for tests). */
    forget: () => {
      loading = undefined;
    },
  };
}
