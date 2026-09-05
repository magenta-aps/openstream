import "./style.scss";
import { createFormattedDate } from "../../utils/utils";
import { decodeParams } from "../shared/paramSpec.js";
import { dateSpec } from "../shared/paramSpecs.js";

const displayEl = document.getElementById("date-display");

const ctx = decodeParams(dateSpec);

const formattedDate = createFormattedDate(ctx.lang, {
  weekday: ctx.weekday,
  day: ctx.day,
  month: ctx.month,
});

displayEl.textContent = formattedDate;
displayEl.style.color = ctx.color;
displayEl.style.fontSize = `${ctx.fontSize}px`;
