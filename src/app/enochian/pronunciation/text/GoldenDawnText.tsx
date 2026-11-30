import letters from "magick-data/enochian/letters";
import { H2 } from "@/app/PageText";
import Link from "@/ui/Link";
import { soundRespelled } from "../links";
import { pronounce } from "../pronounce";
import type { StyleId } from "../rules";
import { Ex, Figures, Layout, Page, Rule, Table } from "./parts";

/**
 * The Golden Dawn's rules (plan 111, decision 11, H1): the rule both
 * readers share, the letters beside `letters.json5`'s list, and where
 * Regardie and Crowley part. An English edition; literal children.
 */

/** Whose each of `letters.json5`'s `sounds.gd` is, as its header says. */
const WHOSE: Record<string, string> = {
  ...Object.fromEntries([..."ADMNPS"].map((l) => [l, "Westcott's list"])),
  ...Object.fromEntries([..."BEFHIORTXZ"].map((l) => [l, "the examples"])),
  ...Object.fromEntries([..."CLQV"].map((l) => [l, "Crowley's print"])),
  G: "Mathers",
};

/** What the rules make of a letter before a consonant, in a style. */
const before = (letter: string, style: StyleId) =>
  (pronounce(`${letter}BA`, style)?.trace ?? [])
    .filter((step) => "at" in step && step.at === 0)
    .map((step) => ("sound" in step ? soundRespelled(step.sound) : ""))
    .join("");

/** The rules' value of each letter beside the list's (H1). */
function LetterTable() {
  return (
    <Table>
      <thead>
        <tr>
          <th scope="col">Letter</th>
          <th scope="col">The rules, before a consonant</th>
          <th scope="col">The letter alone (letters.json5)</th>
          <th scope="col">Whose</th>
        </tr>
      </thead>
      <tbody>
        {Object.entries(letters).map(([letter, row]) => {
          const regardie = before(letter, "gd-regardie");
          const crowley = before(letter, "gd-crowley");
          return (
            <tr key={letter}>
              <td>{letter}</td>
              <td>
                {regardie}
                {crowley !== regardie && `; Crowley ${crowley}`}
              </td>
              <td>{row.sounds.gd}</td>
              <td>{WHOSE[letter]}</td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}

export default function GoldenDawnText() {
  return (
    <Layout
      id="gd-say"
      title="The Golden Dawn's pronunciation"
      contents={[
        ["gd-letters", "The letters"],
        ["gd-shared", "What both readers do"],
        ["gd-differ", "Where Regardie and Crowley differ"],
        ["gd-stress", "Stress"],
        ["gd-figures", "The figures"],
      ]}
    >
      <p>
        The Golden Dawn spoke Enochian so that it could be intoned.
        Mathers&apos; and Westcott&apos;s papers give the rule: a consonant that
        cannot join a vowel takes the vowel of its Hebrew letter&apos;s name (
        <Page work="regardie1940" page={297} leaf={289} />;{" "}
        <Page work="regardie1940" page={300} leaf={292} />
        ). Crowley printed the Keys spelled out so (
        <Page work="equinox1912no8" page={103} leaf={133} />
        ), and his and Regardie&apos;s recordings show it spoken: they share the
        rule and part at the ends of words, so each has a style. The{" "}
        <Link href="/enochian/pronunciation">overview</Link> describes the
        sources.
      </p>

      <H2 id="gd-letters">The letters</H2>
      <p>
        The rules&apos; value of each letter before a consonant differs from the
        syllable the dictionary&apos;s letter data gives a letter said alone,
        and the difference is whose each is. The letter data is a
        letter-by-letter list: A, D, M, N, P and S Westcott&apos;s, ten letters
        from the examples beside it, G from Mathers, and C, L, Q and V from
        Crowley&apos;s print. Sounding every letter so, D &quot;deh&quot; and N
        &quot;en&quot;, fits neither recording; both readers follow the Hebrew
        letter names, D &quot;dah&quot; from Daleth, N &quot;noo&quot; from Nun,
        as the rules do. The letter data stays as its sources give it.
      </p>
      <LetterTable />

      <H2 id="gd-shared">What both readers do</H2>
      <Rule id="gd.vowel">
        E is &quot;ay&quot; even at the end of a word, as both readers say it.{" "}
        <Ex regardie>GOHO goh-hoh</Ex>, <Ex regardie>EOLIS ay-oh-lee-sah</Ex>
      </Rule>
      <Rule id="gd.consonant">
        <Ex regardie>NOCO noh-koh</Ex>
      </Rule>
      <Rule id="gd.u-consonant">
        Elsewhere it is the vowel &quot;oo&quot;.{" "}
        <Ex regardie>VOVIN voh-vee-noo</Ex>
      </Rule>
      <Rule id="gd.hebrew-vowel">
        The heart of the system: B, F, H, M, P and R &quot;ay&quot;, C, K, D, L,
        S, T and X &quot;ah&quot;, N &quot;oo&quot;, Q &quot;oh&quot;.{" "}
        <Ex regardie>SONF soh-noof</Ex>, <Ex regardie>LONSA loh-noo-sah</Ex>
      </Rule>
      <Rule id="gd.z-zod">
        <Ex regardie>ZACAR zoh-dah-kah-ray</Ex>
      </Rule>
      <Rule id="gd.g-soft">
        <Ex regardie>BABAGE bah-bah-jay</Ex>
      </Rule>
      <Rule id="gd.g-jee">
        From Gimel. <Ex regardie>GRAA jee-rah-ah</Ex>
      </Rule>

      <H2 id="gd-differ">Where Regardie and Crowley differ</H2>
      <p>
        Regardie gives a final consonant its vowel; Crowley leaves it bare a
        little more often than not, and they part on X. On Regardie&apos;s Keys
        his style fits him better than Crowley&apos;s 89 times to 22; on
        Crowley&apos;s, Crowley&apos;s wins 14 to 9.
      </p>
      <Rule id="gd.final-vowel">
        <Ex regardie>OD oh-dah</Ex>, <Ex regardie>ZOMD zoh-doh-may-dah</Ex>
      </Rule>
      <Rule id="gd.final-bare">
        <Ex regardie>OL ohl</Ex>, <Ex regardie>HOLQ hoh-lahk</Ex>
      </Rule>
      <Rule id="gd.x-ex">
        Only five clearly heard words carry it, though all five fit it better
        than Crowley&apos;s tz, so it is the least certain of his rules.{" "}
        <Ex regardie>MADRIAX mah-dah-ree-ah-eks</Ex>
      </Rule>
      <Rule id="gd.final-vowel-crowley">
        As his print most often has it; his voice leaves more finals bare (24 to
        19), so here the rule follows the print.{" "}
        <Ex crowley>GOHED goh-hay-dah</Ex>
      </Rule>
      <Rule id="gd.final-bare-crowley">
        <Ex crowley>OD ohd</Ex>, <Ex crowley>MAPM mah-paym</Ex>
      </Rule>
      <Rule id="gd.x-tz">
        As the Hebrew Tzaddi. <Ex crowley>MADRIAX mah-dah-ree-ahts</Ex>
      </Rule>
      <Rule id="gd.z-zoda">
        <Ex crowley>ZLIDA zoh-dah-lee-dah</Ex>, where Regardie says{" "}
        <Ex regardie>ZLIDA zohd-lee-dah</Ex>
      </Rule>
      <p>
        Crowley&apos;s print is not one system: the rules match 344 of his 650
        printed forms in his own style (385 in Regardie&apos;s, since the print
        voices more finals than his reading does), and most of the rest are his
        own variations. So an entry shows his form beside the derived reading,
        without overriding it.
      </p>

      <H2 id="gd-stress">Stress</H2>
      <p>
        Nothing printed marks stress, and the recordings show it was not fixed:
        the readers agree on 22 of 50 words. Regardie leans to the
        second-to-last syllable, Crowley, tentatively, to the last. So the
        Golden Dawn&apos;s styles mark no stress.
      </p>

      <H2 id="gd-figures">The figures</H2>
      <p>
        Regardie&apos;s recordings are in copyright, so only counts from them
        are given. Added vowels are long in most of his words; S, L, R and,
        narrowly, M lean short, a tendency, not yet a rule.
      </p>
      <Figures
        ids={[
          "gd.crowley-print",
          "gd.styles",
          "gd.finals",
          "gd.final-e",
          "gd.stress",
          "gd.added-vowels",
        ]}
      />
    </Layout>
  );
}
