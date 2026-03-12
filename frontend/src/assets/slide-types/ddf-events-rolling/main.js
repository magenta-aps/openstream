import { queryParams } from "../../utils/utils";

function stringToBool(s) {
  return s === "true";
}

console.log(queryParams);
const ctx = {
  days: Number(queryParams.days),
  libraries: queryParams.libraries.split(","),
  showDateTime: stringToBool(queryParams.showDateTime),
  showDescription: stringToBool(queryParams.showDescription),
  showFreeEvents: stringToBool(queryParams.showFreeEvents),
  showPaidEvents: stringToBool(queryParams.showPaidEvents),
  showLocation: stringToBool(queryParams.showLocation),
  showPrice: stringToBool(queryParams.showPrice),
  showSubtitle: stringToBool(queryParams.showSubtitle),
  showTitle: stringToBool(queryParams.showSubtitle),
};
console.log(ctx);
