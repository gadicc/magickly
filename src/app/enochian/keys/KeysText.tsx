import { H2, List, PageText } from "@/app/PageText";
import Link from "@/ui/Link";

/**
 * What the Keys are and where their words come from, below the list of
 * Keys (plan 071, decision 4; plan 073; plan 115). What each Key was
 * checked against is said on its own page, from its own record, not here.
 */
export default function KeysText() {
  return (
    <PageText labelledBy="keys-text">
      <H2 id="keys-text">The Enochian Keys</H2>
      <p>
        The Keys, or Calls, are invocations in the Enochian language, given to
        John Dee through the scryer Edward Kelley in Cracow between April and
        July 1584, with an English rendering Dee wrote down word by word for the
        first four Keys, and as running text for the rest, which the pages
        divide among the words. Each Key has a page of its own. The nineteenth
        is the Call of the Thirty Aethyrs: one Call, said thirty times with the
        name of each Aethyr in its place, so Dee counted forty-eight Calls in
        all. Its page lets you choose the Aethyr to read the Call for it.
      </p>
      <p>
        Every word is read from public-domain prints: Dee&apos;s journal as
        Meric Casaubon printed it in 1659, for Dee&apos;s spelling and his
        English, and Aleister Crowley&apos;s <i>The Equinox</i> of 1912, for the
        Golden Dawn&apos;s. Where the 1659 print is damaged, the Key&apos;s page
        says so. It has lost parts of Keys 13 to 16, most of Keys 14 and 15,
        where the page gives Crowley&apos;s form instead, marked as his. Each
        Key&apos;s page says what it was checked against, and what not, and
        links the pages of the prints it is read from.
      </p>

      <H2>Reading the Keys</H2>
      <p>Open any Key to read it, and choose how:</p>
      <List>
        <li>
          <b>English</b>: Dee&apos;s English, as continuous text.
        </li>
        <li>
          <b>Enochian</b>: the Enochian words, in Latin letters or, with the
          font switch, in the Enochian script.
        </li>
        <li>
          <b>Both</b>: every word in order, numbered (1.1, 1.2…), beside its
          English, for study or for learning a Key by heart.
        </li>
      </List>
      <p>
        The version pills give Dee&apos;s spelling, the default, or the Golden
        Dawn&apos;s, which joins or splits some of Dee&apos;s words as it was
        spoken in the Order. Tap any word to open its entry from the{" "}
        <Link href="/enochian/dictionary">Enochian dictionary</Link>: the
        pronunciation, the meanings from each source and, where it has one,
        Gerald Schueler&apos;s modern gematria. EMPM is Schueler&apos;s{" "}
        <i>Enochian Magic: A Practical Manual</i> (1985); the dictionary&apos;s
        Sources say how his gematria is made, and that it is neither Dee&apos;s
        nor the Golden Dawn&apos;s. The dictionary comes from other
        transcriptions, so some words are filed under another spelling or as two
        words; the page finds those, and says when a word is not in it.
      </p>
      <p>
        With the Enochian shown, choose a pronunciation to set each word&apos;s
        respelling under it, or in Both in a column of its own, in any of the
        four styles the{" "}
        <Link href="/enochian/pronunciation">pronunciation guide</Link>{" "}
        explains. Show differences marks the words the witnesses disagree about:
        where Casaubon&apos;s print lost the word and Crowley&apos;s form stands
        in, where the print is damaged or misprinted, where the reading is
        uncertain, and where the Golden Dawn leaves the word out. Each has its
        own line under the word, and the legend beside the Key counts them. How
        Dee or the Golden Dawn divided the words is not marked.
      </p>

      <H2>Related</H2>
      <List>
        <li>
          <Link href="/enochian/dictionary">The Enochian dictionary</Link>:
          every word, searchable
        </li>
        <li>
          <Link href="/enochian/tablets">The Enochian tablets</Link>: the four
          Watchtowers and the Tablet of Union
        </li>
        <li>
          <Link href="/enochian/oration">Dee&apos;s Oration to God</Link>
        </li>
        <li>
          <Link href="/enochian">Enochian</Link>
        </li>
      </List>
    </PageText>
  );
}
