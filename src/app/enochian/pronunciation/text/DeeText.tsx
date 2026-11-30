import { H2, H3 } from "@/app/PageText";
import Cite from "@/sources/Cite";
import Link from "@/ui/Link";
import { DEE_NOTES, MISSES } from "../deeNotes";
import { soundRespelled } from "../links";
import { DEE_VALUES, DEE_WORD_RULES } from "../rules";
import { Ex, Figures, Layout, Page, Rule, Table } from "./parts";

/**
 * Dee's rules (plan 110, decision 11): every rule from his notes beside
 * the Keys, the notes the rules miss and why, and the English of the
 * 1580s. An English edition; literal children.
 */

/** The slots of Dee's styles' values shown side by side, and their names. */
const SLOTS =
  "a.long a.short a.r e.long e.short e.r i.long i.short o.long o.short o.r u.long u.short r name.h name.k name.z".split(
    " ",
  );
const slotName = (slot: string) => {
  const [letter, kind] = slot.toUpperCase().split(".");
  if (letter === "NAME") return `${kind} by its name`;
  if (!kind) return "R with no vowel";
  return `${letter} ${{ LONG: "in an open syllable", SHORT: "in a closed syllable", R: "before R" }[kind]}`;
};

function ValueTable() {
  const cell = (ipa: string) => `${soundRespelled(ipa)} /${ipa}/`;
  return (
    <Table>
      <thead>
        <tr>
          <th scope="col">Letter</th>
          <th scope="col">Modern</th>
          <th scope="col">1580s</th>
        </tr>
      </thead>
      <tbody>
        {SLOTS.map((slot) => {
          const [early, rule] = DEE_VALUES["dee-1580s"][slot];
          return (
            <tr key={slot}>
              <td>{slotName(slot)}</td>
              <td>{cell(DEE_VALUES["dee-modern"][slot][0])}</td>
              <td>
                <a href={`#${rule}`}>{cell(early)}</a>
              </td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}

/** The notes the general rules miss, by why, each with its page. */
function Misses() {
  return Object.entries(MISSES).map(([why, text]) => (
    <div key={why}>
      <H3>{text[0].toUpperCase() + text.slice(1).replace(/ \(.*\)$/, "")}</H3>
      <ul>
        {DEE_NOTES.filter((note) => note.miss === why).map((note) => {
          const rule = DEE_WORD_RULES[note.word]?.rule;
          return (
            <li key={`${note.word} ${note.note}`}>
              {rule ? <a href={`#${rule}`}>{note.word}</a> : note.word}: “
              {note.note}” (
              <Cite work="casaubon1659" leaf={note.leaf} plain rel="noreferrer">
                p. {note.page}
              </Cite>
              ){note.missIn === "dee-1580s" && ", in the 1580s style only"}
            </li>
          );
        })}
      </ul>
    </div>
  ));
}

export default function DeeText() {
  return (
    <Layout
      id="dee-say"
      title="Dee's pronunciation"
      contents={[
        ["dee-syllables", "Syllables and stress"],
        ["dee-letters", "The letters"],
        ["dee-vowels", "Vowels, in modern English"],
        ["dee-words", "Notes on single words"],
        ["dee-figures", "How far the rules agree"],
        ["dee-1580s", "The English of the 1580s"],
      ]}
    >
      <p>
        As the Keys were dictated to him, Dee wrote beside many words how to say
        them: a syllable break, an accent, a rhyme, a count of syllables.
        Casaubon printed his notes in 1659, in{" "}
        <i>A True &amp; Faithful Relation</i>, and they are the evidence here; a
        rule that rests on nothing of Dee&apos;s says it is our own convention.
        Both of Dee&apos;s styles share the syllables, letters and stress; only
        the sounds differ. The{" "}
        <Link href="/enochian/pronunciation">overview</Link> explains the
        styles.
      </p>

      <H2 id="dee-syllables">Syllables and stress</H2>
      <Rule id="dee.syllables">
        Even two vowels together: &quot;Fa á ip&quot;, &quot;Ca os go&quot;,
        &quot;Mi ca o li&quot;. Which takes the consonants between is our
        convention. <Ex dee="CAOSGO">kay-OS-goh</Ex>
      </Rule>
      <Rule id="dee.letter-name">
        As Dee writes &quot;Pe de&quot; for PD, &quot;es di u&quot; for SDIU,
        &quot;EM&quot; for M. CH, SH and TH are said letter by letter, and W as
        &quot;double u&quot;: our convention, as no word of Dee&apos;s needs it.{" "}
        <Ex dee="PD">pee-DEE</Ex>
      </Rule>
      <Rule id="dee.final-syllabic">
        As in Dee&apos;s &quot;Vnd L&quot;; a final N is not.{" "}
        <Ex dee="TIOBL">ty-OB-el</Ex>, <Ex dee="MAPM">map-EM</Ex>
      </Rule>
      <Rule id="dee.z-zod">
        As Dee writes it: &quot;E tham zod&quot;, &quot;Zod chis&quot;, &quot;Pa
        ra di zod&quot;. <Ex dee="ZLIDA">zod-LY-duh</Ex>
      </Rule>
      <Rule id="dee.vowelless-r">
        &quot;Malprg, as Malpurg&quot;, &quot;PRGE as purge&quot;, &quot;GRSAM …
        as Gursam&quot;. <Ex dee="MALPRG">mal-PURJ</Ex>
      </Rule>
      <Rule id="dee.q-alone">
        &quot;O qua&quot;, &quot;A q lo&quot;. <Ex dee="HOLQ">hol-KWA</Ex>
      </Rule>
      <Rule id="dee.stress">
        Dee marks the stressed syllable of many words with an accent, and they
        fit this pattern. <Ex dee="NOCO">NOH-koh</Ex>,{" "}
        <Ex dee="MICALZO">my-KAL-zoh</Ex>, <Ex dee="BABALON">bay-BAY-lon</Ex>
      </Rule>

      <H2 id="dee-letters">The letters</H2>

      <Rule id="dee.c-soft">
        &quot;Si i&quot; beside CIAL. <Ex dee="NONCI">NON-sy</Ex>
      </Rule>
      <Rule id="dee.c-hard">
        &quot;Ka&quot; beside SOBCA. <Ex early="CAOSGO">kah-OS-gaw</Ex>
      </Rule>
      <Rule id="dee.ch">
        &quot;Chis, as Kis&quot;. <Ex dee="CHIS">kis</Ex>
      </Rule>
      <Rule id="dee.ch-final">
        TELOCH &quot;as och in hotch pot&quot;, ADROCH &quot;as otch&quot;.{" "}
        <Ex dee="TELOCH">tee-LOTCH</Ex>
      </Rule>
      <Rule id="dee.g-soft">
        &quot;jeh&quot; beside GEH, &quot;jen&quot; beside BABAGEN.{" "}
        <Ex dee="BABAGE">bay-BAJ</Ex>
      </Rule>
      <Rule id="dee.g-final">
        TOLTORG &quot;org as in george&quot;, BALZARG &quot;arg as in
        barge&quot;, CASARMG &quot;the g as in scurge&quot;, COCASG &quot;g as
        dg&quot;. Two rules for single words carry where Dee says otherwise.{" "}
        <Ex dee="TOLTORG">tol-TORJ</Ex>, <Ex dee="VORSG">vorsj</Ex>
      </Rule>
      <Rule id="dee.g-hard">
        AG &quot;as agg in nag&quot;, DOSIG &quot;as big&quot;.{" "}
        <Ex dee="AG">ag</Ex>, <Ex dee="GRAA">GRAY-uh</Ex>
      </Rule>
      <Rule id="dee.i-consonant">
        &quot;Iad, as Yad&quot;, &quot;yadnah&quot;. Why Dee had to say so is in{" "}
        <a href="#dee-1580s">the 1580s</a> below. <Ex dee="IAD">yad</Ex>
      </Rule>
      <Rule id="dee.u-consonant">
        U and V are one letter in Dee&apos;s spelling.{" "}
        <Ex dee="VOVIN">voh-VIN</Ex>
      </Rule>
      <Rule id="dee.q">
        As in English. <Ex dee="QAAN">kway-AN</Ex>
      </Rule>
      <Rule id="dee.digraph">
        Dee writes THIL as one syllable. <Ex dee="DORPHA">DOR-fuh</Ex>
      </Rule>
      <Rule id="dee.consonant">
        <Ex dee="MADRIAX">may-DRY-aks</Ex>
      </Rule>
      <Rule id="dee.h-silent">
        As in English &quot;ah&quot;. It closes nothing, so the first of two
        syllables takes the stress, as in Dee&apos;s &quot;Qá dah&quot;.{" "}
        <Ex dee="SAPAH">SAY-puh</Ex>
      </Rule>
      <Rule id="dee.final-e-silent">
        ZORGE, Dee says, is &quot;of one syllable&quot;.{" "}
        <Ex dee="ZORGE">zorj</Ex>
      </Rule>

      <H2 id="dee-vowels">Vowels, in modern English</H2>

      <Rule id="dee.vowel-long">
        As in &quot;paper&quot;. <Ex dee="NOCO">NOH-koh</Ex>
      </Rule>
      <Rule id="dee.vowel-short">
        As in &quot;pan&quot;. <Ex dee="SONF">sonf</Ex>
      </Rule>
      <Rule id="dee.vowel-r">
        As in &quot;bar&quot;, &quot;for&quot;, &quot;fur&quot;.{" "}
        <Ex dee="BALZARG">bal-ZARJ</Ex>
      </Rule>
      <Rule id="dee.u-medial">
        As in &quot;lunar&quot;. <Ex dee="TORZU">TOR-zoo</Ex>
      </Rule>
      <Rule id="dee.final-a">
        As in &quot;sofa&quot;; a word of one syllable is stressed, so keeps it
        long. <Ex dee="NOTHOA">noh-THOH-uh</Ex>, <Ex dee="CA">kay</Ex>
      </Rule>

      <H2 id="dee-words">Notes on single words</H2>
      <p>
        Where Dee&apos;s note gives a word a sound the rules do not, a rule for
        that word alone follows it, in both of his styles.
      </p>
      <Rule id="dee.word.ipamis">
        &quot;Pronounce it IPAMIS … the A pronounced short.&quot;{" "}
        <Ex dee="IPAMIS">eye-PA-mis</Ex>
      </Rule>
      <Rule id="dee.word.loholo">
        &quot;Call it Loholo. Long, the first syllable accented.&quot;{" "}
        <Ex dee="LOHOLO">LOH-hoh-loh</Ex>
      </Rule>
      <Rule id="dee.word.ul">
        &quot;With such sound to U. as we pronounce yew, whereof bows are
        made.&quot; <Ex dee="UL">yool</Ex>
      </Rule>
      <Rule id="dee.word.tage">
        &quot;Tagé.&quot;, the final E sounded and stressed.{" "}
        <Ex dee="TAGE">tay-JEE</Ex>
      </Rule>
      <Rule id="dee.word.lansh">
        &quot;LANSH as Lonsh.&quot; <Ex dee="LANSH">lonsh</Ex>
      </Rule>
      <Rule id="dee.word.znrza">
        &quot;Call it Zurza.&quot; The N is not said.{" "}
        <Ex dee="ZNRZA">ZUR-zuh</Ex>
      </Rule>
      <Rule id="dee.word.abramg">
        &quot;Ab ramg. g, not as dg.&quot; <Ex dee="ABRAMG">ay-BRAMG</Ex>
      </Rule>
      <Rule id="dee.word.dsabramg">
        &quot;Dsabramg. [g not as dg.]&quot;{" "}
        <Ex dee="DSABRAMG">dee-SAY-bramg</Ex>
      </Rule>

      <H2 id="dee-figures">How far the rules agree</H2>
      <p>
        The rules, without those for single words, are measured against every
        note of Dee&apos;s that says something definite about a word; the notes
        they miss are listed below by why. Syllable breaks alone are not scored,
        since some follow the dictation.
      </p>
      <Figures
        ids={[
          "dee.accents",
          "dee.sound-notes",
          "dee.syllable-counts",
          "dee.lexicon",
        ]}
      />
      <Misses />

      <H2 id="dee-1580s">The English of the 1580s</H2>
      <p>
        Dee read his spellings as an Englishman of his day, before the Great
        Vowel Shift was done. The 1580s style keeps the syllables, letters and
        stress above and changes about sixteen sounds, each from two of his
        contemporaries: John Hart, whose <i>An Orthographie</i> (1569) is read
        through Otto Jespersen&apos;s study (1907), and William Bullokar, whose{" "}
        <i>Booke at large</i> (1580) Max Plessow reprinted (1906). Both say how
        the English sounded Latin&apos;s vowels, as a Latinist like Dee would
        read a strange word. No source gives 1580s readings word by word, so
        every one is derived.
      </p>
      <ValueTable />
      <p>
        Two things stand out. E is &quot;ay&quot;, a held e with no glide, not
        today&apos;s &quot;ee&quot;: Hart says the English sounded all the Latin
        vowels rightly except I (
        <Page work="jespersen1907" page={27} leaf={36} />
        ), and Bullokar that E in Latin had only his &quot;e flat&quot;, the
        open e of &quot;sea&quot; as he said it (
        <Page work="plessow1906" page={255} leaf={410} />
        ). And Bullokar says that an I before a vowel at the start of a syllable
        sounded as the old name of G, &quot;j&quot; (
        <Page work="plessow1906" page={256} leaf={411} />
        ): a reader of 1580 would have said IAD as &quot;jad&quot;. That is why
        Dee kept writing &quot;Iad, as Yad&quot;, &quot;yadnah&quot; and
        &quot;Yal&quot;; both of his styles follow his note.
      </p>
      <Rule id="early.a">
        As in &quot;father&quot;: it had not yet moved towards the
        &quot;ay&quot; of &quot;name&quot;.{" "}
        <Ex early="MADRIAX">mah-DREI-aks</Ex>
      </Rule>
      <Rule id="early.e">
        <Ex early="TELOCH">tay-LOTCH</Ex>
      </Rule>
      <Rule id="early.i">
        As in &quot;vein&quot;: Hart spells it &quot;ei&quot;.{" "}
        <Ex early="MICALZO">mei-KAL-zaw</Ex>
      </Rule>
      <Rule id="early.o">
        As in &quot;law&quot; and &quot;hot&quot;; in Latin, Bullokar says, it
        had the sound of its name only. <Ex early="GOHO">GAW-haw</Ex>
      </Rule>
      <Rule id="early.u">
        &quot;Yoo&quot; is its old name; &quot;uu&quot; is the vowel of
        &quot;put&quot;, before English split it from &quot;cut&quot;.
        Dee&apos;s own &quot;U as yew&quot; agrees.{" "}
        <Ex early="UGEG">yoo-JEG</Ex>, <Ex early="LUSDAN">luus-DAN</Ex>
      </Rule>
      <Rule id="early.vowel-r">
        Where today&apos;s English merges E, I and U before R into
        &quot;ur&quot;. Our reading of the period, not a page of a source.{" "}
        <Ex early="BUSDIR">buus-DIRR</Ex>
      </Rule>
      <Rule id="early.letter-names">
        As Bullokar lists them: &quot;bee&quot; and &quot;dee&quot; with a sharp
        e, &quot;ef&quot;, &quot;el&quot; and &quot;em&quot; with a flat one,
        and K &quot;ka&quot;. Dee&apos;s &quot;Pe de&quot; for PD agrees.{" "}
        <Ex early="MAPM">map-EM</Ex>
      </Rule>
    </Layout>
  );
}
