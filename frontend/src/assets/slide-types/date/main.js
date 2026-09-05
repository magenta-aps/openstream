import "./style.scss";
import { createFormattedDate } from "../../utils/utils";
import { decodeParams } from "../shared/paramSpec.js";
import { dateSpec } from "../shared/paramSpecs.js";
import { applyTextColor, applyTextSize } from "../shared/slideTheme.js";

const ctx = decodeParams(dateSpec);

applyTextSize(ctx);
applyTextColor(ctx.color);

// The script is a module, so it runs after the document has been parsed.
const displayEl = document.getElementById("date-display");

displayEl.textContent = createFormattedDate(ctx.lang, {
  weekday: ctx.weekday,
  day: ctx.day,
  month: ctx.month,
});
