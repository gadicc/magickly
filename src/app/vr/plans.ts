import { hallPreset } from "magick-components/gd/hall/presets";
import { scenePlan } from "@/app/gd/halls/scenePlan";
import { GD_HALLS } from "@/render/contracts/gdHall";

/** Resolve the same public layouts as HallPage on the server, in publication order. */
export function gatewayPlans() {
  return GD_HALLS.map(({ preset }) => {
    const hall = hallPreset(preset);
    const plan = hall && scenePlan(hall.hall);
    if (!plan) throw new Error(`Missing VR layout for ${preset}`);
    return plan;
  });
}
