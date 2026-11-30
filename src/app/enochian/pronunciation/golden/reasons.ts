import type { StyleId } from "../rules";

/**
 * Where the engine's IPA differs from the spike's (`golden/*.json`, the
 * Python rules' readings of 2,024 plain words, exported 30 November
 * 2026), and why (plan 111, H3). The test requires the engine to equal
 * the fixture everywhere else, and every word listed here to differ.
 * No refusal class: the fixture was exported after the refusal filter,
 * and its four mixed-case keys ("OBZa") are read case-insensitively.
 */
export interface GoldenReason {
  why: string;
  styles: readonly StyleId[];
  words: readonly string[];
}

const DEE: readonly StyleId[] = ["dee-modern", "dee-1580s"];

export const GOLDEN_REASONS: Readonly<Record<string, GoldenReason>> = {
  "gd-vocalic-v": {
    why: "GD: a consonant before a vocalic V took an added vowel as if before a consonant (DVN against DUN), and Crowley's vowel count skipped V",
    styles: ["gd-regardie"],
    words:
      "AHMLICV AMRVH BVRISE DRVLTHE DVN DVXMA GEDVTH IHEDVTHARH IHEHVDETHA IHEHVSCH LVCE LVMRAD RV RVROI TORGV TVRBS ZEMBVGES ZOMDV".split(
        " ",
      ),
  },
  "gd-vocalic-v-crowley": {
    why: "The same, in Crowley's style, whose final-vowel rule also counts the vocalic V",
    styles: ["gd-crowley"],
    words:
      "AHMLICV AMRVH BVRISE DRVLTHE DVN DVXMA GEDVTH HANZVQ IHEDVTHARH IHEHVDETHA IHEHVSCH IVMD LVCE LVMRAD NLINZVB RV RVROI TORGV TVRBS VBRAH VLOH VNDAT VRAN VRDRAH VRELP ZEMBVGES ZOMDV".split(
        " ",
      ),
  },
  "raw-letter": {
    why: "Dee: the spike printed raw letters (Q as qu, PH as ph) or read a medial J as a consonant i; Q alone is now quu (Dee's notes, four to two), PH named as F, J read as I",
    styles: DEE,
    words: ["BEVEGJAH", "MPH", "Q", "QCOCASB", "QTING"],
  },
  "q-quu": {
    why: "Dee: a Q no vowel follows is quu, as four of his notes have it (Holquu, Quu, Vir q quu, A q lo quu), not qua as two others (O qua, Lors l qua)",
    styles: DEE,
    words: "CHISHOLQ HANZVQ HOLQ LORSLQ OQ VIRQ".split(" "),
  },
  "chr-phr-onset": {
    why: "Dee: CHR and PHR are English onsets like CR and FR (Chris té os), so a leading CH or PH is no longer a raw letter name and a medial PHR starts its syllable",
    styles: DEE,
    words: "APHRA APOPHRASZ CHRAMSA CHRISTEOS NPHRA PAPHRES PHRA".split(" "),
  },
  aqlo: {
    why: "Dee: a Q no vowel follows is its own syllable (A q lo); the spike put AQLO's two vowels in one",
    styles: DEE,
    words: ["AQLO"],
  },
  "final-g": {
    why: "Dee: a final G after a consonant is soft (Casarmg, Cocasg, Q ting; H2), not only after R",
    styles: DEE,
    words:
      "ARFAOLG BBANIFG BRANSG CAOSG CASARMG COCASG GISG LANG LEVITHMONG LRING OBELISONG QTING SAMVELG VARSG VASG VIXPALG VORSG ZARZILG ZONG ZONRENSG".split(
        " ",
      ),
  },
  "z-zod": {
    why: "Dee modern: Z said by its name is zod, as Dee writes it (Zod chis), not zed",
    styles: ["dee-modern"],
    words: ["CZNS", "NDZN", "RZLA", "Z", "ZCHIS", "ZLIDA", "ZNA"],
  },
  "early-artefact": {
    why: "Dee 1580s: the spike rewrote the modern output, losing a y before iu (IUDRA) and turning a spelled ZED into zod; the engine has its own value table",
    styles: ["dee-1580s"],
    words: ["IUBANLADAEC", "IUBENLADECE", "IUDRA", "IZED", "ZED"],
  },
  "stressed-a": {
    why: "Dee: a stressed syllable keeps its vowel. A silent final H closes nothing, so two syllables ending in a vowel and H stress the first (Qá dah), not a final A the spike then reduced to uh; and one syllable, stressed, keeps its A long (CA kay)",
    styles: DEE,
    words:
      "A AH AHAH AMCHIH AMRVH ASCLEH ASPAH BALTOH CA CLA COMMAH DA DAH DODSEH DODSIH DRAMAH FA GA GAH GALVAH GASLAH GLA GNA HA HOMTOH HUSEH IA IADNAH IBAH LA LAH LOGAH LONDOH LUAH MA MAAH MAH MOROH MOSPLEH NA NAH NOBLOH PA PAH PALGEH PELEH PHAMAH PILAH QADAH RA RNAH SA SAPAH SAPPOH SPA TA VA VBRAH VLOH VRDRAH XA ZA ZAH ZIMAH ZURAH".split(
        " ",
      ),
  },
  "word-rule": {
    why: "Dee: his note on the word overrides the rules (decision 12)",
    styles: DEE,
    words: ["IPAMIS", "LANSH", "LOHOLO", "TAGE", "UL", "ZNRZA"],
  },
};
