import UiText from "@/i18n/UiText";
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
    </div>
  );
}
