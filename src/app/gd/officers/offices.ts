export const crossed =
  /*i18n*/ "Black from the left shoulder, white from the right. The two cross over the gown.";
const single =
  /*i18n*/ "Black from the left shoulder. Individual grade marks are omitted.";

/** Study order by seniority (plan 118). Stations refer to the Neophyte preset.
 * The colour descriptions refer to our model. See plan 118 for variants. */
export const offices = [
  {
    role: "imperator",
    sashes: crossed,
    seated: true,
    leaf: 75,
    name: /*i18n*/ "Imperator",
    godform: /*i18n*/ "Nephthys",
    station: /*i18n*/ "North end of the eastern dais",
    duties: /*i18n*/ "Oversees the government of the Outer Order.",
    robe: /*i18n*/ "Scarlet mantle with a white cross and triangle over a white gown",
    nemyss: /*i18n*/ "Red and green stripes",
    collar: /*i18n*/ "Scarlet in this study. The modern list gives green.",
    lamen: /*i18n*/ "Red Calvary cross and circle on green with a red rim",
    implements: /*i18n*/ "A large stage sword with a rounded tip.",
  },
  {
    role: "praemonstrator",
    sashes: crossed,
    seated: true,
    leaf: 76,
    name: /*i18n*/ "Praemonstrator",
    godform: /*i18n*/ "Isis",
    station: /*i18n*/ "South end of the eastern dais",
    duties: /*i18n*/ "Directs the instruction of the Outer Order.",
    robe: /*i18n*/ "Blue mantle with a white cross and triangle over a white gown",
    nemyss: /*i18n*/ "Blue and orange stripes",
    collar: /*i18n*/ "Blue",
    lamen: /*i18n*/ "Blue Calvary cross and circle on orange with a blue rim",
    implements:
      /*i18n*/ "The head of the sceptre combines the emblems of the elements.",
  },
  {
    role: "cancellarius",
    sashes: crossed,
    seated: true,
    leaf: 76,
    name: /*i18n*/ "Cancellarius",
    godform: /*i18n*/ "Thoth",
    station: /*i18n*/ "On the dais, north of the Hierophant",
    duties: /*i18n*/ "Keeps the records of the Outer Order.",
    robe: /*i18n*/ "Yellow mantle with a white cross and triangle over a white gown",
    nemyss: /*i18n*/ "Yellow and violet stripes",
    collar: /*i18n*/ "Violet",
    lamen:
      /*i18n*/ "Yellow Calvary cross and circle on violet with a yellow rim",
    implements: /*i18n*/ "A six-pointed star crowns the sceptre in this study.",
  },
  {
    role: "hierophant",
    sashes: crossed,
    seated: true,
    leaf: 82,
    name: /*i18n*/ "Hierophant",
    godform: /*i18n*/ "Osiris on the throne, Aroueris away from it",
    station: /*i18n*/ "Centre of the eastern dais",
    duties:
      /*i18n*/ "Presides over the initiation and explains the symbols to the new member.",
    robe: /*i18n*/ "Red mantle with a white cross over a white gown",
    nemyss: /*i18n*/ "Red and white stripes",
    collar: /*i18n*/ "White",
    lamen: /*i18n*/ "Red Calvary cross and circle on green with a red rim",
    implements:
      /*i18n*/ "The sceptre bears a crown. The eastern banner represents the morning light.",
  },
  {
    role: "pastHierophant",
    sashes: crossed,
    seated: true,
    leaf: 77,
    name: /*i18n*/ "Past Hierophant",
    godform: /*i18n*/ "Aroueris",
    station: /*i18n*/ "On the dais, south of the Hierophant",
    duties:
      /*i18n*/ "Represents the previous holder of the eastern throne and shares the form associated with the Hierophant away from it.",
    robe: /*i18n*/ "Red mantle with a white cross over a white gown",
    nemyss: /*i18n*/ "Plain red",
    collar: /*i18n*/ "White",
    lamen:
      /*i18n*/ "A smaller jewel with the Hierophant’s red cross, circle and rim on green",
    implements:
      /*i18n*/ "Shown empty-handed. Z.1 allows the immediate Past Hierophant to carry a sceptre. The modern list includes one.",
  },
  {
    role: "hiereus",
    sashes: single,
    seated: true,
    leaf: 85,
    name: /*i18n*/ "Hiereus",
    godform: /*i18n*/ "Horus",
    station: /*i18n*/ "On the western platform",
    duties:
      /*i18n*/ "Oversees the lesser officers and the candidate’s reception. The west represents the fading of the light.",
    robe: /*i18n*/ "Black mantle with a white cross over a black gown",
    nemyss: /*i18n*/ "Black and white stripes",
    collar: /*i18n*/ "Red",
    lamen: /*i18n*/ "White upright triangle on black with a white rim",
    implements:
      /*i18n*/ "A stage sword with a rounded tip. The western banner beside the platform represents twilight.",
  },
  {
    role: "hegemon",
    sashes: single,
    seated: false,
    leaf: 88,
    name: /*i18n*/ "Hegemon",
    godform: /*i18n*/ "Ma’at",
    station: /*i18n*/ "Between the pillars, facing the altar",
    duties:
      /*i18n*/ "Guides the candidate through the ceremony and reconciles light and darkness.",
    robe: /*i18n*/ "White mantle with a red cross over a black gown",
    nemyss: /*i18n*/ "Plain white",
    collar: /*i18n*/ "Black",
    lamen: /*i18n*/ "Black Calvary cross on white with a black rim",
    implements:
      /*i18n*/ "The mitre on the red sceptre represents spiritual guidance.",
  },
  {
    role: "stolistes",
    sashes: single,
    seated: false,
    leaf: 89,
    name: /*i18n*/ "Stolistes",
    godform: /*i18n*/ "Mut",
    station: /*i18n*/ "North, beside the altar",
    duties:
      /*i18n*/ "Prepares the regalia and purifies the hall, the members and the candidate with water.",
    robe: /*i18n*/ "Black robe",
    nemyss: /*i18n*/ "Black and white stripes",
    collar: /*i18n*/ "Black",
    lamen: /*i18n*/ "White cup on black with a white rim",
    implements:
      /*i18n*/ "The cup holds water for purification. The north is associated with cold and moisture.",
  },
  {
    role: "dadouchos",
    sashes: single,
    seated: false,
    leaf: 90,
    name: /*i18n*/ "Dadouchos",
    godform: /*i18n*/ "Neith",
    station: /*i18n*/ "South, opposite the Stolistes",
    duties:
      /*i18n*/ "Tends the lamps and incense and consecrates the hall, the members and the candidate with fire.",
    robe: /*i18n*/ "Black robe",
    nemyss: /*i18n*/ "Black and white stripes",
    collar: /*i18n*/ "Black",
    lamen: /*i18n*/ "White Hermetic cross (fylfot) on black with a white rim",
    implements:
      /*i18n*/ "The censer carries the incense. The south is associated with heat and dryness.",
  },
  {
    role: "keryx",
    sashes: single,
    seated: false,
    leaf: 89,
    name: /*i18n*/ "Keryx",
    godform: /*i18n*/ "Anubis of the East",
    station: /*i18n*/ "Inside the west door",
    duties:
      /*i18n*/ "Checks the hall, receives entrants, makes announcements and leads the processions. The ritual also spells the name Kerux.",
    robe: /*i18n*/ "Black robe",
    nemyss: /*i18n*/ "Black and white stripes",
    collar: /*i18n*/ "Black",
    lamen: /*i18n*/ "White winged caduceus on black with a white rim",
    implements:
      /*i18n*/ "The lamp represents hidden knowledge. The wand represents the power that directs it.",
  },
  {
    role: "sentinel",
    sashes: single,
    seated: false,
    leaf: 105,
    name: /*i18n*/ "Sentinel",
    godform: /*i18n*/ "Anubis of the West",
    station: /*i18n*/ "Outside the west door",
    duties:
      /*i18n*/ "Prepares the candidate and watches the outer threshold. The Keryx stands on the other side.",
    robe: /*i18n*/ "Black robe",
    nemyss: /*i18n*/ "Black and white stripes",
    collar: /*i18n*/ "Black",
    lamen: /*i18n*/ "White Eye of Horus on black with a white rim",
    implements: /*i18n*/ "A short, rounded stage dagger in this model.",
  },
] as const;
export type Office = (typeof offices)[number];
// This list is also used without WebGL. The office test checks it against
// the hand poses in the lazy dress data without loading the models here.
export const carries = (role: Office["role"]) => role !== "pastHierophant";
export const lamen = (o: Office) => "/hall-art/" + o.role + ".svg";
