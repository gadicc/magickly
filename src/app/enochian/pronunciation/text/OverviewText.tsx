import type { ReactNode } from "react";
import { H2, List } from "@/app/PageText";
import UiRichText from "@/i18n/UiRichText";
import Link from "@/ui/Link";
import { RESPELLING } from "../respell";
import { Ex, Layout, Page, Table } from "./parts";

/**
 * The pronunciation overview (plan 111, decision 11): the two traditions,
 * the four styles, how to read a respelling and where the evidence comes
 * from. An English edition, as the tablets' pages are; literal children,
 * so that site search reads them.
 */

/** A row of the respelling key: sounds, their spelling and a word with them. */
function K({ ipa, children }: { ipa: string; children: ReactNode }) {
  const sounds = ipa.split(" ");
  return (
    <tr data-ipa={ipa}>
      <td>
        <b>{sounds.map((one) => RESPELLING[one]).join(", ")}</b>
      </td>
      <td>{sounds.map((one) => `/${one}/`).join(" ")}</td>
      <td>{children}</td>
    </tr>
  );
}

export default function OverviewText() {
  return (
    <Layout
      id="say-overview"
      title="Saying Enochian"
      contents={[
        ["say-traditions", "Two traditions"],
        ["say-styles", "Four styles"],
        ["say-respelling", "Reading a respelling"],
        ["say-recordings", "What the recordings show"],
        ["say-evidence", "Where the evidence comes from"],
      ]}
    >
      <p>
        No one recorded how the angels themselves sounded. What survives is
        Dee&apos;s notes on how to say the words of the Keys, written beside
        them as they were dictated, and the way the Golden Dawn said them three
        centuries later. Every entry in the{" "}
        <Link href="/enochian/dictionary">Enochian dictionary</Link> that is a
        single word shows a reading in four styles, worked out from the word by
        rules, and opens the working on a tap of &quot;How?&quot;. Each rule
        names its evidence, on two pages:{" "}
        <Link href="/enochian/pronunciation/golden-dawn">
          the Golden Dawn&apos;s rules
        </Link>{" "}
        and <Link href="/enochian/pronunciation/dee">Dee&apos;s rules</Link>.
      </p>

      <H2 id="say-traditions">Two traditions</H2>
      <p>
        <b>Dee&apos;s.</b> As the Keys were dictated to him, Dee wrote how to
        say many of the words in the margin: &quot;Iad, as Yad&quot;,
        &quot;Malprg, as Malpurg&quot;, an accent on a syllable, a count of
        syllables. Meric Casaubon printed them in 1659 (
        <Page work="casaubon1659" page={86} leaf={179} />
        ). They read the letters as an Englishman of the 1580s would, so his
        style comes in two Englishes: as a reader of English hears the letters
        today, and as Dee&apos;s contemporaries said them.
      </p>
      <p>
        <b>The Golden Dawn&apos;s.</b> So that the Keys could be intoned, the
        Order gave a consonant before another consonant the vowel of its Hebrew
        letter&apos;s name: N is &quot;noo&quot;, from Nun. Crowley printed the
        Keys so in 1912 (
        <Page work="equinox1912no8" page={103} leaf={133} />
        ).{" "}
        <UiRichText
          message={
            /*i18n*/ "Crowley recorded the first two Keys and Israel Regardie the first eleven. Both follow this rule, but they differ at the ends of words and on X. That gives us two Golden Dawn styles."
          }
        />
      </p>

      <H2 id="say-styles">Four styles</H2>
      <List>
        <li>
          <b>GD · Regardie</b>, the default: a final consonant takes its vowel.{" "}
          <Ex regardie>OD oh-dah</Ex>
        </li>
        <li>
          <b>GD · Crowley</b>: a final consonant is mostly bare.{" "}
          <Ex crowley>OD ohd</Ex>
        </li>
        <li>
          <b>Dee · Modern</b>: Dee&apos;s syllables and stress, the letters as
          English reads them now. <Ex dee>TELOCH tee-LOTCH</Ex>
        </li>
        <li>
          <b>Dee · 1580s</b>: the same, with the sounds of Dee&apos;s day.{" "}
          <Ex early>TELOCH tay-LOTCH</Ex>
        </li>
      </List>
      <p>
        A reading worked out by the rules is <i>derived</i>. One a source prints
        for that word is <i>attested</i>, and shown as printed, with its page:
        Dee&apos;s note, Crowley&apos;s form, or Gerald Schueler&apos;s from{" "}
        <i>Enochian Magic: A Practical Manual</i>, which gives no page per word.
        A note of Dee&apos;s on one word overrides the rules in his styles, and
        the working says so.
      </p>

      <H2 id="say-respelling">Reading a respelling</H2>
      <p>
        The large letters on an entry are a respelling: the word written as an
        English reader would spell its sounds, in the system Wikipedia uses
        (&quot;ay&quot;, &quot;ee&quot;, &quot;eye&quot;, &quot;oh&quot;,
        &quot;oo&quot;, &quot;ah&quot;). Hyphens part the syllables. In
        Dee&apos;s styles the stressed syllable is in capitals; the Golden
        Dawn&apos;s mark none, since the two readers stress the same syllable in
        only 22 of 50 words they both read, and neither follows one rule. Every
        sound the rules can give is in this key; the sounds of the 1580s with no
        exact match today take the nearest spelling, and are explained.
      </p>
      <Table>
        <thead>
          <tr>
            <th scope="col">Spelled</th>
            <th scope="col">IPA</th>
            <th scope="col">As in</th>
          </tr>
        </thead>
        <tbody>
          <K ipa="æ">cat</K>
          <K ipa="a">
            cat, said further back, as in the north of England: the 1580s short
            A
          </K>
          <K ipa="ɑː">father</K>
          <K ipa="aː">
            father: the 1580s long A, a back vowel said with the mouth wide
            open, as Hart describes it
          </K>
          <K ipa="eɪ">day</K>
          <K ipa="eː">
            day without the glide to ee, a held e, as in Scots: the 1580s E
          </K>
          <K ipa="ɛ">bed</K>
          <K ipa="iː">see</K>
          <K ipa="ɪ">bid</K>
          <K ipa="aɪ">eye; written y after a consonant but y (my-KAL-zoh)</K>
          <K ipa="ei">vein: the 1580s long I, e gliding to ee</K>
          <K ipa="ɒ">hot, as said in England</K>
          <K ipa="ɔ">hot, rounder: the 1580s short O</K>
          <K ipa="oʊ">go</K>
          <K ipa="ɔː">law, as said in England: the 1580s long O</K>
          <K ipa="ʌ">cut</K>
          <K ipa="ʊ">
            put: the 1580s short U, before English split the vowels of put and
            cut
          </K>
          <K ipa="uː">food</K>
          <K ipa="juː">use</K>
          <K ipa="iu">yew, i gliding to oo: the 1580s long U</K>
          <K ipa="ɜː">fur; with the R of the word, ur (mal-PURJ)</K>
          <K ipa="ə">the a of sofa</K>
          <K ipa="b d f h k l m n p s t v w z">as in English</K>
          <K ipa="ɡ">go, always hard; gh before e, i or y</K>
          <K ipa="dʒ">jam, gem</K>
          <K ipa="kw">queen</K>
          <K ipa="r">
            red; after a vowel in the 1580s always sounded, written rr
          </K>
          <K ipa="ts">cats: Crowley&apos;s X</K>
          <K ipa="tʃ">church; tch at the end of a word (tay-LOTCH)</K>
          <K ipa="θ">thin</K>
          <K ipa="ʃ">ship</K>
          <K ipa="j">yes</K>
        </tbody>
      </Table>
      <p>
        Before an R that closes a syllable, today&apos;s English colours the
        vowel: A is &quot;ar&quot;, O &quot;or&quot;, and E, I and U all
        &quot;ur&quot;, as in <Ex dee>BUSDIR bus-DUR</Ex>. The 1580s style keeps
        each vowel its own and sounds the R: <Ex early>BUSDIR buus-DIRR</Ex>.
      </p>

      <p>
        Beside it, between slashes, is the reading in the International Phonetic
        Alphabet, one symbol to a sound: ː makes a vowel long, a point parts
        syllables, and ˈ comes before the stressed one.
      </p>

      <H2 id="say-recordings">What the recordings show</H2>
      <p>
        <UiRichText
          message={
            /*i18n*/ "We compared Aleister Crowley’s readings of the First and Second Keys with Israel Regardie’s readings of the first eleven on <0>The World of Enochian Magic</0>."
          }
          components={{ 0: <i /> }}
        />{" "}
        A phonetic recogniser listened to each recording, the words were lined
        up with the Key&apos;s text, and for each word heard clearly the
        readings of both Golden Dawn styles were scored against the sounds. That
        is how the two styles were found:
      </p>
      <List>
        <li>
          Regardie gives a final consonant the vowel of its Hebrew letter (OD,
          &quot;oh-dah&quot;), except L, Q and F (M is split evenly; a few
          letters are too rare to tell); Crowley leaves it bare a little more
          often than not.
        </li>
        <li>
          The vowels the rules add are long in both readers&apos; speech, not
          slurred.
        </li>
        <li>
          Neither reader stresses a fixed syllable, so the Golden Dawn&apos;s
          styles mark no stress.
        </li>
      </List>
      <p>
        Each figure, with how and when it was measured, is in{" "}
        <Link href="/enochian/pronunciation/golden-dawn#gd-figures">
          the Golden Dawn&apos;s figures
        </Link>
        . Recognisers mishear, so only words heard clearly count, and a figure
        is a lean, not a law. The scripts that measured them, and how to repeat
        the measurements with your own copy of the recordings, are in the
        site&apos;s{" "}
        <a href="https://github.com/gadicc/magickly/tree/main/scripts/enochian-pronunciation">
          source code
        </a>
        . They read every reading from the same rules as the dictionary, so a
        change to a rule can be measured again.
      </p>

      <H2 id="say-evidence">Where the evidence comes from</H2>
      <List>
        <li>
          Dee&apos;s notes beside the Keys, in Casaubon&apos;s{" "}
          <i>A True &amp; Faithful Relation</i> (1659), each read for what it
          says of its word; the rules are measured against them all.
        </li>
        <li>
          <UiRichText
            message={
              /*i18n*/ "For Crowley’s spelling we used <0>The Equinox</0>, vol. I no. 8 (1912). For his voice we used tracks 1 and 3 of <1>The Master Therion Speaks! (Restored)</1>."
            }
            components={{
              0: <i />,
              1: (
                <a href="https://archive.org/details/aleister-crowley-the-master-therion-speaks-restored" />
              ),
            }}
          />{" "}
          <UiRichText
            message={
              /*i18n*/ "The restoration notes describe early wax cylinders. <0>The Aleister Crowley Timeline</0> dates these two Keys, in both Enochian and English, to 27 October 1942 at Levy’s Sound Studios in London. We favour that account because it identifies the four readings individually. We have yet to trace these copies back to that session."
            }
            components={{
              0: (
                <a href="https://aleistercrowleytimeline.com/Years/1942.html#:~:text=Tuesday%2C%2027%20October%201942" />
              ),
            }}
          />
        </li>
        <li>
          Regardie&apos;s recordings (<i>The World of Enochian Magic</i>), in
          copyright: only figures measured from them, never what he was heard to
          say word by word.
        </li>
        <li>
          For the 1580s, John Hart&apos;s <i>An Orthographie</i> (1569), read
          through Otto Jespersen&apos;s study (1907), and William
          Bullokar&apos;s <i>Booke at large</i> (1580), in Max Plessow&apos;s
          reprint (1906).
        </li>
        <li>
          A modern reference lexicon, checked privately: its readings are in
          copyright, so only the figures of agreement are published.
        </li>
      </List>
    </Layout>
  );
}
