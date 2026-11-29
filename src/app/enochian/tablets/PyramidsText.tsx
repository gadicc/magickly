import { H2, List } from "@/app/PageText";
import Cite from "@/sources/Cite";
import Link from "@/ui/Link";
import styles from "./pyramidsPage.module.css";

/**
 * The pyramids page's text (plan 104, design 10): our own words from the
 * sources' facts, as magick-data's pyramid rules give them with their
 * pages (`tabletNotes`' `pyramids.rules`), every page a link to its scan.
 * Literal children of server components, so that site search reads them.
 * The page is an English edition, as the tablets' hub and pages are.
 */

/** Regardie's vol. 4, a page by its leaf in the archive.org scan. */
const P = ({ leaf, children }: { leaf: number; children: string }) => (
  <Cite work="regardie1940" leaf={leaf} plain rel="noreferrer">
    {children}
  </Cite>
);

/** The page's opening, above the view on a phone and beside it on a wide screen. */
export function PyramidsLede() {
  return (
    <p className={styles.lede}>
      The Golden Dawn treated every square of the four Enochian Watchtowers and
      of the Tablet of Union as a truncated pyramid: four sloping sides round a
      flat top that carries the square&apos;s letter (Regardie,{" "}
      <i>The Golden Dawn</i>, vol. 4, p.<P leaf={283}>291</P>). Here a whole
      tablet is raised in 3D, each side in its element&apos;s colour with its
      symbol, so that it can be turned and read from every side.
    </p>
  );
}

/**
 * What the pyramids carry and where it comes from, under the controls:
 * a section for each heading; the page sets them in its column.
 */
export default function PyramidsText() {
  return (
    <>
      <section aria-labelledby="pyramids-square">
        <H2 id="pyramids-square">A square as a pyramid</H2>
        <p>
          Each square has four sides, numbered 1 on the left, 2 at the top, 3 on
          the right and 4 at the bottom (p.<P leaf={285}>293</P>). Each is
          painted in its element&apos;s colour, Fire red, Water blue, Air
          yellow, Earth black and Spirit white, with its symbol in the
          complementary colour (p.
          <P leaf={287}>295</P>). A side that carries a planet takes the colour
          of the element the planet rules: the Sun and Jupiter Fire, Saturn and
          Mercury Air, Venus and the Moon Earth, and Mars Water (p.
          <P leaf={286}>294</P>).
        </p>
      </section>
      <section aria-labelledby="pyramids-sides">
        <H2 id="pyramids-sides">What the sides carry</H2>
        <p>
          None of it depends on the letters. It is a rule over the squares&apos;
          places, given region by region (pp.<P leaf={274}>282</P>–
          <P leaf={294}>302</P>), so a version&apos;s letters never change it;
          only the Calvary crosses&apos; bars differ, as below:
        </p>
        <List>
          <li>
            The Great Cross is read in blocks of three squares, each under a
            letter of the Name. Its left column takes a cardinal sign, its right
            column a mutable sign and the line across the middle, the Linea
            Spiritus Sancti, a kerubic sign, and a block&apos;s three squares
            are that sign&apos;s three decans. Side 1 carries the sign, side 2
            Spirit, side 3 the decan&apos;s planet and side 4 the tablet&apos;s
            element (pp.<P leaf={274}>282</P>, <P leaf={275}>283</P>,{" "}
            <P leaf={277}>285</P>–<P leaf={279}>287</P> and{" "}
            <P leaf={285}>293</P>
            ).
          </li>
          <li>
            The Calvary crosses, one in each lesser angle, hold the ten
            Sephiroth, Keter at the top and Malchut at the foot. Side 4 carries
            the Sephirah, with the card of its number in the lesser angle&apos;s
            suit (pp.
            <P leaf={279}>287</P>, <P leaf={280}>288</P>, <P leaf={282}>290</P>,{" "}
            <P leaf={286}>294</P> and <P leaf={287}>295</P>).
          </li>
          <li>
            The Kerubic squares, along each lesser angle&apos;s top row, take
            the letters of the Name, which give each its Kerub (the Lion, the
            Eagle, the Man or the Bull) and a court card of the lesser
            angle&apos;s suit (pp.<P leaf={276}>284</P>, <P leaf={280}>288</P>,{" "}
            <P leaf={281}>289</P> and <P leaf={287}>295</P>).
          </li>
          <li>
            The servient squares, below the cross bars, take a letter of the
            Name by their column and another by their rank, so that their sides
            carry a sign or an element, a Tarot trump, a geomantic figure and a
            Hebrew letter (pp.<P leaf={276}>284</P>, <P leaf={281}>289</P>,{" "}
            <P leaf={287}>295</P> and <P leaf={290}>298</P>).
          </li>
          <li>
            The Tablet of Union carries Spirit above and below, the
            column&apos;s element and card on the left and the line&apos;s
            element on the right (pp.<P leaf={282}>290</P>,{" "}
            <P leaf={288}>296</P>, <P leaf={293}>301</P> and{" "}
            <P leaf={294}>302</P>).
          </li>
        </List>
        <p>
          One thing is disputed: the order of the four Sephiroth on a Calvary
          cross&apos;s bar. Vol. 4&apos;s diagram of a lesser angle (p.
          <P leaf={282}>290</P>) and the Ten Squares badge in vol. 1 (p.
          <Cite work="regardie1937" leaf={148} plain rel="noreferrer">
            157
          </Cite>
          ) put Binah, Gevurah, Tiferet, Chesed and Chochmah from the left; the
          plates of <i>The Equinox</i> put Gevurah, Binah, Tiferet, Chochmah and
          Chesed in every lesser angle, and the one square vol. 4 works out on a
          bar agrees with them (p.<P leaf={294}>302</P>). The Golden Dawn&apos;s
          version here follows the diagram and the badge.
        </p>
      </section>
      <section aria-labelledby="pyramids-gods">
        <H2 id="pyramids-gods">Gods and sphinxes</H2>
        <p>
          On a servient square, the mix of its four sides&apos; elements gives
          the Egyptian god who rules above the pyramid, one of fifteen in a
          table (p.
          <P leaf={307}>315</P>): one side of each element gives Osiris; three
          or four sides of one element, that element&apos;s god; two sides each
          of two elements, the pair&apos;s god; and three elements, one of them
          twice, one of the Children of Horus. Vol. 4 works one such square, the
          N of nhdD (Water, Air, Air and Fire), and gives it Ahephi (p.
          <P leaf={310}>318</P>), the Child whose three elements its list of the
          Children gives as those (p.<P leaf={353}>361</P>); that every other
          square with one element doubled takes the Child of its three elements
          likewise is our reading. The Kerubs of the four sides give the sphinx
          within the pyramid: the top side its head and neck, the left and right
          its body and forelimbs, the bottom its hind limbs and tail, and the
          Eagle and the Man give it wings (p.
          <P leaf={303}>311</P>). Vol. 4 does not say which of the left and
          right gives which, so the tablets tool lists the four Kerubs side by
          side rather than drawing one figure; that reading is ours too.
        </p>
      </section>
      <section aria-labelledby="pyramids-ours">
        <H2 id="pyramids-ours">What is ours</H2>
        <p>
          The Order painted the tablets flat and made a pyramid of card for one
          square at a time; raising a whole tablet so is ours. Regardie&apos;s
          drawings in vol. 4 stand each symbol on its side&apos;s outer edge, so
          that the top side&apos;s is upside down on the page (pp.
          <P leaf={286}>294</P> and <P leaf={288}>296</P>); we take them to be
          read from outside the pyramid, and the symbols here stand so. The
          plates of <i>The Equinox</i> stand them all upright on the page (
          <Cite work="equinoxI7" leaf={242} plain rel="noreferrer">
            Plate IV
          </Cite>
          ); which way the Order itself painted them, these two witnesses do not
          settle. The same plates draw the flat top about a quarter of the
          square, to leave the sides room for their symbols; ours is a third, as
          on the site&apos;s flat drawing with the symbols, so that the letter
          stays readable, and each side here shows one symbol where the sources
          list several. The pyramids&apos; height, a quarter of a square, is
          chosen for the view, since no source gives one. Everything else comes
          from the rules above, which the tablets tool computes and tests
          against the squares, tables and plates the sources print. Dee&apos;s
          and Raphael&apos;s tables carry no elements, so their versions have no
          pyramids.
        </p>
      </section>
      <section aria-labelledby="pyramids-closer">
        <H2 id="pyramids-closer">Look closer</H2>
        <p>
          Turn the tablet with a drag, or with two fingers, and click or tap a
          square to name it. Its link opens the square in the tablets
          tool&apos;s Squares tab, with its four sides in words, the rule each
          follows with its witnesses, and on a servient square its angels, god
          and sphinx. The <Link href="/enochian/tablets">tablets tool</Link>{" "}
          also draws every version flat, with the names read off each tablet,
          and each tablet has a page of its own with its names and its images:
          the <Link href="/enochian/tablets/earth">Earth</Link>,{" "}
          <Link href="/enochian/tablets/air">Air</Link>,{" "}
          <Link href="/enochian/tablets/water">Water</Link> and{" "}
          <Link href="/enochian/tablets/fire">Fire</Link> tablets and the{" "}
          <Link href="/enochian/tablets/union">Tablet of Union</Link>.
        </p>
      </section>
      <section aria-labelledby="pyramids-sources">
        <H2 id="pyramids-sources">Sources</H2>
        <List>
          <li>
            Israel Regardie, <i>The Golden Dawn</i>, vol. 4 (Aries Press,
            Chicago, 1940): the pyramids, pp.<P leaf={274}>282</P>–
            <P leaf={294}>302</P>; the gods and sphinxes, pp.
            <P leaf={302}>310</P>–<P leaf={313}>321</P>. Each page above opens
            its scan on archive.org.
          </li>
          <li>
            Israel Regardie, <i>The Golden Dawn</i>, vol. 1 (Aries Press,
            Chicago, 1937): the Ten Squares badge, p.
            <Cite work="regardie1937" leaf={148} plain rel="noreferrer">
              157
            </Cite>
            .
          </li>
          <li>
            &ldquo;Liber Chanokh&rdquo;, <i>The Equinox</i>, vol. I no. 7
            (London, 1912), Plates{" "}
            <Cite work="equinoxI7" leaf={242} plain rel="noreferrer">
              IV
            </Cite>{" "}
            to{" "}
            <Cite work="equinoxI7" leaf={246} plain rel="noreferrer">
              VIII
            </Cite>
            , which draw every square of the tablets as a pyramid.
          </li>
        </List>
      </section>
    </>
  );
}
