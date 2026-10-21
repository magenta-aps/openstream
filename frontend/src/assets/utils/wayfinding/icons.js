/**
 * The built-in icon set for wayfinding categories and places, shared by the
 * editor and the display (WAYFINDING_SPEC.md §5.4, §7.7). Values are Material
 * Symbols names; the editor has their labels (iconLabels.js).
 */
export const PLACE_ICONS = [
  "location_on",
  "shopping_bag",
  "restaurant",
  "local_cafe",
  "wc",
  "door_open",
  "info",
  "elevator",
  "stairs",
  "escalator",
  "local_parking",
  "medical_services",
  "local_pharmacy",
  "atm",
  "accessible",
  "baby_changing_station",
  "support_agent",
  "groups",
  "local_library",
  "school",
  "fitness_center",
  "theater_comedy",
  "local_grocery_store",
  "checkroom",
  "smoking_rooms",
  "luggage",
  "directions_bus",
  "train",
  "pedal_bike",
];

export const CONNECTOR_ICONS = {
  elevator: "elevator",
  stairs: "stairs",
  escalator: "escalator",
  ramp: "accessible_forward",
  exit: "door_open",
};

/** The icon to show for a place: its own, else its category's. */
export function placeIcon(poi, category) {
  return poi.icon || category?.icon || "location_on";
}
