import { gettext } from "../../utils/locales.js";

/** The editor's label for a built-in icon (see utils/wayfinding/icons.js). */
export function iconLabel(icon) {
  switch (icon) {
    case "location_on":
      return gettext("Generic");
    case "shopping_bag":
      return gettext("Shop");
    case "restaurant":
      return gettext("Food");
    case "local_cafe":
      return gettext("Café");
    case "wc":
      return gettext("Toilet");
    case "door_open":
      return gettext("Exit");
    case "info":
      return gettext("Information");
    case "elevator":
      return gettext("Elevator");
    case "stairs":
      return gettext("Stairs");
    case "escalator":
      return gettext("Escalator");
    case "local_parking":
      return gettext("Parking");
    case "medical_services":
      return gettext("First aid");
    case "local_pharmacy":
      return gettext("Pharmacy");
    case "atm":
      return gettext("ATM");
    case "accessible":
      return gettext("Accessible");
    case "baby_changing_station":
      return gettext("Baby changing");
    case "support_agent":
      return gettext("Service desk");
    case "groups":
      return gettext("Meeting room");
    case "local_library":
      return gettext("Library");
    case "school":
      return gettext("Classroom");
    case "fitness_center":
      return gettext("Sport");
    case "theater_comedy":
      return gettext("Culture");
    case "local_grocery_store":
      return gettext("Supermarket");
    case "checkroom":
      return gettext("Cloakroom");
    case "smoking_rooms":
      return gettext("Smoking area");
    case "luggage":
      return gettext("Lockers");
    case "directions_bus":
      return gettext("Bus");
    case "train":
      return gettext("Train");
    case "pedal_bike":
      return gettext("Bicycle parking");
    default:
      return icon;
  }
}
