import UiText from "@/i18n/UiText";
import Cite from "@/sources/Cite";
import { stillOf } from "../enochian/tablets/stills/stills";
import EarlierTemples from "../gd/halls/[slug]/EarlierTemples";
import GradeNote from "../gd/halls/GradeNote";
import { Destinations } from "./Destinations";
import styles from "./gateway.module.css";
import Launcher from "./Launcher";
import { gatewayPlans } from "./plans";
import { gatewayPoster } from "./poster";

function Scrying() {
  return (
    <section className={styles.directory} id="scrying">
      <h2>
        <UiText>{/*i18n*/ "Scrying in the pyramids"}</UiText>
      </h2>
      <p>
        <UiText>
          {
            /*i18n*/ "Try A in Air of Water (Water tablet, row 5, column 4) or x in Water of Fire (Fire tablet, row 5, column 12)."
          }
        </UiText>
      </p>
      <p>
        <UiText>
          {
            /*i18n*/ "From a distance, select a glowing letter to teleport. Up close, select it again to enter. Use the menu for a shortcut, to change scripts or to return."
          }
        </UiText>
      </p>
      <p>
        <UiText>
          {
            /*i18n*/ "Select the gold chevrons beside the central letter to pass through the apex. You can stand in the light without leaving the chamber."
          }
        </UiText>
      </p>
      <p>
        <UiText>
          {
            /*i18n*/ "The rainbow spray and the sea at sunrise are our interpretations of two personal accounts in Flying Roll XXXIII. The chamber walls follow each square’s attributions. The landscapes and platforms are our own designs."
          }
        </UiText>
      </p>
      <div>
        <a
          href="https://goldendawnancientmysteryschool.com/flying-roll-xxxiii-visions-squares-upon-enochian-tablets/"
          lang="en"
        >
          Flying Roll XXXIII
        </a>
      </div>
      <div>
        <Cite plain work="regardie1940" leaf={304} lang="en">
          Regardie, The Golden Dawn IV, p. 312
        </Cite>
      </div>
    </section>
  );
}

export function PortalPage() {
  return (
    <div className={styles.page}>
      <Destinations
        temple={gatewayPoster}
        field={stillOf("fire", "dark")!.path}
      />
      <p className={styles.requirements}>
        <UiText>
          {
            /*i18n*/ "Explore on screen or open either experience in a WebXR headset browser such as Meta Quest Browser."
          }
        </UiText>
      </p>
      <div className={styles.columns}>
        <EarlierTemples />
        <Scrying />
      </div>
    </div>
  );
}

export default function GatewayPage({
  tablets = false,
}: {
  tablets?: boolean;
}) {
  return (
    <div className={styles.page}>
      <Launcher
        plans={gatewayPlans()}
        tabletPoster={tablets ? stillOf("fire", "dark")!.path : undefined}
      >
        {tablets ? (
          <>
            <h2>
              <UiText>{/*i18n*/ "Enochian tablets"}</UiText>
            </h2>
            <p>
              <UiText>
                {
                  /*i18n*/ "Walk among the pyramids of all five tablets. Enter a glowing letter in Water or Fire to explore a scrying vision."
                }
              </UiText>
            </p>
          </>
        ) : (
          <>
            <h2>
              <UiText>{/*i18n*/ "Golden Dawn temple halls"}</UiText>
            </h2>
            <p>
              <UiText>
                {
                  /*i18n*/ "Begin in the Neophyte Hall or browse all fourteen temple layouts."
                }
              </UiText>
            </p>
            <p>
              <GradeNote />
            </p>
          </>
        )}
      </Launcher>
      {tablets ? <Scrying /> : <EarlierTemples />}
    </div>
  );
}
