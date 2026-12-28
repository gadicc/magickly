/** Stored format metadata, independent of the editor or a client's request.
 * The frozen import predates Pug version numbers. Fail closed on future formats. */
export function savedRitualFormat(revision: {
  sourceFormat: string;
  sourceFormatVersion: string;
}) {
  const { sourceFormat, sourceFormatVersion: version } = revision;
  if (
    sourceFormat === "magickli-pug-shortcuts" &&
    (version === "1" || version === "legacy-unversioned")
  )
    return "pug";
  if (sourceFormat === "magickli-semantic-json") {
    if (version === "1") return "semantic";
    if (version === "2") return "participants";
  }
  return null;
}
