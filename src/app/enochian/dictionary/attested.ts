import keys, {
  type EnochianKey,
  type KeyRow,
  type KeySource,
} from "magick-data/enochian/keys";

/**
 * How the Keys' witnesses give a word (plan 111, M3): Dee's note as
 * Casaubon prints it beside the Key, and Crowley's form in *The Equinox*
 * I(8), each distinct one once, cited by the page of the row it was first
 * found on. Only rows whose Dee word is the word itself count: a
 * compound's row says nothing of how its parts are said.
 */

/** One witness's reading of a word. */
export interface Attestation {
  work: "casaubon1659" | "equinox1912no8";
  /** As the work prints it. */
  form: string;
  page: number;
  leaf: number;
  /** The rows' notes that explain the reading (a misprint, a damaged print). */
  notes: string[];
}

/** A row's note bears on a reading when it speaks of the sound or the print. */
const EXPLAINS = /pronoun|pronunc|sound|forward column|misprint/i;
const ON_CROWLEY = /Crowley/;

/** The row's page for a work: the field asked for, else its plain citation. */
export function sourceOf(
  row: Pick<KeyRow, "sources">,
  work: Attestation["work"],
  field?: string,
) {
  const of = (row.sources ?? []).filter((one) => one.work === work);
  return (
    (field && of.find((one) => one.field === field)) ||
    of.find((one) => !one.field) ||
    of[0]
  );
}

/** Every word's attestations, by the dictionary's spelling of the word. */
export function buildAttested(
  from: readonly EnochianKey[] = keys,
): Record<string, Attestation[]> {
  const out: Record<string, Attestation[]> = {};
  const add = (
    word: string,
    work: Attestation["work"],
    form: string | undefined,
    source: KeySource | undefined,
    note: string | undefined,
  ) => {
    if (!form?.trim() || source?.page === undefined || !source.leaf) return;
    const list = (out[word] ??= []);
    let one = list.find((a) => a.work === work && a.form === form.trim());
    if (!one) {
      const { page, leaf } = source;
      one = { work, form: form.trim(), page, leaf, notes: [] };
      list.push(one);
    }
    if (note && !one.notes.includes(note)) one.notes.push(note);
  };
  for (const key of from)
    for (const row of key.rows) {
      const dee = row.readings.casaubon1659;
      if (!dee?.word || !/^[A-Z]+$/.test(dee.word)) continue;
      const note = row.note && EXPLAINS.test(row.note) ? row.note : undefined;
      add(
        dee.word,
        "casaubon1659",
        dee.pronunciation,
        sourceOf(row, "casaubon1659", "enochian"),
        note,
      );
      add(
        dee.word,
        "equinox1912no8",
        row.readings.equinox1912no8?.word,
        sourceOf(row, "equinox1912no8", "gd"),
        row.gdNote ??
          (row.note && ON_CROWLEY.test(row.note) ? row.note : undefined),
      );
    }
  return out;
}
