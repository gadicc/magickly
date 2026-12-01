/**
 * The Keys' words that magick.ly's lookup rules (U and V tried both ways,
 * a hyphen in a dictionary key ignored, a word split in two) do not file
 * under a headword of the dictionary, each with the headwords we read it
 * as, or none, and why (plan 114, D1; moved here from the app in plan
 * 115). Every link here is our reading, and the reason says what it rests
 * on; `keySpellings.test.ts` checks that each named headword exists, and
 * the app's test that its rules resolve none of these forms and that
 * every word of the Keys resolves or is listed. Ours, under CC BY 4.0.
 *
 * A spelling is the whole word: it differs from its headword in letters
 * (U and V, I and J and Y, a vowel added or dropped, a doubled letter, a
 * misprint the row's note records), never by a syllable more or less. A
 * form that would map to a part of it stays absent, its reason naming the
 * near headword, for the expert (plan 082). A word that is two run
 * together, one of a single letter the split will not try, is a join of
 * two headwords. The places are not kept here: they are the Keys' rows
 * whose word is the form.
 */

/** One word of the Keys, and the headwords we read it as. */
export interface KeySpelling {
  /** The Keys' word, as `lookup` has it. */
  form: string;
  /** One headword, two for a join, none if absent. */
  headwords: readonly string[];
  /**
   * `spelling`: Casaubon's print spells a headword (or two) otherwise.
   * `crowley`: every row with this lookup is one Casaubon's print lost,
   * so the form is Crowley's. `absent`: no headword.
   */
  kind: "spelling" | "crowley" | "absent";
  /**
   * What the reading rests on, beyond what the kind and headwords say:
   * a note, a page, a letter the rules don't explain. None where the
   * letters alone explain it (`keySpellings.test.ts` has the rule).
   */
  reason?: string;
}

/** Form | kind | headwords, `+` between two | reason, if any; a word a line. */
const TABLE = `
ZOMDV | spelling | ZOMD | Casaubon's V after E.K.'s doubtful X (the row's note)
PIAMOL | absent | | spelled out letter by letter in Key 1
VIIV | spelling | VIV |
IALPURG | spelling | IALPRG |
TAPVIN | spelling | TA+PUIM | one word in Casaubon, with N where PUIM has M; the app's earlier text read TA "as" and PUIM "sharp sickles"
DSONF | spelling | DS+SONF | DS and SONF run together, sharing the S
CRPL | spelling | CRP+L | Dee's English is "but one"; L is "one"
FGAOSGA | spelling | F+CAOSGA | Casaubon prints G for the C of CAOSGA (the row's note)
DSI | spelling | DS+I |
DOOAIP | spelling | DOOIAP |
RESTIL | spelling | RESTEL | the capitals LITSER read backwards; Dee's pronunciation "Rest el." has RESTEL
AAF | spelling | A+AF |
DUIV | spelling | D+VIV |
PIRIPSOL | spelling | PIRIPSON | L for the dictionary's N, with no note to explain it; for the expert (plan 082)
QCOCASB | spelling | Q+COCASB |
FETHARZI | spelling | F+ETHARZI |
BLIORA | spelling | BLIORAX | the dictionary's BLIORAX has an X more, with no note to explain it; for the expert (plan 082)
SDIU | spelling | S+DIU |
MALPURG | spelling | MALPRG |
FBLIARD | absent | | printed TBLIARD, corrected to F by Casaubon's text
CHIF | absent |  |
SOBHAATH | absent |  |
ISALMAN | spelling | I+SALMAN |
CHISTAD | absent |  |
QADAH | spelling | QAADAH | damaged in the print; H from the pronunciation "Qá dah."
VGEGI | absent |  |
ITA | spelling | I+TA |
SOLAMIAN | absent |  |
ABAIUONIN | absent |  |
AZIAGIAR | spelling | AZIAGIER |
IRGILCHISDA | absent |  |
BUFD | absent | | printed with F, perhaps a long s; the dictionary has BUSD (plan 082)
IADOIASMOMAR | spelling | IADOIASMOMA | an R more than the dictionary's IADOIASMOMA, with no note to explain it; for the expert (plan 082)
SOBCA | spelling | SOBA | a C more than the dictionary's SOBA, with no note to explain it; for the expert (plan 082)
CIAL | spelling | C+IAL |
ACHILDAO | spelling | A+CHILDAO |
ASOBAMA | spelling | A-SOBAM |
ACOCASB | spelling | A+COCASB |
ICORSCA | absent | | the dictionary has ORSCA, a part of it (plan 082)
AZIAZOR | spelling | AZIAZIOR | damaged in the print; read from the pronunciation "A zi a zor."
COCASG | spelling | COCASB | damaged in the print; A, S, G from the pronunciation "Co Casg."
GIZYAX | spelling | GIXYAX | Z for the dictionary's X, with no note to explain it; for the expert (plan 082)
LPATRALX | spelling | L+PATRALX |
TI | spelling | T+I |
NIISA | spelling | NIIS |
VONPH | spelling | VONPHO |
JUMD | spelling | IVMD | printed with J for I; the row's note: the same word as Key 18's IVMD
JIROSABE | crowley |  |
BAJIHIE | crowley | BAGHIE | J for the dictionary's G, as Crowley writes a G before I
PASAHASA | crowley | PASHS |
OIADA | crowley | OIAD |
DAS | crowley | DS |
TARINUTA | crowley | TRINT |
MIRECA | crowley | MIRC |
TAHILA | crowley | THIL |
DODASA | crowley | DODS |
TOLAHAME | crowley |  |
CAOSAGO | crowley | CAOSGO |
HOMIDA | crowley |  |
BERINU | crowley | BERIANU |
OROCAHE | crowley | OROCH |
MICAMA | crowley | MICMA |
AISARO | crowley | AISRO |
TOXA | crowley | TOX |
IVAME | crowley |  |
BALATIMA | crowley | BALTIM |
CASAREMANU | crowley | CASARMAN |
UPAAHI | crowley | UPAAH |
CAHISA | crowley | CHIS |
CAOSAJI | crowley | CAOSGI | J for the dictionary's G, as Crowley writes a G before I
ORESACORE | crowley | ORSCOR |
OMAXA | crowley | | OMA and XA would leave a fragment, not a word
MONASACI | crowley | MONASCI |
BAEOUIBE | crowley | BAEQUIB | O for the dictionary's Q, a letter Crowley's print may have misread
EMETAJISA | crowley | EMETGIS | J for the dictionary's G, as Crowley writes a G before I
LALPRT | spelling | LIALPRT | read from p.200's "L al purt", which prints no I
VIVIAPRT | absent | | read from the pronunciation "vivi a purt" (p. 200); Leitch has VIVIALPRT (plan 082)
SALAMANU | crowley | SALMAN |
BALATA | crowley | BALTAN | no N where the dictionary's BALTAN has one
ACARO | crowley | ACAR |
ODAZODI | crowley |  |
BUSADA | crowley | BUSD |
BELIORAXA | crowley | BLIORAX |
BALITA | crowley | BALIT |
INUSI | crowley | INSI |
YLS | spelling | YLSI |
DIALPRT | spelling | D+IALPRT |
BRINT | spelling | BRINTS | an S fewer than the dictionary's BRINTS, with no note to explain it; for the expert (plan 082)
TAXS | spelling | FAXS | Dee's margin, p. 194: "I find in the Call Taxs. I finde also in some words T or F indifferently used"
TASTAX | spelling | TUSTAX | damaged in the print; the pronunciation "Tas tax." gives TASTAX
VONPO | spelling | VONPHO | Dee's syllables give VONPO, without the H of VONPHO
AQLO | absent |  |
ADOHI | absent | | the dictionary has LOADOHI, of which it is a part (plan 082)
LUCIFTIAS | spelling | LUCIFTIAN | S for the dictionary's N, with no note to explain it; for the expert (plan 082)
NETAAIB | spelling | NETAAB |
GMICALZOMA | absent | | GMICALZO and MA would leave a fragment, not the word MA
ZYLNA | absent |  |
PIRIPSAX | spelling | PERIPSAX |
LNIBM | absent |  |
AGLTOLTORN | absent | | the dictionary has TOLTORN, a part of it (plan 082)
LSMNAD | spelling | L+SMNAD |
ORSCATBL | absent |  |
LCAPIMAO | spelling | L+CAPIMAO |
PII | spelling | PI |
`;

/** The table, in the Keys' order, frozen as the package's data is. */
export const KEY_SPELLINGS: readonly KeySpelling[] = Object.freeze(
  TABLE.trim()
    .split("\n")
    .map((line) => {
      const [form, kind, headwords, reason] = line.split(/ *\| */);
      return Object.freeze({
        form,
        kind: kind as KeySpelling["kind"],
        headwords: Object.freeze(headwords ? headwords.split("+") : []),
        ...(reason && { reason }),
      });
    }),
);

/** Each form's headwords, for the lookup. */
export const SPELLING_HEADWORDS: ReadonlyMap<string, readonly string[]> =
  new Map(KEY_SPELLINGS.map((one) => [one.form, one.headwords]));
