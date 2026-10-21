/**
 * The Categories dialog (WAYFINDING_SPEC.md §5.4): name, icon, colour, sort
 * order and whether a category is an amenity (a quick button on the display
 * that routes to the nearest place of that category).
 */
import { gettext } from "../../utils/locales.js";
import { PLACE_ICONS } from "../../utils/wayfinding/icons.js";
import { openDialog } from "./dialog.js";
import { iconLabel } from "./iconLabels.js";
import { addMenu } from "./menus.js";
import { edit, state, temporaryId } from "./state.js";
import { registerModule } from "./toolRegistry.js";
import { button, checkbox, element, selectInput, textInput } from "./ui.js";

const sorted = () =>
  [...state.system.categories].sort(
    (a, b) => a.position - b.position || a.name.localeCompare(b.name),
  );

const byId = (id) =>
  state.system.categories.find((c) => String(c.id) === String(id));

function setField(id, field, value, merge = true) {
  edit(
    (system) => {
      const category = system.categories.find(
        (c) => String(c.id) === String(id),
      );
      if (category) category[field] = value;
    },
    merge ? { merge: `category-${id}-${field}` } : {},
  );
}

/** Renumber positions in the current order, moving `id` by `offset`. */
function move(id, offset) {
  const order = sorted().map((c) => c.id);
  const index = order.findIndex((c) => String(c) === String(id));
  const target = index + offset;
  if (target < 0 || target >= order.length) return;
  [order[index], order[target]] = [order[target], order[index]];
  edit((system) => {
    order.forEach((categoryId, position) => {
      system.categories.find((c) => c.id === categoryId).position = position;
    });
  });
}

function removeCategory(id, moveTo) {
  edit((system) => {
    for (const poi of system.pois) {
      if (String(poi.category) === String(id)) poi.category = byId(moveTo).id;
    }
    system.categories = system.categories.filter(
      (c) => String(c.id) !== String(id),
    );
  });
}

function renderRow(category, dialog, pendingDelete) {
  const row = element("div", "wf-category-row");
  const color = element("input", "form-control form-control-color");
  color.type = "color";
  color.value = category.color;
  color.title = gettext("Colour");
  color.addEventListener("input", () =>
    setField(category.id, "color", color.value),
  );

  const iconSelect = selectInput(
    PLACE_ICONS.map((name) => [name, iconLabel(name)]),
    category.icon || "location_on",
    (value) => setField(category.id, "icon", value, false),
  );
  iconSelect.title = gettext("Icon");
  const preview = element(
    "span",
    "material-symbols-outlined wf-category-icon",
    category.icon || "location_on",
  );
  preview.style.background = category.color;
  iconSelect.addEventListener(
    "change",
    () => (preview.textContent = iconSelect.value),
  );
  color.addEventListener(
    "input",
    () => (preview.style.background = color.value),
  );

  const name = textInput(
    category.name,
    (value) => setField(category.id, "name", value),
    {
      maxLength: 100,
    },
  );
  name.setAttribute("aria-label", gettext("Name"));
  const duplicate = state.system.categories.some(
    (c) =>
      c !== category &&
      c.name.trim().toLowerCase() === category.name.trim().toLowerCase(),
  );
  if (duplicate) name.classList.add("is-invalid");

  const amenity = checkbox(gettext("Amenity"), category.is_amenity, (checked) =>
    setField(category.id, "is_amenity", checked, false),
  );
  amenity.title = gettext(
    "Shown as a quick button that routes to the nearest one",
  );

  const used = state.system.pois.filter(
    (p) => String(p.category) === String(category.id),
  ).length;
  const count = element(
    "span",
    "small text-muted text-nowrap",
    gettext("%(count)s places").replace("%(count)s", used),
  );

  const controls = element("div", "d-flex gap-1");
  controls.append(
    button("", "arrow_upward", () => {
      move(category.id, -1);
      dialog.refresh();
    }),
    button("", "arrow_downward", () => {
      move(category.id, 1);
      dialog.refresh();
    }),
    button(
      "",
      "delete",
      () => {
        if (!used) {
          removeCategory(category.id, null);
          dialog.refresh();
          return;
        }
        pendingDelete.id = category.id;
        dialog.refresh();
      },
      "btn-outline-danger",
    ),
  );
  row.append(preview, color, iconSelect, name, amenity, count, controls);

  // Names in the other enabled languages.
  const languages = state.system.languages.filter(
    (language) => language !== state.system.default_language,
  );
  if (languages.length) {
    const translations = element("div", "wf-category-translations");
    for (const language of languages) {
      const input = textInput(
        category.translations?.[language]?.name || "",
        (value) =>
          edit(
            (system) => {
              const target = system.categories.find(
                (c) => c.id === category.id,
              );
              target.translations = {
                ...target.translations,
                [language]: { ...target.translations?.[language], name: value },
              };
            },
            { merge: `category-${category.id}-${language}` },
          ),
        { maxLength: 100, placeholder: category.name },
      );
      const label = element("span", "small text-muted", language.toUpperCase());
      translations.append(label, input);
    }
    const wrapper = element("div");
    wrapper.append(row, translations);
    if (pendingDelete.id !== category.id) return wrapper;
  }

  if (pendingDelete.id === category.id) {
    const others = sorted().filter((c) => c.id !== category.id);
    const confirm = element("div", "wf-category-delete");
    confirm.appendChild(
      element("span", "small", gettext("Move its places to:")),
    );
    const target = selectInput(
      others.map((c) => [c.id, c.name]),
      others[0]?.id,
      () => {},
    );
    confirm.append(
      target,
      button(
        gettext("Move and delete"),
        "delete",
        () => {
          removeCategory(category.id, target.value);
          pendingDelete.id = null;
          dialog.refresh();
        },
        "btn-danger",
      ),
      button(gettext("Cancel"), "", () => {
        pendingDelete.id = null;
        dialog.refresh();
      }),
    );
    if (!others.length) {
      confirm.replaceChildren(
        element(
          "span",
          "small text-danger",
          gettext("Add another category first."),
        ),
      );
    }
    const wrapper = element("div");
    wrapper.append(row, confirm);
    return wrapper;
  }
  return row;
}

export function openCategories() {
  const pendingDelete = { id: null };
  openDialog({
    id: "wfCategoriesModal",
    title: gettext("Categories"),
    iconName: "category",
    size: "modal-xl",
    render(body, dialog) {
      body.appendChild(
        element(
          "p",
          "text-muted small",
          gettext(
            "Amenities (toilets, exits, information, ...) are quick buttons on the display that route to the nearest one. Other categories are shown as tiles and in the A–Z list.",
          ),
        ),
      );
      for (const category of sorted()) {
        body.appendChild(renderRow(category, dialog, pendingDelete));
      }
    },
    footer: [
      (dialog) =>
        button(
          gettext("Add category"),
          "add",
          () => {
            edit((system) => {
              system.categories.push({
                id: temporaryId("category"),
                name: gettext("New category"),
                icon: "location_on",
                color: "#486373",
                is_amenity: false,
                position: system.categories.length,
                translations: {},
              });
            });
            dialog.refresh();
          },
          "btn-primary me-auto",
        ),
    ],
  });
}

registerModule({
  init() {
    addMenu({
      label: gettext("Categories"),
      iconName: "category",
      onClick: openCategories,
      order: 10,
    });
  },
});
