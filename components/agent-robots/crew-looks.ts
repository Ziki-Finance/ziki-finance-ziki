/**
 * The characters an agent can be drawn as (#avatar-library): people of many ages and backgrounds, animals, and a few
 * odd ones. Each is a short description (skin or fur, hair, hat, beard, glasses, outfit) turned into colours for the
 * body and a list of shapes for the head (crew-shapes.ts), so the avatar, the full figure and the agents bar all
 * draw it the same way. Keys are stored (`Avatar.id`, `Agent.avatar`): never rename one.
 */

import type { CrewColours, CrewLook } from "@/components/agent-robots/crew-rig";
import { darken, lighten, type Shape } from "@/components/agent-robots/crew-shapes";

type Species =
  | "human"
  | "cat"
  | "dog"
  | "fox"
  | "bear"
  | "panda"
  | "rabbit"
  | "mouse"
  | "koala"
  | "monkey"
  | "lion"
  | "tiger"
  | "raccoon"
  | "owl"
  | "penguin"
  | "frog"
  | "pig"
  | "robot"
  | "alien"
  | "dino";

type HairStyle =
  | "short"
  | "bob"
  | "bun"
  | "long"
  | "afro"
  | "curly"
  | "buzz"
  | "bald"
  | "ponytail"
  | "spacebuns"
  | "pigtails"
  | "mohawk"
  | "spiky"
  | "sidepart"
  | "locs"
  | "braids"
  | "wavy"
  | "longcurly"
  | "hijab"
  | "turban";

type Hat =
  | "cap"
  | "beanie"
  | "sunhat"
  | "chef"
  | "hardhat"
  | "headband"
  | "bandana"
  | "beret"
  | "headphones"
  | "cowboy"
  | "crown"
  | "wizard"
  | "goggles"
  | "pirate"
  | "flower";

type Facial = "moustache" | "handlebar" | "beard" | "fullBeard" | "goatee" | "stubble";
type Glasses = "round" | "square" | "sun" | "eyepatch";

export type LookGroup = "people" | "animals" | "others";

type Spec = {
  key: string;
  label: string;
  group: LookGroup;
  species?: Species;
  /** Skin, or fur for an animal. */
  skin: number;
  hair?: HairStyle;
  /** Hair, or the cloth of a hijab or turban. Also the brows. */
  hairColour?: number;
  hat?: Hat;
  hatColour?: number;
  hatColour2?: number;
  facial?: Facial;
  facialColour?: number;
  glasses?: Glasses;
  old?: boolean;
  freckles?: boolean;
  earrings?: number;
  /** An animal's second colour: its muzzle, ears' insides, mask or mane. */
  accent?: number;
  /** Top, trousers, shoes. */
  outfit: [number, number, number];
};

// Skin tones, lightest to deepest.
const SKIN = {
  porcelain: 0xf6d5bd,
  fair: 0xf0c3a0,
  peach: 0xe8a97f,
  olive: 0xd6a074,
  tan: 0xc68a5a,
  brown: 0xb9784f,
  deep: 0x8d5a3a,
  ebony: 0x6b4029,
} as const;

const HAIR = {
  black: 0x2a211f,
  dark: 0x3a2a26,
  brown: 0x6b4226,
  auburn: 0x9a3f22,
  ginger: 0xd2692a,
  blonde: 0xe7b85a,
  platinum: 0xf0e2b6,
  grey: 0xb5b5b8,
  white: 0xf1f1f1,
  pink: 0xf06aa8,
  blue: 0x3f7fd9,
  purple: 0x8a5ad6,
} as const;

const TOP = {
  teal: 0x2bb5c8,
  mustard: 0xf2b134,
  green: 0x6cc28a,
  coral: 0xf0745c,
  purple: 0x8a6ad8,
  navy: 0x3e4b7d,
  red: 0xe5534b,
  pink: 0xf28cb8,
  sky: 0x69b4f0,
  olive: 0x8a9a4a,
  orange: 0xf5913a,
  white: 0xf2f2f2,
  black: 0x3a3a44,
  lilac: 0xc4a7ec,
  mint: 0x8fdcc2,
  brick: 0xb8553a,
  denim: 0x4f74b3,
  grey: 0x9aa0ab,
  lime: 0xb5d64c,
  plum: 0x7a3b6b,
  yellow: 0xf7d04a,
  rose: 0xe9879a,
  brown: 0x8a5a3a,
} as const;

const PANTS = {
  navy: 0x3e4b7d,
  denim: 0x4f74b3,
  black: 0x2f2f38,
  khaki: 0xc2a878,
  grey: 0x6f7787,
  brown: 0x7a5535,
  green: 0x3f8a68,
  maroon: 0x7a2f3a,
  olive: 0x6b7a3a,
  cream: 0xe8dcc0,
} as const;

const SHOE = {
  orange: 0xf5a83a,
  red: 0xe5534b,
  white: 0xf4f4f4,
  black: 0x2b2b33,
  brown: 0x6b4226,
  blue: 0x3f7fd9,
  yellow: 0xf2c230,
  pink: 0xf28cb8,
  green: 0x52a571,
} as const;

const DARK = 0x2b2b33;
const PINK = 0xf2a0b0;

/** The library, first to last. */
const SPECS: Spec[] = [
  // People. The first three are the agents bar's original crew.
  { key: "woman", label: "Auburn bob", group: "people", skin: SKIN.peach, hair: "bob", hairColour: HAIR.auburn, outfit: [TOP.teal, PANTS.navy, SHOE.orange] },
  { key: "man", label: "Short hair", group: "people", skin: SKIN.brown, hair: "short", hairColour: HAIR.black, outfit: [TOP.mustard, PANTS.green, SHOE.red] },
  { key: "coder", label: "Hair bun", group: "people", skin: SKIN.fair, hair: "bun", hairColour: HAIR.dark, outfit: [TOP.green, PANTS.grey, SHOE.white] },
  { key: "afro", label: "Big afro", group: "people", skin: SKIN.ebony, hair: "afro", hairColour: HAIR.black, earrings: 0xf2c230, outfit: [TOP.coral, PANTS.denim, SHOE.white] },
  { key: "silver-bob", label: "Silver bob", group: "people", skin: SKIN.porcelain, hair: "bob", hairColour: HAIR.white, glasses: "round", old: true, earrings: 0xe9879a, outfit: [TOP.lilac, PANTS.grey, SHOE.pink] },
  { key: "grandpa", label: "Grandpa", group: "people", skin: SKIN.fair, hair: "bald", hairColour: HAIR.white, facial: "handlebar", old: true, outfit: [TOP.brown, PANTS.khaki, SHOE.brown] },
  { key: "bearded", label: "Full beard", group: "people", skin: SKIN.tan, hair: "short", hairColour: HAIR.dark, facial: "beard", outfit: [TOP.red, PANTS.denim, SHOE.brown] },
  { key: "hijab", label: "Hijab", group: "people", skin: SKIN.olive, hair: "hijab", hairColour: 0x2f9e94, outfit: [TOP.purple, PANTS.navy, SHOE.black] },
  { key: "turban", label: "Turban", group: "people", skin: SKIN.brown, hair: "turban", hairColour: 0xf08a2c, facial: "fullBeard", facialColour: HAIR.black, outfit: [TOP.navy, PANTS.khaki, SHOE.brown] },
  { key: "locs", label: "Locs", group: "people", skin: SKIN.deep, hair: "locs", hairColour: HAIR.black, outfit: [TOP.yellow, PANTS.black, SHOE.white] },
  { key: "braids", label: "Braids", group: "people", skin: SKIN.ebony, hair: "braids", hairColour: HAIR.black, earrings: 0xf2c230, outfit: [TOP.pink, PANTS.denim, SHOE.white] },
  { key: "ponytail", label: "Ponytail", group: "people", skin: SKIN.fair, hair: "ponytail", hairColour: HAIR.blonde, outfit: [TOP.sky, PANTS.navy, SHOE.white] },
  { key: "space-buns", label: "Space buns", group: "people", skin: SKIN.peach, hair: "spacebuns", hairColour: HAIR.pink, outfit: [TOP.mint, PANTS.black, SHOE.pink] },
  { key: "pigtails", label: "Pigtails", group: "people", skin: SKIN.porcelain, hair: "pigtails", hairColour: HAIR.ginger, freckles: true, outfit: [TOP.yellow, PANTS.denim, SHOE.red] },
  { key: "mohawk", label: "Mohawk", group: "people", skin: SKIN.tan, hair: "mohawk", hairColour: HAIR.blue, outfit: [TOP.black, PANTS.denim, SHOE.red] },
  { key: "spiky", label: "Spiky", group: "people", skin: SKIN.fair, hair: "spiky", hairColour: HAIR.blonde, outfit: [TOP.orange, PANTS.navy, SHOE.blue] },
  { key: "side-swoop", label: "Side swoop", group: "people", skin: SKIN.olive, hair: "sidepart", hairColour: HAIR.dark, glasses: "square", outfit: [TOP.navy, PANTS.khaki, SHOE.brown] },
  { key: "curly-top", label: "Curly top", group: "people", skin: SKIN.brown, hair: "curly", hairColour: HAIR.black, outfit: [TOP.green, PANTS.black, SHOE.white] },
  { key: "buzz-cut", label: "Buzz cut", group: "people", skin: SKIN.deep, hair: "buzz", hairColour: HAIR.black, facial: "goatee", outfit: [TOP.red, PANTS.black, SHOE.white] },
  { key: "shades", label: "Shades", group: "people", skin: SKIN.peach, hair: "bald", hairColour: HAIR.brown, glasses: "sun", facial: "stubble", outfit: [TOP.black, PANTS.denim, SHOE.black] },
  { key: "platinum", label: "Platinum", group: "people", skin: SKIN.porcelain, hair: "long", hairColour: HAIR.platinum, outfit: [TOP.rose, PANTS.cream, SHOE.white] },
  { key: "headband", label: "Headband", group: "people", skin: SKIN.fair, hair: "long", hairColour: HAIR.black, hat: "headband", hatColour: 0xe5534b, outfit: [TOP.white, PANTS.navy, SHOE.red] },
  { key: "curls", label: "Long curls", group: "people", skin: SKIN.brown, hair: "longcurly", hairColour: HAIR.brown, outfit: [TOP.plum, PANTS.cream, SHOE.brown] },
  { key: "waves", label: "Waves", group: "people", skin: SKIN.olive, hair: "wavy", hairColour: HAIR.auburn, earrings: 0xf2c230, outfit: [TOP.denim, PANTS.khaki, SHOE.white] },
  { key: "cap", label: "Cap", group: "people", skin: SKIN.tan, hair: "short", hairColour: HAIR.dark, hat: "cap", hatColour: 0x3f7fd9, outfit: [TOP.grey, PANTS.navy, SHOE.white] },
  { key: "beanie", label: "Beanie", group: "people", skin: SKIN.porcelain, hair: "short", hairColour: HAIR.ginger, hat: "beanie", hatColour: 0x52a571, hatColour2: 0xf2f2f2, facial: "stubble", outfit: [TOP.brick, PANTS.denim, SHOE.brown] },
  { key: "sun-hat", label: "Sun hat", group: "people", skin: SKIN.peach, hair: "long", hairColour: HAIR.brown, hat: "sunhat", hatColour: 0xe9c98a, hatColour2: 0xe5534b, outfit: [TOP.yellow, PANTS.cream, SHOE.orange] },
  { key: "chef", label: "Chef", group: "people", skin: SKIN.brown, hair: "short", hairColour: HAIR.black, hat: "chef", facial: "moustache", outfit: [TOP.white, PANTS.black, SHOE.black] },
  { key: "builder", label: "Builder", group: "people", skin: SKIN.deep, hair: "short", hairColour: HAIR.black, hat: "hardhat", hatColour: 0xf7c531, outfit: [TOP.orange, PANTS.denim, SHOE.brown] },
  { key: "headphones", label: "Headphones", group: "people", skin: SKIN.olive, hair: "curly", hairColour: HAIR.purple, hat: "headphones", hatColour: 0x3a3a44, outfit: [TOP.lime, PANTS.black, SHOE.white] },
  { key: "beret", label: "Beret", group: "people", skin: SKIN.fair, hair: "bob", hairColour: HAIR.black, hat: "beret", hatColour: 0xd63b3b, outfit: [TOP.navy, PANTS.black, SHOE.black] },
  { key: "cowboy", label: "Cowboy hat", group: "people", skin: SKIN.tan, hair: "short", hairColour: HAIR.brown, hat: "cowboy", hatColour: 0x9a6a3e, hatColour2: 0x5a3a22, facial: "moustache", outfit: [TOP.denim, PANTS.brown, SHOE.brown] },
  { key: "bandana", label: "Bandana", group: "people", skin: SKIN.brown, hair: "long", hairColour: HAIR.dark, hat: "bandana", hatColour: 0xd63b3b, earrings: 0xf2c230, outfit: [TOP.white, PANTS.denim, SHOE.red] },
  { key: "goggles", label: "Goggles", group: "people", skin: SKIN.ebony, hair: "curly", hairColour: HAIR.dark, hat: "goggles", hatColour: 0x6b4226, hatColour2: 0x8fd6ff, outfit: [TOP.brown, PANTS.olive, SHOE.black] },
  { key: "granny", label: "Granny", group: "people", skin: SKIN.brown, hair: "bun", hairColour: HAIR.grey, glasses: "round", old: true, outfit: [TOP.rose, PANTS.grey, SHOE.brown] },
  { key: "white-beard", label: "White beard", group: "people", skin: SKIN.porcelain, hair: "bald", hairColour: HAIR.white, facial: "fullBeard", old: true, outfit: [TOP.green, PANTS.brown, SHOE.black] },
  { key: "freckles", label: "Freckles", group: "people", skin: SKIN.peach, hair: "sidepart", hairColour: HAIR.ginger, freckles: true, outfit: [TOP.sky, PANTS.khaki, SHOE.green] },
  { key: "flower", label: "Flower", group: "people", skin: SKIN.deep, hair: "afro", hairColour: HAIR.dark, hat: "flower", hatColour: 0xf28cb8, hatColour2: 0xf7d04a, outfit: [TOP.yellow, PANTS.cream, SHOE.pink] },
  { key: "sporty", label: "Sporty", group: "people", skin: SKIN.ebony, hair: "ponytail", hairColour: HAIR.black, hat: "headband", hatColour: 0xf2f2f2, outfit: [TOP.lime, PANTS.black, SHOE.white] },
  { key: "professor", label: "Professor", group: "people", skin: SKIN.olive, hair: "bald", hairColour: HAIR.grey, glasses: "square", facial: "goatee", facialColour: HAIR.grey, old: true, outfit: [TOP.brown, PANTS.grey, SHOE.black] },

  // Animals.
  { key: "ginger-cat", label: "Ginger cat", group: "animals", species: "cat", skin: 0xf2a65a, accent: 0xfbe3c8, outfit: [TOP.teal, PANTS.navy, SHOE.white] },
  { key: "grey-cat", label: "Grey cat", group: "animals", species: "cat", skin: 0x9aa3b0, accent: 0xe8ecf0, outfit: [TOP.pink, PANTS.grey, SHOE.pink] },
  { key: "dog", label: "Puppy", group: "animals", species: "dog", skin: 0xe8c79a, accent: 0x8a5a3a, outfit: [TOP.red, PANTS.denim, SHOE.white] },
  { key: "fox", label: "Fox", group: "animals", species: "fox", skin: 0xe8752e, accent: 0xffffff, outfit: [TOP.green, PANTS.brown, SHOE.black] },
  { key: "bear", label: "Bear", group: "animals", species: "bear", skin: 0x9a6a44, accent: 0xd9b48a, outfit: [TOP.mustard, PANTS.navy, SHOE.red] },
  { key: "panda", label: "Panda", group: "animals", species: "panda", skin: 0xf6f6f4, accent: 0x2f2f38, outfit: [TOP.green, PANTS.black, SHOE.white] },
  { key: "rabbit", label: "Rabbit", group: "animals", species: "rabbit", skin: 0xece6e2, accent: PINK, outfit: [TOP.lilac, PANTS.cream, SHOE.pink] },
  { key: "mouse", label: "Mouse", group: "animals", species: "mouse", skin: 0xb9b2ac, accent: PINK, outfit: [TOP.yellow, PANTS.denim, SHOE.red] },
  { key: "koala", label: "Koala", group: "animals", species: "koala", skin: 0xa3a8b0, accent: 0xe3e5e8, outfit: [TOP.mint, PANTS.grey, SHOE.white] },
  { key: "monkey", label: "Monkey", group: "animals", species: "monkey", skin: 0x8a5a3a, accent: 0xe7c39a, outfit: [TOP.yellow, PANTS.green, SHOE.red] },
  { key: "lion", label: "Lion", group: "animals", species: "lion", skin: 0xeab55a, accent: 0xb8682a, outfit: [TOP.red, PANTS.khaki, SHOE.brown] },
  { key: "tiger", label: "Tiger", group: "animals", species: "tiger", skin: 0xf0913a, accent: 0x3a2a26, outfit: [TOP.black, PANTS.olive, SHOE.white] },
  { key: "raccoon", label: "Raccoon", group: "animals", species: "raccoon", skin: 0x9aa0a8, accent: 0x3a3a44, outfit: [TOP.orange, PANTS.black, SHOE.white] },
  { key: "owl", label: "Owl", group: "animals", species: "owl", skin: 0x9a6a44, accent: 0xeed9b8, outfit: [TOP.navy, PANTS.brown, SHOE.yellow] },
  { key: "penguin", label: "Penguin", group: "animals", species: "penguin", skin: 0x2f3440, accent: 0xffffff, outfit: [TOP.sky, PANTS.navy, SHOE.orange] },
  { key: "frog", label: "Frog", group: "animals", species: "frog", skin: 0x7cc65a, accent: 0x5aa83c, outfit: [TOP.coral, PANTS.denim, SHOE.yellow] },
  { key: "pig", label: "Pig", group: "animals", species: "pig", skin: 0xf6b8c0, accent: 0xe8909e, outfit: [TOP.sky, PANTS.denim, SHOE.white] },

  // And a few more.
  { key: "wizard", label: "Wizard", group: "others", skin: SKIN.fair, hair: "bald", hairColour: HAIR.white, hat: "wizard", hatColour: 0x5a3fa8, hatColour2: 0xf7d04a, facial: "fullBeard", old: true, outfit: [TOP.purple, PANTS.navy, SHOE.brown] },
  { key: "royal", label: "Royal", group: "others", skin: SKIN.deep, hair: "long", hairColour: HAIR.dark, hat: "crown", hatColour: 0xf2c230, hatColour2: 0xe5534b, earrings: 0xf2c230, outfit: [TOP.plum, PANTS.cream, SHOE.yellow] },
  { key: "pirate", label: "Pirate", group: "others", skin: SKIN.tan, hair: "long", hairColour: HAIR.black, hat: "pirate", hatColour: 0x2f2f38, glasses: "eyepatch", facial: "beard", outfit: [TOP.red, PANTS.black, SHOE.brown] },
  { key: "robot", label: "Robot", group: "others", species: "robot", skin: 0xb8c2d0, accent: 0x8fe3ff, outfit: [TOP.grey, PANTS.grey, SHOE.black] },
  { key: "alien", label: "Alien", group: "others", species: "alien", skin: 0x9ad65a, accent: 0x6aa83a, outfit: [TOP.purple, PANTS.black, SHOE.white] },
  { key: "dino", label: "Dino", group: "others", species: "dino", skin: 0x6cc28a, accent: 0xf2b134, outfit: [TOP.orange, PANTS.denim, SHOE.white] },
];

// --- Drawing a head -------------------------------------------------------------------------------------------------

const rect = (x: number, y: number, w: number, h: number, r: number, fill: number, alpha?: number): Shape => ({ t: "rect", x, y, w, h, r, fill, alpha });
const circle = (x: number, y: number, r: number, fill: number, alpha?: number): Shape => ({ t: "circle", x, y, r, fill, alpha });
const ellipse = (x: number, y: number, rx: number, ry: number, fill: number, alpha?: number): Shape => ({ t: "ellipse", x, y, rx, ry, fill, alpha });
const poly = (p: number[], fill: number, alpha?: number): Shape => ({ t: "poly", p, fill, alpha });
const line = (p: number[], stroke: number, width: number, alpha?: number): Shape => ({ t: "line", p, stroke, width, alpha });
const arc = (x: number, y: number, r: number, a0: number, a1: number, stroke: number, width: number): Shape => ({ t: "arc", x, y, r, a0, a1, stroke, width });

/** Hair (or a hijab or turban): the part behind the face, and the part over it. */
function hairShapes(style: HairStyle, hair: number): { behind: Shape[]; over: Shape[] } {
  const lit = lighten(hair, 0.22);
  const shade = darken(hair, 0.15);
  // A fringe swept to one side, and one parted in the middle.
  const swept = [rect(-10.5, -28.5, 21, 9, 4.5, hair), poly([-10.5, -20, -10.5, -24, 5, -24, -3, -18.5], hair), rect(-4, -27.2, 7, 1.6, 0.8, lit)];
  const parted = [
    rect(-10.5, -28.5, 21, 7.5, 4, hair),
    poly([-10.5, -18, -10.5, -24.5, 0.8, -26, -4, -21], hair),
    poly([10.5, -18, 10.5, -24.5, 0.8, -26, 5.5, -21], hair),
    rect(-6, -27.3, 4.5, 1.4, 0.7, lit),
  ];
  const curlsOnTop = [
    rect(-9.8, -27, 19.6, 5, 2.5, hair),
    ...[-8, -4.6, -1.2, 2.2, 5.6, 8.6].map((x, i) => circle(x, i % 2 ? -26.6 : -25.4, 3.1, hair)),
    circle(-3.6, -28.2, 1.1, lit),
    circle(3.4, -27.8, 1, lit),
  ];
  switch (style) {
    case "short":
      return {
        behind: [],
        over: [
          rect(-9.8, -28, 19.6, 9.5, 4.8, hair),
          poly([-9.8, -20, -9.8, -23, 9.8, -23, 9.8, -20.5, 0, -21.5], hair),
          rect(-9.6, -21, 1.8, 5, 0, hair),
          rect(7.8, -21, 1.8, 5, 0, hair),
          rect(-3.2, -28, 1, 5, 0, lit),
          rect(0, -27, 6, 1.4, 0.7, lit),
        ],
      };
    case "bob":
      return { behind: [rect(-11.5, -27.5, 23, 24, 10, hair)], over: swept };
    case "bun":
      return {
        behind: [rect(-10.5, -27.5, 21, 15, 8, hair), circle(1, -30.5, 4.6, hair), circle(-0.2, -31.6, 1.6, lit)],
        over: [rect(-10, -28.5, 20, 8.5, 4.2, hair), poly([-10, -21, -10, -24, 3, -24, 9.5, -21.5], hair), rect(-4.5, -27.3, 6.5, 1.5, 0.75, lit)],
      };
    case "long":
      return { behind: [rect(-11.5, -27.5, 23, 31, 9.5, hair), rect(-11.5, -6, 6, 9, 3, shade)], over: parted };
    case "wavy":
      return {
        behind: [rect(-11.8, -27.5, 23.6, 27, 10, hair), ...[-10, -6.5, 6.5, 10].map((x) => circle(x, -1, 2.8, hair))],
        over: swept,
      };
    case "afro":
      return {
        behind: [circle(0.5, -22.5, 13.5, hair), circle(-3.5, -32, 1.6, lit, 0.7)],
        over: [rect(-9.8, -28, 19.6, 6, 3, hair)],
      };
    case "curly":
      return { behind: [], over: curlsOnTop };
    case "longcurly":
      return {
        behind: [
          rect(-11.5, -28, 23, 22, 10, hair),
          ...[-11, -7.5, 7.5, 11].flatMap((x) => [circle(x, -8, 3.2, hair), circle(x, -2.5, 3, hair)]),
        ],
        over: curlsOnTop,
      };
    case "buzz":
      return {
        behind: [],
        over: [rect(-9.2, -25.6, 18.4, 7, 6, hair, 0.85), poly([-9, -20, -9, -22, 9, -22, 9, -20, 0, -21], hair, 0.85)],
      };
    case "bald":
      return { behind: [], over: [ellipse(-3, -22.5, 2.6, 1.2, 0xffffff, 0.35)] };
    case "ponytail":
      return {
        behind: [rect(-10, -27.5, 20, 12, 8, hair), rect(8, -26, 5, 18, 2.5, hair), rect(8.3, -24.8, 4.4, 1.6, 0.8, shade)],
        over: [rect(-10, -28.5, 20, 8.5, 4.2, hair), poly([-10, -21, -10, -24, 3, -24, 9.5, -21.5], hair), rect(-4.5, -27.3, 6.5, 1.5, 0.75, lit)],
      };
    case "spacebuns":
      return {
        behind: [circle(-8, -28, 4.6, hair), circle(8.5, -28, 4.6, hair), circle(-9, -29.3, 1.5, lit), circle(7.5, -29.3, 1.5, lit), rect(-10.5, -27.5, 21, 15, 8, hair)],
        over: [rect(-10, -28.5, 20, 8.5, 4.2, hair), poly([-10, -21, -10, -24, 3, -24, 9.5, -21.5], hair)],
      };
    case "pigtails":
      return {
        behind: [
          rect(-10.5, -27.5, 21, 15, 8, hair),
          rect(-14.5, -20, 5.5, 14, 2.75, hair),
          rect(9.5, -20, 5.5, 14, 2.75, hair),
          rect(-14.3, -19, 5.1, 1.6, 0.8, 0xe5534b),
          rect(9.7, -19, 5.1, 1.6, 0.8, 0xe5534b),
        ],
        over: parted,
      };
    case "mohawk":
      return {
        behind: [],
        over: [rect(-9, -25.4, 18, 6, 6, hair, 0.25), poly([-1.5, -24.5, -2.5, -32, 0.5, -35, 4, -33, 5, -24.5], hair), poly([0.2, -33.5, 1.4, -26, 0.6, -26], lit)],
      };
    case "spiky":
      return {
        behind: [],
        over: [
          rect(-9.8, -27, 19.6, 6, 3, hair),
          poly([-10, -22, -9.5, -30, -6.5, -27, -4.5, -33, -1.5, -28, 1.5, -34, 3.5, -28.5, 7, -32.5, 7.5, -27, 10.5, -29.5, 10, -21.5], hair),
          poly([-4.2, -31.5, -3, -28, -4, -28], lit),
        ],
      };
    case "sidepart":
      return {
        behind: [],
        over: [
          rect(-9.8, -28, 19.6, 7, 3.5, hair),
          poly([-9.8, -21, -9.5, -27.5, 3, -30.5, 10.5, -26, 10, -20.5, 5, -23.5, -4, -23.5], hair),
          rect(-9.6, -21, 1.8, 4.5, 0, hair),
          poly([-3, -27.6, 4, -29, 6, -27.8, 0, -27], lit),
        ],
      };
    case "locs":
      return {
        behind: [rect(-11, -27.5, 22, 12, 8, hair), ...[-11.2, -8.4, 8.4, 11.2].map((x, i) => rect(x - 1.6, -24, 3.2, i % 3 ? 22 : 19, 1.6, i % 2 ? shade : hair))],
        over: [rect(-10, -28.5, 20, 8, 4, hair), poly([-10, -20, -10, -24, 4, -24.5, -2, -20.5], hair), ...[-5, -1, 3].map((x) => rect(x, -28, 1, 4, 0.5, lit))],
      };
    case "braids":
      return {
        behind: [
          rect(-10.5, -27.5, 21, 15, 8, hair),
          ...[0, 1, 2, 3, 4, 5].flatMap((i) => [circle(-10.6, -19 + i * 3.6, 2.3, i % 2 ? shade : hair), circle(10.6, -19 + i * 3.6, 2.3, i % 2 ? shade : hair)]),
          circle(-10.6, 3, 1.4, 0xf2c230),
          circle(10.6, 3, 1.4, 0xf2c230),
        ],
        over: parted,
      };
    case "hijab":
      return {
        behind: [rect(-12.8, -29.5, 25.6, 34, 12, hair), poly([-12, -6, 12, -6, 9, 2, -9, 2], shade)],
        over: [
          rect(-10.8, -29.2, 21.6, 7.8, 4, hair),
          poly([-10.8, -23, -9.2, -23, -9.4, -12, -11.5, -7], hair),
          poly([10.8, -23, 9.2, -23, 9.4, -12, 11.5, -7], hair),
          rect(-4, -27.6, 8, 1.4, 0.7, lighten(hair, 0.25)),
        ],
      };
    case "turban":
      return {
        behind: [],
        over: [
          rect(-11, -34, 22, 12.5, 7, hair),
          poly([-11, -24.5, -3, -33.5, 1, -33.5, -6.5, -23.5], lighten(hair, 0.18)),
          poly([2, -23, 9, -32, 11, -28, 6, -22.5], darken(hair, 0.12)),
        ],
      };
  }
}

/** A hat or other headwear: the part behind the face, and the part over it. */
function hatShapes(hat: Hat, colour: number, colour2: number): { behind: Shape[]; over: Shape[] } {
  const shade = darken(colour, 0.2);
  const lit = lighten(colour, 0.25);
  switch (hat) {
    case "cap":
      return {
        behind: [],
        over: [rect(-10, -30.5, 20, 9.5, 5, colour), poly([4, -22.6, 16, -22.2, 16.6, -20.4, 4, -20.6], shade), rect(-4, -29.2, 5, 1.4, 0.7, lit), circle(0, -30.5, 1.1, shade)],
      };
    case "beanie":
      return {
        behind: [],
        over: [rect(-10.5, -32, 21, 11, 6, colour), rect(-11, -24.5, 22, 4, 2, colour2), circle(0, -32.5, 2.8, colour2), ...[-6, -2, 2, 6].map((x) => rect(x, -30, 0.8, 5, 0.4, shade))],
      };
    case "sunhat":
      return {
        behind: [],
        over: [ellipse(0.5, -23.5, 16, 3.2, colour), rect(-8, -32, 16, 9.5, 5, colour), rect(-8, -26, 16, 2, 0.5, colour2), rect(-6, -30.8, 4, 1.2, 0.6, lit)],
      };
    case "chef":
      return {
        behind: [],
        over: [circle(-5, -31, 5, 0xffffff), circle(0.5, -33.5, 5.6, 0xffffff), circle(5.5, -31, 5, 0xffffff), rect(-9.5, -28.5, 19, 5.5, 1.5, 0xeef0f2)],
      };
    case "hardhat":
      return {
        behind: [],
        over: [rect(-10, -31.5, 20, 9.5, 8, colour), rect(-12.5, -23.6, 25, 2.6, 1.3, shade), rect(-1, -31.5, 2, 8, 1, lit)],
      };
    case "headband":
      return { behind: [], over: [rect(-9.6, -24.6, 19.2, 2.8, 1.2, colour)] };
    case "bandana":
      return {
        behind: [],
        over: [rect(-10.2, -29.5, 20.4, 8.5, 4.2, colour), poly([8.5, -24, 14, -27.5, 13.8, -21, 9, -22], shade), ...[-6, -1.5, 3, 6.5].map((x) => circle(x, -26.5, 0.7, 0xffffff))],
      };
    case "beret":
      return { behind: [], over: [ellipse(2, -26.5, 11.5, 4.6, colour), circle(2, -31.4, 1.1, colour), ellipse(-1, -28, 4, 1, lit, 0.7)] };
    case "headphones":
      return {
        behind: [],
        over: [arc(0, -18, 12, Math.PI, Math.PI * 2, colour, 2.2), rect(-12.5, -20, 4.4, 8, 2, colour), rect(8.1, -20, 4.4, 8, 2, colour), rect(-12, -18.5, 1.4, 5, 0.7, lit)],
      };
    case "cowboy":
      return {
        behind: [],
        over: [
          ellipse(0.5, -23.3, 16.5, 2.8, colour),
          poly([-7, -24, -7.5, -31, -3, -33, 0.5, -31, 4, -33, 8.5, -31, 8, -24], colour),
          rect(-7.3, -26.4, 15.6, 2, 0.5, colour2),
        ],
      };
    case "crown":
      return {
        behind: [],
        over: [poly([-8, -24, -8, -31.5, -4.5, -27.8, 0.5, -33.5, 5.5, -27.8, 9, -31.5, 9, -24], colour), rect(-8, -25.6, 17, 1.6, 0.5, shade), circle(0.5, -28.2, 1.3, colour2), circle(-5, -26.8, 0.8, 0x6ab4f0), circle(6, -26.8, 0.8, 0x6cc28a)],
      };
    case "wizard":
      return {
        behind: [],
        over: [poly([-8.5, -25, 1, -44, 4, -42, 9.5, -25], colour), ellipse(0.5, -24.8, 13.5, 2.6, shade), circle(0, -30, 1, colour2), circle(4, -34.5, 0.8, colour2), circle(-2.5, -36, 0.6, colour2)],
      };
    case "goggles":
      return {
        behind: [],
        over: [rect(-10, -26.6, 20, 2.2, 1, colour), circle(-3, -26.4, 3.4, darken(colour, 0.2)), circle(4.2, -26.4, 3.4, darken(colour, 0.2)), circle(-3, -26.4, 2.3, colour2), circle(4.2, -26.4, 2.3, colour2), circle(-3.8, -27.2, 0.7, 0xffffff, 0.8), circle(3.4, -27.2, 0.7, 0xffffff, 0.8)],
      };
    case "pirate":
      return {
        behind: [],
        over: [poly([-13, -23.5, -9.5, -31, 0.5, -34.5, 11, -31, 14, -23.5, 0.5, -27], colour), circle(0.5, -29.5, 1.6, 0xf2f2f2), line([-11, -24.2, 12, -24.2], 0xf2c230, 0.7)],
      };
    case "flower":
      return {
        behind: [],
        over: [...[0, 1, 2, 3, 4].map((i) => circle(-7 + 2 * Math.cos((i * 2 * Math.PI) / 5), -26 + 2 * Math.sin((i * 2 * Math.PI) / 5), 1.6, colour)), circle(-7, -26, 1.2, colour2)],
      };
  }
}

const smile = (lips: number): Shape => arc(1.6, -9.2, 2, 0.35, Math.PI - 0.35, lips, 1);
/** An animal's mouth under its nose: two small curves. */
const animalMouth = (colour: number): Shape[] => [arc(0.6, -9.8, 1, 0.2, Math.PI - 0.2, colour, 0.7), arc(2.6, -9.8, 1, 0.2, Math.PI - 0.2, colour, 0.7)];

function eyes(eye: number): Shape[] {
  return [
    ellipse(-2.6, -14, 2.7, 3.2, 0xffffff),
    ellipse(4.4, -14, 2.7, 3.2, 0xffffff),
    circle(-1.8, -13.6, 1.55, eye),
    circle(5.2, -13.6, 1.55, eye),
    circle(-1.3, -14.3, 0.55, 0xffffff),
    circle(5.7, -14.3, 0.55, 0xffffff),
  ];
}

/** An animal's or creature's own parts: behind the face, markings on it, its nose and mouth, and anything over it. */
function speciesShapes(species: Exclude<Species, "human">, fur: number, accent: number) {
  const light = lighten(fur, 0.55);
  const parts: { behind: Shape[]; markings: Shape[]; nose: Shape[]; mouth: Shape[]; over: Shape[]; faceRadius?: number } = {
    behind: [],
    markings: [],
    nose: [ellipse(1.6, -11.4, 1.7, 1.2, DARK)],
    mouth: animalMouth(DARK),
    over: [],
  };
  const roundEars = (colour: number, inner: number, r = 4.2) => [circle(-7, -24, r, colour), circle(7.5, -24, r, colour), circle(-7, -24, r / 2, inner), circle(7.5, -24, r / 2, inner)];
  switch (species) {
    case "cat":
      parts.behind = [poly([-9, -19, -8.6, -31, -2.5, -24.5], fur), poly([4, -24.5, 9.6, -31, 10, -19], fur), poly([-7.8, -23, -7.6, -28.5, -4.2, -24.6], PINK), poly([5.5, -24.6, 8.8, -28.5, 9, -23], PINK)];
      parts.markings = [ellipse(0.4, -9.7, 2.1, 1.6, accent), ellipse(2.8, -9.7, 2.1, 1.6, accent), poly([-1.5, -25, 0, -21.5, 1.5, -25], darken(fur, 0.15)), poly([2.5, -25, 3.5, -22, 4.5, -25], darken(fur, 0.15))];
      parts.nose = [poly([0.4, -11.7, 2.8, -11.7, 1.6, -10.3], 0xe8798e)];
      parts.over = [
        line([-3, -9.8, -8.5, -10.8], DARK, 0.35, 0.55),
        line([-3, -9, -8.5, -8.6], DARK, 0.35, 0.55),
        line([6.2, -9.8, 11.5, -10.8], DARK, 0.35, 0.55),
        line([6.2, -9, 11.5, -8.6], DARK, 0.35, 0.55),
      ];
      break;
    case "dog":
      parts.markings = [ellipse(1.6, -9.6, 4.6, 3.4, lighten(fur, 0.5)), ellipse(4.8, -14.4, 3.9, 4.3, darken(fur, 0.2))];
      parts.over = [rect(-13, -25.5, 5.2, 13.5, 2.6, accent), rect(8.2, -25.5, 5.2, 13.5, 2.6, accent)];
      parts.mouth = [...animalMouth(DARK), ellipse(1.6, -7.4, 1, 1.2, 0xe8798e)];
      break;
    case "fox":
      parts.behind = [poly([-9.6, -17, -9.2, -33, -1.5, -24.5], fur), poly([3, -24.5, 10.4, -33, 10.6, -17], fur), poly([-9.3, -28, -9.2, -33, -6.4, -30], DARK), poly([7.6, -30, 10.4, -33, 10.4, -28], DARK)];
      parts.markings = [poly([-9, -13, -9, -8.5, -6, -5, 1.6, -5, 9, -5, 9, -8.5, 9, -13, 5.5, -10.5, 1.6, -9.5, -2.4, -10.5], accent)];
      break;
    case "bear":
      parts.behind = roundEars(fur, accent);
      parts.markings = [ellipse(1.6, -9.6, 4.2, 3.2, accent)];
      break;
    case "panda":
      parts.behind = roundEars(accent, accent);
      parts.markings = [ellipse(-2.9, -13.4, 3.7, 4.4, accent), ellipse(4.9, -13.4, 3.7, 4.4, accent)];
      break;
    case "rabbit":
      parts.behind = [ellipse(-3.5, -32, 2.9, 8.5, fur), ellipse(5, -32, 2.9, 8.5, fur), ellipse(-3.5, -31.5, 1.4, 6.4, accent), ellipse(5, -31.5, 1.4, 6.4, accent)];
      parts.markings = [ellipse(0.5, -9.6, 1.9, 1.5, 0xffffff), ellipse(2.7, -9.6, 1.9, 1.5, 0xffffff)];
      parts.nose = [ellipse(1.6, -11.3, 1.1, 0.8, 0xe8798e)];
      parts.over = [rect(0.9, -8.6, 1.4, 1.8, 0.3, 0xffffff)];
      break;
    case "mouse":
      parts.behind = [circle(-9, -24.5, 5.6, fur), circle(9.5, -24.5, 5.6, fur), circle(-9, -24.5, 3.6, accent), circle(9.5, -24.5, 3.6, accent)];
      parts.nose = [circle(1.6, -11.2, 1, 0xe8798e)];
      parts.over = [line([-3, -9.8, -8, -10.6], DARK, 0.3, 0.5), line([6.2, -9.8, 11, -10.6], DARK, 0.3, 0.5)];
      break;
    case "koala":
      parts.behind = [circle(-10, -21.5, 5.8, fur), circle(10.5, -21.5, 5.8, fur), circle(-10, -21.5, 3.4, accent), circle(10.5, -21.5, 3.4, accent)];
      parts.nose = [ellipse(1.6, -10.8, 2.1, 2.7, 0x3a3a44)];
      parts.mouth = [];
      break;
    case "monkey":
      parts.behind = [circle(-9.6, -15, 3.7, fur), circle(10.2, -15, 3.7, fur), circle(-9.6, -15, 2, accent), circle(10.2, -15, 2, accent)];
      parts.markings = [ellipse(-2.3, -14.2, 4, 4.6, accent), ellipse(4.6, -14.2, 4, 4.6, accent), ellipse(1.6, -9.2, 5.2, 3.7, accent)];
      parts.nose = [circle(0.9, -11.2, 0.5, darken(fur, 0.3)), circle(2.3, -11.2, 0.5, darken(fur, 0.3))];
      parts.mouth = [smile(darken(fur, 0.3))];
      break;
    case "lion":
      parts.behind = [circle(0.5, -15.5, 14.5, accent), ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => circle(0.5 + 13.5 * Math.cos((i * Math.PI) / 4), -15.5 + 13.5 * Math.sin((i * Math.PI) / 4), 3.5, accent)), circle(-6.5, -24.5, 3.2, fur), circle(7.5, -24.5, 3.2, fur)];
      parts.markings = [ellipse(1.6, -9.6, 4.2, 3.2, light)];
      break;
    case "tiger":
      parts.behind = roundEars(fur, 0xffffff, 3.6);
      parts.markings = [
        ellipse(1.6, -9.4, 4.6, 3.4, 0xffffff),
        poly([-9, -19.5, -5.2, -18.3, -9, -16.8], accent),
        poly([9, -19.5, 6.2, -18.3, 9, -16.8], accent),
        poly([-9, -12, -6, -11, -9, -9.8], accent),
        poly([9, -12, 7, -11, 9, -9.8], accent),
        poly([-1, -25, 0.6, -21.5, 2.2, -25], accent),
        poly([-4.5, -24.6, -3.2, -22.2, -2, -24.8], accent),
        poly([4.5, -24.8, 5.6, -22.2, 6.8, -24.6], accent),
      ];
      break;
    case "raccoon":
      parts.behind = [poly([-9.2, -20, -7.8, -29, -2.5, -24], fur), poly([4.5, -24, 9.8, -29, 10, -20], fur), poly([-7.8, -22.5, -7.2, -26.5, -4.5, -24], 0xffffff), poly([6, -24, 9, -26.5, 9, -22.5], 0xffffff)];
      parts.markings = [rect(-9, -17.4, 18, 6.6, 3.3, accent), ellipse(1.6, -9, 3.8, 2.6, light)];
      break;
    case "owl":
      parts.behind = [poly([-9, -20, -9.8, -30.5, -4, -24.5], fur), poly([5, -24.5, 10.8, -30.5, 10, -20], fur)];
      parts.markings = [ellipse(-2.6, -14, 4.5, 4.9, accent), ellipse(4.4, -14, 4.5, 4.9, accent), poly([-6, -21, 1, -18.5, 8, -21, 1, -20], darken(fur, 0.25))];
      parts.nose = [poly([0, -11.6, 3.2, -11.6, 1.6, -8.2], 0xf2a33a)];
      parts.mouth = [];
      break;
    case "penguin":
      parts.markings = [ellipse(-2.4, -13.6, 4.6, 5.4, accent), ellipse(4.6, -13.6, 4.6, 5.4, accent), ellipse(1.2, -8.8, 7, 3.8, accent)];
      parts.nose = [poly([-0.2, -11.4, 3.4, -11.4, 1.6, -8.6], 0xf2a33a)];
      parts.mouth = [];
      break;
    case "frog":
      parts.behind = [circle(-2.6, -22.5, 4.6, fur), circle(4.4, -22.5, 4.6, fur)];
      parts.markings = [ellipse(1.6, -7.5, 6.5, 2.6, lighten(fur, 0.4))];
      parts.nose = [circle(0.6, -11, 0.45, accent), circle(2.6, -11, 0.45, accent)];
      parts.mouth = [arc(1.6, -12.5, 5, 0.55, Math.PI - 0.55, darken(fur, 0.45), 0.9)];
      break;
    case "pig":
      parts.behind = [poly([-8.8, -20.5, -10, -28.5, -3, -24.5], accent), poly([4.5, -24.5, 11, -28.5, 10, -20.5], accent)];
      parts.nose = [ellipse(1.6, -10.4, 3.1, 2.2, accent), ellipse(0.6, -10.4, 0.55, 0.8, darken(accent, 0.35)), ellipse(2.6, -10.4, 0.55, 0.8, darken(accent, 0.35))];
      parts.mouth = [arc(1.6, -8.4, 1.6, 0.4, Math.PI - 0.4, darken(accent, 0.4), 0.8)];
      break;
    case "robot":
      parts.faceRadius = 3.5;
      parts.behind = [line([1, -25, 1, -31], darken(fur, 0.3), 1), circle(1, -32, 1.7, 0xe5534b), rect(-11, -17.5, 2.4, 6, 1, darken(fur, 0.25)), rect(8.6, -17.5, 2.4, 6, 1, darken(fur, 0.25))];
      parts.markings = [rect(-7, -19.5, 16, 10.5, 2.5, darken(fur, 0.12)), circle(-7.2, -23, 0.6, darken(fur, 0.3)), circle(7.2, -23, 0.6, darken(fur, 0.3))];
      parts.nose = [];
      parts.mouth = [rect(-1, -7.8, 5.2, 1.6, 0.8, accent), line([0.7, -7.8, 0.7, -6.2], darken(fur, 0.3), 0.3), line([2.5, -7.8, 2.5, -6.2], darken(fur, 0.3), 0.3)];
      break;
    case "alien":
      parts.behind = [line([-3, -24.5, -5.5, -31], darken(fur, 0.2), 0.9), circle(-5.5, -31.6, 1.6, accent), line([5, -24.5, 7.5, -31], darken(fur, 0.2), 0.9), circle(7.5, -31.6, 1.6, accent)];
      parts.nose = [];
      parts.mouth = [smile(darken(fur, 0.45))];
      break;
    case "dino":
      parts.behind = [poly([-7, -24.5, -5, -29.5, -3, -24.5], accent), poly([-2, -24.8, 0.5, -31, 3, -24.8], accent), poly([4, -24.5, 6.5, -29.5, 8.5, -23.5], accent)];
      parts.markings = [ellipse(1.4, -7.6, 7, 2.8, lighten(fur, 0.45)), circle(-5, -21, 1, darken(fur, 0.15)), circle(6.5, -22, 0.8, darken(fur, 0.15))];
      parts.nose = [circle(0.6, -11.2, 0.45, darken(fur, 0.4)), circle(2.6, -11.2, 0.45, darken(fur, 0.4))];
      parts.mouth = [arc(1.6, -11.5, 4, 0.6, Math.PI - 0.6, darken(fur, 0.45), 0.9)];
      break;
  }
  return parts;
}

function headShapes(spec: Spec, c: CrewColours): Shape[] {
  const species = spec.species ?? "human";
  const hairColour = spec.hairColour ?? HAIR.dark;
  const hair = species === "human" && spec.hair ? hairShapes(spec.hair, hairColour) : { behind: [], over: [] };
  const hat = spec.hat ? hatShapes(spec.hat, spec.hatColour ?? 0x3a3a44, spec.hatColour2 ?? 0xffffff) : { behind: [], over: [] };
  const animal = species === "human" ? null : speciesShapes(species, spec.skin, spec.accent ?? 0xffffff);
  const out: Shape[] = [];

  // Behind the face: ears, hair at the back, an animal's ears or mane.
  if (!animal && spec.hair !== "hijab") out.push(circle(-9.2, -14.5, 2.4, c.skinShade), circle(9.2, -14.5, 2.4, c.skinShade));
  out.push(...hair.behind, ...hat.behind, ...(animal?.behind ?? []));
  // The face, its markings, the hair over it, the eyes.
  out.push(rect(-9, -25, 18, 20, animal?.faceRadius ?? 8.5, c.skin));
  out.push(...(animal?.markings ?? []));
  out.push(...hair.over);
  out.push(...eyes(c.eye));
  if (!animal) {
    const brow = spec.hair === "short" || spec.hair === "buzz" ? 1.6 : 1.3;
    const browColour = spec.hair === "hijab" || spec.hair === "turban" ? (spec.facialColour ?? HAIR.dark) : hairColour;
    out.push(rect(-5, -18.8, 4.2, brow, brow / 2, browColour), rect(2.3, -18.8, 4.2, brow, brow / 2, browColour));
    out.push(ellipse(1.6, -11, 1.3, 1, c.skinShade));
  } else {
    out.push(...animal.nose);
  }
  if (spec.old) {
    const crease = darken(c.skin, 0.25);
    out.push(line([-6.3, -13.4, -7.6, -12.5], crease, 0.45), line([8.1, -13.4, 9, -12.6], crease, 0.45), line([-1.4, -10.6, -1.9, -8.6], crease, 0.4, 0.6));
  }
  if (spec.freckles) out.push(...[-6.6, -5.2, -6, 6.6, 7.8, 7.2].map((x, i) => circle(x, i % 3 === 1 ? -11.4 : -10.4, 0.35, darken(c.skin, 0.3))));
  if (species !== "robot") {
    out.push(circle(-5.8, -10.5, 1.5, c.blush, 0.35), circle(7.4, -10.5, 1.3, c.blush, 0.35));
  }
  // The beard, then the mouth over it, then a moustache.
  const facial = spec.facial;
  const beardColour = spec.facialColour ?? hairColour;
  const jaw = [-9, -15, -9, -10, -7.5, -6.2, -4, -3.6, 1, -2.6, 5.5, -3.4, 8.3, -6, 9, -10, 9, -15, 7.6, -12, 5, -8.6, 1.6, -7.8, -1.8, -8.6, -6, -11.5];
  if (facial === "beard") out.push(poly(jaw, beardColour));
  if (facial === "stubble") out.push(poly(jaw, beardColour, 0.3));
  if (facial === "fullBeard") out.push(poly([-9, -15, -9.5, -9, -7, -2.5, -2.5, 1.5, 1.6, 2.5, 6, 1.5, 9.5, -3, 9.5, -9, 9, -15, 7.6, -12, 5, -8.6, 1.6, -7.8, -1.8, -8.6, -6, -11.5], beardColour), poly([-3, -1, 1.6, 1.8, 0, -1.5], lighten(beardColour, 0.15)));
  if (facial === "goatee") out.push(poly([-0.8, -7.4, 4, -7.4, 3.4, -4.4, 1.6, -3.2, -0.2, -4.4], beardColour));
  out.push(...(animal ? animal.mouth : [smile(c.lips)]));
  if (facial === "moustache" || facial === "fullBeard") out.push(ellipse(0.2, -9.9, 2.6, 1.2, beardColour), ellipse(3, -9.9, 2.6, 1.2, beardColour));
  if (facial === "handlebar") out.push(ellipse(0, -9.9, 2.9, 1.1, beardColour), ellipse(3.2, -9.9, 2.9, 1.1, beardColour), circle(-2.9, -10.8, 1, beardColour), circle(6.1, -10.8, 1, beardColour));
  // Glasses.
  const frame = 0x2b2b33;
  if (spec.glasses === "round") out.push({ t: "circle", x: -2.6, y: -14, r: 3.4, stroke: frame, width: 0.75 }, { t: "circle", x: 4.4, y: -14, r: 3.4, stroke: frame, width: 0.75 }, line([0.8, -14.6, 1, -14.6], frame, 0.75), line([-6, -14.6, -9, -15.4], frame, 0.6));
  if (spec.glasses === "square") out.push({ t: "rect", x: -6.1, y: -17, w: 6.9, h: 6, r: 1.4, stroke: frame, width: 0.8 }, { t: "rect", x: 1, y: -17, w: 6.9, h: 6, r: 1.4, stroke: frame, width: 0.8 }, line([-6.1, -15, -9, -15.6], frame, 0.6));
  if (spec.glasses === "sun") out.push(rect(-6.2, -16.8, 7.2, 5.4, 2, 0x22222a), rect(1, -16.8, 7.2, 5.4, 2, 0x22222a), line([0.6, -15.8, 1.4, -15.8], 0x22222a, 0.8), line([-4.6, -15.6, -3, -15.6], 0xffffff, 0.5, 0.5), line([2.6, -15.6, 4.2, -15.6], 0xffffff, 0.5, 0.5));
  if (spec.glasses === "eyepatch") out.push(line([-9, -17, 9, -21.6], 0x1a1a1f, 0.6), ellipse(-2.6, -14, 3.1, 3.5, 0x1a1a1f));
  // Over everything: the hat, an animal's whiskers or ears, earrings.
  out.push(...hat.over, ...(animal?.over ?? []));
  if (spec.earrings && !animal && spec.hair !== "hijab") out.push(circle(-9.4, -11.6, 0.9, spec.earrings));
  return out;
}

function coloursOf(spec: Spec): CrewColours {
  const [top, trousers, shoe] = spec.outfit;
  const skin = spec.skin;
  return {
    white: 0xffffff,
    eye: 0x2b2b33,
    device: 0x565c6b,
    screen: 0x8fe3ff,
    shadow: 0x000000,
    deskTop: 0xc99c6e,
    deskLeg: 0xa77c52,
    laptop: 0xa3abbd,
    laptopShade: 0x6c7488,
    mug: 0xe5534b,
    chair: 0x56627a,
    chairShade: 0x434d61,
    skin,
    skinShade: darken(skin, 0.14),
    blush: 0xf07a6a,
    hair: spec.hairColour ?? HAIR.dark,
    hairLit: lighten(spec.hairColour ?? HAIR.dark, 0.22),
    lips: darken(skin, 0.45),
    uniform: top,
    uniformShade: darken(top, 0.14),
    collar: lighten(top, 0.8),
    sleeve: top,
    sleeveBack: darken(top, 0.24),
    trousers,
    trousersBack: darken(trousers, 0.2),
    shoe,
    shoeBack: darken(shoe, 0.14),
  };
}

/** Every character, keyed as stored. */
export const CREW_HEADS = Object.fromEntries(SPECS.map(({ key, hair, hat, hatColour, species }) =>
  [key, { hair, hat, hatColour, species }] as const));

export const CREW_LOOK_LIST: ReadonlyArray<CrewLook & { key: string; label: string; group: LookGroup }> = SPECS.map((spec) => {
  const colours = coloursOf(spec);
  return { key: spec.key, label: spec.label, group: spec.group, colours, head: headShapes(spec, colours), frame: lighten(spec.outfit[0], 0.78) };
});

export const CREW_LOOKS: Record<string, CrewLook> = Object.fromEntries(CREW_LOOK_LIST.map((look) => [look.key, look]));

export type CrewLookName = string;
