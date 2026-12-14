export const stillRoot = "/pics/neophyte";
export const slugOf = (role: string) =>
  role === "pastHierophant" ? "past-hierophant" : role;
export const officerPath = (role: string) => "/gd/officers/" + slugOf(role);
export const portrait = (role: string) =>
  stillRoot + "/golden-dawn-" + slugOf(role) + ".webp";
export const groupPortrait = portrait("chief-officers");
export const hallViews = [
  {
    path: stillRoot + "/golden-dawn-neophyte-temple-east.webp",
    alt: "The central altar, twin pillars and eastern dais of the Golden Dawn Neophyte Hall in study light",
  },
  {
    path: stillRoot + "/golden-dawn-neophyte-temple-west.webp",
    alt: "Looking west towards the Hiereus in the Neophyte Hall under ceremonial lighting",
  },
  {
    path: stillRoot + "/golden-dawn-neophyte-altar.webp",
    alt: "The Neophyte altar with a rose, red lamp, cup, bread and salt around the cross and triangle",
  },
] as const;

export const officeTitle = /*i18n*/ "{name} – Golden Dawn Officer in 3D";
export const officeDescription =
  /*i18n*/ "Explore the {name} in the Golden Dawn Neophyte Hall in 3D. Study the station, duties, regalia and godform ({godform}).";
export const officeAlt =
  /*i18n*/ "{name} in the regalia of the Neophyte Hall. {robe}.";
export const groupAlt =
  /*i18n*/ "Hiereus, Hierophant and Hegemon in the regalia of the Golden Dawn";
