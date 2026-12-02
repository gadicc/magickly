/**
 * The one player every speaker on a page shares (plan 113, D5; plan 116,
 * §7): the dictionary's speaker and the translator's take turns on it,
 * so starting one stops the other. It holds the `<audio>` element, the
 * object URL of the sound it plays and the latest press's turn.
 */

let audio: HTMLAudioElement | undefined;
/** The sound it holds, released when the next one replaces it. */
let held: string | undefined;
/** The latest press: an earlier one whose sound arrives late is dropped. */
let turn = 0;
/** Called when the turn moves on (`whenTaken`). */
const moved = new Set<() => void>();
const move = () => {
  turn++;
  for (const one of [...moved]) one();
};

/**
 * Takes the player for a new press and returns its turn. Call it in the
 * tap itself: the silent `play()` there lets iOS play the sound that
 * arrives seconds later.
 */
export function unlock(): number {
  move();
  const mine = turn;
  const one = (audio ??= new Audio());
  one.pause();
  one.removeAttribute("src");
  one.load();
  one.play().catch(() => {});
  return mine;
}

/** Whether the press `mine` is still the latest. */
export const isTurn = (mine: number) => mine === turn;

/** Stops what plays, and drops any sound still on its way. */
export function stop() {
  move();
  audio?.pause();
}

/**
 * Calls `taken` once, when the turn moves on from `mine`: another press
 * took the player, or a stop. So a speaker whose sound is on its way
 * shows it is no longer coming.
 */
export function whenTaken(mine: number, taken: () => void) {
  if (mine !== turn) return taken();
  const once = () => {
    moved.delete(once);
    taken();
  };
  moved.add(once);
}

/**
 * Plays a sound, each time from a fresh object URL, and releases the one
 * it replaces. Resolves once it plays.
 */
export async function playBlob(blob: Blob): Promise<void> {
  const one = (audio ??= new Audio());
  const url = URL.createObjectURL(blob);
  if (held) URL.revokeObjectURL(held);
  held = one.src = url;
  await one.play();
}

/** Calls `done` once, when the sound playing ends, pauses or is replaced. */
export function whenDone(done: () => void) {
  if (!audio) return;
  const over = new AbortController();
  for (const type of ["ended", "pause", "emptied"])
    audio.addEventListener(
      type,
      () => {
        over.abort();
        done();
      },
      { signal: over.signal },
    );
}
