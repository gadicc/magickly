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
            /*i18n*/ "Try lowercase a in Earth of Earth (Earth tablet, row 13, column 1), C in Water of Air (Air tablet, row 4, column 12), A in Air of Water (Water tablet, row 5, column 4) or x in Water of Fire (Fire tablet, row 5, column 12)."
          }
        </UiText>
      </p>
      <p>
        <UiText>
          {
            /*i18n*/ "Aim at the light to teleport to a pyramid. Select the glowing letter up close to enter. Use the menu to go straight to a study, switch scripts, enable sound or return."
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
            /*i18n*/ "The sunlit storm clouds, rainbow spray and sea at sunrise are our interpretations of three personal accounts in Flying Roll XXXIII. The crystal cavern is our own interpretation of Earth of Earth. The four pyramid faces carry the Earth symbol, the geomantic figure Caput Draconis, the Hebrew letter Tav and the sign of Saturn."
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
        <Cite plain work="regardie1940" leaf={287} lang="en">
          Regardie, The Golden Dawn IV, p. 295
        </Cite>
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
            /*i18n*/ "Explore on screen or in a WebXR browser. Standalone headsets such as Quest 3 need no PC or console."
          }
        </UiText>
      </p>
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
                  /*i18n*/ "Walk among the pyramids of all five tablets. Enter a glowing letter on the Earth, Air, Water or Fire tablet to explore a scrying vision."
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
