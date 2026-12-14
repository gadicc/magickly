/** Order in the study. The stations describe the Neophyte preset.
 * The colour descriptions refer to our model. See plan 118 for variants. */
export const offices = [
  {
    role: "hegemon",
    seated: false,
    leaf: 88,
    name: /*i18n*/ "Hegemon",
    godform: /*i18n*/ "Ma’at",
    station: /*i18n*/ "Between the pillars, facing the altar",
    duties:
      /*i18n*/ "Guides the candidate through the ceremony and reconciles light and darkness.",
    robe: /*i18n*/ "White mantle with a red cross",
    nemyss: /*i18n*/ "Plain white",
    collar: /*i18n*/ "Black",
    lamen: /*i18n*/ "Black Calvary cross on white with a black rim",
    implements:
      /*i18n*/ "The mitre on the red sceptre represents spiritual guidance.",
  },
  {
    role: "keryx",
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
    role: "stolistes",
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
    role: "sentinel",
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
    implements: /*i18n*/ "The figure is shown empty-handed.",
  },
  {
    role: "hierophant",
    seated: true,
    leaf: 82,
    name: /*i18n*/ "Hierophant",
    godform: /*i18n*/ "Osiris on the throne, Aroueris away from it",
    station: /*i18n*/ "Centre of the eastern dais",
    duties:
      /*i18n*/ "Presides over the initiation and explains the symbols to the new member.",
    robe: /*i18n*/ "Red mantle with a white cross",
    nemyss: /*i18n*/ "Red and white stripes",
    collar: /*i18n*/ "White",
    lamen: /*i18n*/ "Red Calvary cross and circle on green with a red rim",
    implements:
      /*i18n*/ "The sceptre bears a crown. The eastern banner represents the morning light.",
  },
  {
    role: "hiereus",
    seated: true,
    leaf: 85,
    name: /*i18n*/ "Hiereus",
    godform: /*i18n*/ "Horus",
    station: /*i18n*/ "On the western platform",
    duties:
      /*i18n*/ "Oversees the lesser officers and the candidate’s reception. The west represents the fading of the light.",
    robe: /*i18n*/ "Black mantle with a white cross",
    nemyss: /*i18n*/ "Black and white stripes",
    collar: /*i18n*/ "Red",
    lamen: /*i18n*/ "White upright triangle on black with a white rim",
    implements:
      /*i18n*/ "The western banner represents twilight. It stands beside the platform in the hall.",
  },
  {
    role: "imperator",
    seated: true,
    leaf: 75,
    name: /*i18n*/ "Imperator",
    godform: /*i18n*/ "Nephthys",
    station: /*i18n*/ "North end of the eastern dais",
    duties: /*i18n*/ "Oversees the government of the Outer Order.",
    robe: /*i18n*/ "Scarlet mantle with a cross and triangle",
    nemyss: /*i18n*/ "Red and green stripes",
    collar: /*i18n*/ "Scarlet in this study. The modern list gives green.",
    lamen: /*i18n*/ "Red Calvary cross and circle on green with a red rim",
    implements: /*i18n*/ "The figure is shown empty-handed.",
  },
  {
    role: "cancellarius",
    seated: true,
    leaf: 76,
    name: /*i18n*/ "Cancellarius",
    godform: /*i18n*/ "Thoth",
    station: /*i18n*/ "On the dais, north of the Hierophant",
    duties: /*i18n*/ "Keeps the records of the Outer Order.",
    robe: /*i18n*/ "Yellow mantle with a cross and triangle",
    nemyss: /*i18n*/ "Yellow and violet stripes",
    collar: /*i18n*/ "Violet",
    lamen:
      /*i18n*/ "Yellow Calvary cross and circle on violet with a yellow rim",
    implements: /*i18n*/ "A six-pointed star crowns the sceptre in this study.",
  },
  {
    role: "pastHierophant",
    seated: true,
    leaf: 77,
    name: /*i18n*/ "Past Hierophant",
    godform: /*i18n*/ "Aroueris",
    station: /*i18n*/ "On the dais, south of the Hierophant",
    duties:
      /*i18n*/ "Represents the previous holder of the eastern throne and shares the form associated with the Hierophant away from it.",
    robe: /*i18n*/ "Red mantle with a white cross",
    nemyss: /*i18n*/ "Plain red",
    collar: /*i18n*/ "White",
    lamen:
      /*i18n*/ "A smaller jewel with the Hierophant’s red cross, circle and rim on green",
    implements:
      /*i18n*/ "Shown empty-handed. Z.1 allows the immediate Past Hierophant to carry a sceptre. The modern list includes one.",
  },
  {
    role: "praemonstrator",
    seated: true,
    leaf: 76,
    name: /*i18n*/ "Praemonstrator",
    godform: /*i18n*/ "Isis",
    station: /*i18n*/ "South end of the eastern dais",
    duties: /*i18n*/ "Directs the instruction of the Outer Order.",
    robe: /*i18n*/ "Blue mantle with a cross and triangle",
    nemyss: /*i18n*/ "Blue and orange stripes",
    collar: /*i18n*/ "Blue",
    lamen: /*i18n*/ "Blue Calvary cross and circle on orange with a blue rim",
    implements:
      /*i18n*/ "The head of the sceptre combines the emblems of the elements.",
  },
] as const;
export type Office = (typeof offices)[number];
// This list is also used without WebGL. The office test checks it against
// the hand poses in the lazy dress data without loading the models here.
export const carries = (role: Office["role"]) =>
  !["imperator", "sentinel", "hiereus", "pastHierophant"].includes(role);
export const lamen = (o: Office) => "/hall-art/" + o.role + ".svg";
