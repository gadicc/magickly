import UiRichText from "@/i18n/UiRichText";
import Cite from "@/sources/Cite";
import styles from "./tree.module.css";

/** The path numbers and directions refer to the front of the Hermetic Tree. */
export default function SerpentNotes() {
  return (
    <details className={styles.notes}>
      <summary>
        <UiRichText message={/*i18n*/ "Read the turns from tail to head"} />
      </summary>
      <p>
        <UiRichText
          message={
            /*i18n*/ "Use the Western Hermetic Tree with Da’at hidden and Flip tree off. The numbers below identify paths. Follow the serpent up from Malkuth. The Flaming Sword descends through the Sephiroth in the opposite direction."
          }
        />
      </p>
      <p>
        <UiRichText
          message={
            /*i18n*/ "Compare <0>Regardie’s explanation on page 122</0> and <1>the 1937 plate on page 123</1> with <2>Frater Zigmund’s 2024 drawing</2>. Change the serpent source to see which strand passes in front."
          }
          components={{
            0: <Cite work="regardie1937" leaf={113} />,
            1: <Cite work="regardie1937" leaf={114} />,
            2: (
              <a
                href="https://fraterzigmund.com/2024/01/17/the-serpent-on-the-tree-of-life/"
                rel="noreferrer"
              />
            ),
          }}
        />
      </p>
      <ol>
        <li>
          <UiRichText
            message={
              /*i18n*/ "From Malkuth, cross Tav (32), climb inside Shin (31) and cross Resh (30) beside Yesod. The tail passes in front of Tav and Resh in 1937 and behind both in Zigmund."
            }
          />
        </li>
        <li>
          <UiRichText
            message={
              /*i18n*/ "On the right, pass behind Samekh (25) and Tsadi (28). Turn inside Qof (29) and return over Tsadi. Cross Peh (27) in front in 1937 and behind in Zigmund."
            }
          />
        </li>
        <li>
          <UiRichText
            message={
              /*i18n*/ "On the left, pass behind Samekh again. Loop under and over Ayin (26), then pass in front of Samekh and Nun (24) below Tiferet."
            }
          />
        </li>
        <li>
          <UiRichText
            message={
              /*i18n*/ "Above Tiferet, we read the hidden stretch as passing under Yod (20), Heh (15), Gimel (13), Zayin (17) and Lamed (22). Turn inside Mem (23) and return over Lamed. Pass behind Zayin, Gimel, Heh and Yod. Turn inside Kaf (21) and cross in front of Yod and Tet (19)."
            }
          />
        </li>
        <li>
          <UiRichText
            message={
              /*i18n*/ "Pass under Heh, Gimel and Zayin. Turn inside Het (18), return over Zayin and go behind Gimel. Coil around Heh, inside Vav (16). At Heh the lower strand passes behind and the upper in front in 1937. Zigmund reverses them."
            }
          />
        </li>
        <li>
          <UiRichText
            message={
              /*i18n*/ "At the junction of Dalet (14) and Gimel the serpent passes in front in 1937. Zigmund puts Dalet in front. Cross over Bet (12), behind Keter and out to the right. The 1937 tongue points to Aleph (11). Zigmund takes the head across it."
            }
          />
        </li>
      </ol>
      <p>
        <UiRichText
          message={
            /*i18n*/ "These curves are our reading of the drawings. The paths hide part of the route just above Tiferet, so we inferred the connection there. We used the outer paths as limits to the turns where the drawings leave contact unclear."
          }
        />
      </p>
    </details>
  );
}
