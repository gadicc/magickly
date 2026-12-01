/**
 * The Keys' words that the lookup's rules (`dictionaryKeys.ts`) do not
 * file under a headword, each with the headwords we read it as, or none,
 * and why (plan 114, D1). Every link here is our reading, and the reason
 * says what it rests on; `keySpellings.test.ts` checks that each named
 * headword exists, that the rules resolve none of these forms, and that
 * every word of the Keys resolves or is listed.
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
  /** Why: the evidence. */
  reason: string;
}

/** Form | kind | headwords, `+` between two | reason; one word a line. */
const TABLE = `
ZOMDV | spelling | ZOMD | Casaubon's V after E.K.'s doubtful X; the dictionary has ZOMD
PIAMOL | absent | | spelled out letter by letter in Key 1; not in the dictionary
VIIV | spelling | VIV | Casaubon's spelling; the dictionary has VIV
IALPURG | spelling | IALPRG | Casaubon's spelling; the dictionary has IALPRG
TAPVIN | spelling | TA+PUIM | one word in Casaubon, two (TA, PUIM) in the dictionary
DSONF | spelling | DS+SONF | DS and SONF run together, sharing the S
CRPL | spelling | CRP+L | CRP and L run together ("but one"); a one-letter part is too short to split on
FGAOSGA | spelling | F+CAOSGA | F and CAOSGA run together, Casaubon printing G for the C of CAOSGA
DSI | spelling | DS+I | DS and I run together; a one-letter part is too short to split on
DOOAIP | spelling | DOOIAP | Casaubon's spelling; the dictionary has DOOIAP
RESTIL | spelling | RESTEL | the capitals LITSER read backwards; Dee's pronunciation "Rest el." and the dictionary have RESTEL
AAF | spelling | A+AF | A and AF run together; a one-letter part is too short to split on
DUIV | spelling | D+VIV | D and UIV (VIV) run together; a one-letter part is too short to split on
PIRIPSOL | spelling | PIRIPSON | Casaubon's spelling; the dictionary has PIRIPSON
QCOCASB | spelling | Q+COCASB | Q and COCASB run together; a one-letter part is too short to split on
FETHARZI | spelling | F+ETHARZI | F and ETHARZI run together; a one-letter part is too short to split on
BLIORA | spelling | BLIORAX | Casaubon's spelling; the dictionary has BLIORAX
SDIU | spelling | S+DIU | S and DIU run together; a one-letter part is too short to split on
MALPURG | spelling | MALPRG | Casaubon's spelling; the dictionary has MALPRG
FBLIARD | absent | | Casaubon's corrected F for T; not in the dictionary
CHIF | absent | | Key 6.25's "are": not in the dictionary
SOBHAATH | absent | | Key 6.39's "whose works": not in the dictionary
ISALMAN | spelling | I+SALMAN | I and SALMAN run together; a one-letter part is too short to split on
CHISTAD | absent | | Key 7.27's "are as the third": not in the dictionary
QADAH | spelling | QAADAH | Casaubon's spelling; the dictionary has QAADAH
VGEGI | absent | | Key 7.51's "waxeth strong": not in the dictionary
ITA | spelling | I+TA | I and TA run together; a one-letter part is too short to split on
SOLAMIAN | absent | | Key 8.14's "whose long continuance": not in the dictionary
ABAIUONIN | absent | | Key 8.17's "to the stooping Dragons": not in the dictionary
AZIAGIAR | spelling | AZIAGIER | Casaubon's spelling; the dictionary has AZIAGIER
IRGILCHISDA | absent | | Key 8.21's "How many are there": not in the dictionary
BUFD | absent | | Key 8.23's "in the glory": not in the dictionary
IADOIASMOMAR | spelling | IADOIASMOMA | Casaubon's spelling; the dictionary has IADOIASMOMA
SOBCA | spelling | SOBA | Casaubon's spelling; the dictionary has SOBA
CIAL | spelling | C+IAL | C and IAL run together; a one-letter part is too short to split on
ACHILDAO | spelling | A+CHILDAO | A and CHILDAO run together; a one-letter part is too short to split on
ASOBAMA | spelling | A-SOBAM | Casaubon's spelling; the dictionary has A-SOBAM
ACOCASB | spelling | A+COCASB | A and COCASB run together; a one-letter part is too short to split on
ICORSCA | absent | | the dictionary has ORSCA, a part of it
AZIAZOR | spelling | AZIAZIOR | Casaubon's spelling; the dictionary has AZIAZIOR
COCASG | spelling | COCASB | Casaubon's spelling, damaged in the print; the dictionary has COCASB
GIZYAX | spelling | GIXYAX | Casaubon's spelling; the dictionary has GIXYAX
LPATRALX | spelling | L+PATRALX | L and PATRALX run together; a one-letter part is too short to split on
TI | spelling | T+I | T and I run together; a one-letter part is too short to split on
NIISA | spelling | NIIS | Casaubon's spelling; the dictionary has NIIS
VONPH | spelling | VONPHO | Casaubon's spelling; the dictionary has VONPHO
JUMD | spelling | IVMD | printed with J for I; the row's note: the same word as Key 18's IVMD, which the dictionary has
JIROSABE | crowley | | Crowley's form, where Casaubon's print lost Dee's
BAJIHIE | crowley | BAGHIE | Crowley's form, where Casaubon's print lost Dee's; the dictionary has BAGHIE
PASAHASA | crowley | PASHS | Crowley's form, where Casaubon's print lost Dee's; the dictionary has PASHS
OIADA | crowley | OIAD | Crowley's form, where Casaubon's print lost Dee's; the dictionary has OIAD
DAS | crowley | DS | Crowley's form, where Casaubon's print lost Dee's; the dictionary has DS
TARINUTA | crowley | TRINT | Crowley's form, where Casaubon's print lost Dee's; the dictionary has TRINT
MIRECA | crowley | MIRC | Crowley's form, where Casaubon's print lost Dee's; the dictionary has MIRC
TAHILA | crowley | THIL | Crowley's form, where Casaubon's print lost Dee's; the dictionary has THIL
DODASA | crowley | DODS | Crowley's form, where Casaubon's print lost Dee's; the dictionary has DODS
TOLAHAME | crowley | | Crowley's form, where Casaubon's print lost Dee's
CAOSAGO | crowley | CAOSGO | Crowley's form, where Casaubon's print lost Dee's; the dictionary has CAOSGO
HOMIDA | crowley | | Crowley's form, where Casaubon's print lost Dee's
BERINU | crowley | BERIANU | Crowley's form, where Casaubon's print lost Dee's; the dictionary has BERIANU
OROCAHE | crowley | OROCH | Crowley's form, where Casaubon's print lost Dee's; the dictionary has OROCH
MICAMA | crowley | MICMA | Crowley's form, where Casaubon's print lost Dee's; the dictionary has MICMA
AISARO | crowley | AISRO | Crowley's form, where Casaubon's print lost Dee's; the dictionary has AISRO
TOXA | crowley | TOX | Crowley's form, where Casaubon's print lost Dee's; the dictionary has TOX
IVAME | crowley | | Crowley's form, where Casaubon's print lost Dee's
BALATIMA | crowley | BALTIM | Crowley's form, where Casaubon's print lost Dee's; the dictionary has BALTIM
CASAREMANU | crowley | CASARMAN | Crowley's form, where Casaubon's print lost Dee's; the dictionary has CASARMAN
UPAAHI | crowley | UPAAH | Crowley's form, where Casaubon's print lost Dee's; the dictionary has UPAAH
CAHISA | crowley | CHIS | Crowley's form, where Casaubon's print lost Dee's; the dictionary has CHIS
CAOSAJI | crowley | CAOSGI | Crowley's form, where Casaubon's print lost Dee's; the dictionary has CAOSGI
ORESACORE | crowley | ORSCOR | Crowley's form, where Casaubon's print lost Dee's; the dictionary has ORSCOR
OMAXA | crowley | | Crowley's form, where Casaubon's print lost Dee's; OMA and XA would leave a fragment, not a word
MONASACI | crowley | MONASCI | Crowley's form, where Casaubon's print lost Dee's; the dictionary has MONASCI
BAEOUIBE | crowley | BAEQUIB | Crowley's form, where Casaubon's print lost Dee's; the dictionary has BAEQUIB
EMETAJISA | crowley | EMETGIS | Crowley's form, where Casaubon's print lost Dee's; the dictionary has EMETGIS
LALPRT | spelling | LIALPRT | read from p.200's "L al purt", which prints no I; the dictionary has LIALPRT
VIVIAPRT | absent | | Key 16.2's "second flame": not in the dictionary
SALAMANU | crowley | SALMAN | Crowley's form, where Casaubon's print lost Dee's; the dictionary has SALMAN
BALATA | crowley | BALTAN | Crowley's form, where Casaubon's print lost Dee's; the dictionary has BALTAN
ACARO | crowley | ACAR | Crowley's form, where Casaubon's print lost Dee's; the dictionary has ACAR
ODAZODI | crowley | | Crowley's form, where Casaubon's print lost Dee's
BUSADA | crowley | BUSD | Crowley's form, where Casaubon's print lost Dee's; the dictionary has BUSD
BELIORAXA | crowley | BLIORAX | Crowley's form, where Casaubon's print lost Dee's; the dictionary has BLIORAX
BALITA | crowley | BALIT | Crowley's form, where Casaubon's print lost Dee's; the dictionary has BALIT
INUSI | crowley | INSI | Crowley's form, where Casaubon's print lost Dee's; the dictionary has INSI
YLS | spelling | YLSI | Casaubon's spelling; the dictionary has YLSI
DIALPRT | spelling | D+IALPRT | D and IALPRT run together; a one-letter part is too short to split on
BRINT | spelling | BRINTS | Casaubon's spelling; the dictionary has BRINTS
TAXS | spelling | FAXS | Dee's margin, p. 194: "I find in the Call Taxs. I finde also in some words T or F indifferently used"; the dictionary has FAXS
TASTAX | spelling | TUSTAX | Casaubon's spelling, damaged in the print; the dictionary has TUSTAX
VONPO | spelling | VONPHO | Casaubon's spelling; the dictionary has VONPHO
AQLO | absent | | Key 18.19's "in thy": not in the dictionary
ADOHI | absent | | the dictionary has LOADOHI, of which it is a part
LUCIFTIAS | spelling | LUCIFTIAN | Casaubon's spelling; the dictionary has LUCIFTIAN
NETAAIB | spelling | NETAAB | Casaubon's spelling; the dictionary has NETAAB
GMICALZOMA | absent | | Key 19.35's "with a power of understanding": not in the dictionary; GMICALZO and MA would leave a fragment, not the word MA
ZYLNA | absent | | Key 19.58's "in it self": not in the dictionary
PIRIPSAX | spelling | PERIPSAX | Casaubon's spelling; the dictionary has PERIPSAX
LNIBM | absent | | Key 19.66's "one season": not in the dictionary
AGLTOLTORN | absent | | the dictionary has TOLTORN, a part of it
LSMNAD | spelling | L+SMNAD | L and SMNAD run together; a one-letter part is too short to split on
ORSCATBL | absent | | Key 19.98's "his buildings": not in the dictionary
LCAPIMAO | spelling | L+CAPIMAO | L and CAPIMAO run together; a one-letter part is too short to split on
PII | spelling | PI | Casaubon's spelling; the dictionary has PI
`;

/** The table, in the Keys' order. */
export const KEY_SPELLINGS: readonly KeySpelling[] = TABLE.trim()
  .split("\n")
  .map((line) => {
    const [form, kind, headwords, reason] = line.split(/ *\| */);
    return {
      form,
      kind: kind as KeySpelling["kind"],
      headwords: headwords ? headwords.split("+") : [],
      reason,
    };
  });

/** Each form's headwords, for the lookup. */
export const SPELLING_HEADWORDS: ReadonlyMap<string, readonly string[]> =
  new Map(KEY_SPELLINGS.map((one) => [one.form, one.headwords]));
