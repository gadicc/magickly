import UiText from "@/i18n/UiText";
import Cite from "@/sources/Cite";
import GradeNote from "../gd/halls/GradeNote";
import styles from "./gateway.module.css";
import Launcher from "./Launcher";
import { gatewayPlans } from "./plans";

/** Public presets only. The same static presentation serves both editions. */
export default function GatewayPage() {
  return (
    <div className={styles.page}>
      <Launcher plans={gatewayPlans()}>
        <h2>
          <UiText>{/*i18n*/ "Golden Dawn temple halls"}</UiText>
        </h2>
        <p>
          <UiText>
            {
              /*i18n*/ "Begin in the Neophyte Hall or choose an Enochian tablet to study its squares and walk among the pyramids."
            }
          </UiText>
        </p>
        <p>
          <GradeNote />
        </p>
      </Launcher>
      <details className={styles.directory} id="scrying">
        <summary>
          <UiText>{/*i18n*/ "Scrying in the Fire tablet"}</UiText>
        </summary>
        <p>
          <UiText>
            {
              /*i18n*/ "Choose the Fire tablet, then Scry x to enter the pyramid at row 5, column 12. Stay inside or follow the white ray through the apex. In VR, use the menu to enter and return."
            }
          </UiText>
        </p>
        <p>
          <UiText>
            {
              /*i18n*/ "The chamber and the sea at sunrise are an artist’s interpretation of one account of Water of Fire. Other accounts describe different visions."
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
      </details>
    </div>
  );
}
