// The cross-organisation ("global") fonts available to global templates.
// Organisation fonts are uploaded per organisation to the database; these ship
// with the app instead, and fontUtils.js builds their @font-face rules from here.
//
// `name` is stored on slide elements and MUST NOT change — existing slides
// reference these fonts by exactly these strings.

import bitcountPropSingle from "@fontsource-variable/bitcount-prop-single/files/bitcount-prop-single-latin-full-normal.woff2?url";
import scienceGothic from "@fontsource-variable/science-gothic/files/science-gothic-latin-full-normal.woff2?url";

export const GLOBAL_FONTS = [
  { name: "Bitcount Prop Single", font_url: bitcountPropSingle },
  { name: "Science Gothic", font_url: scienceGothic },
];
