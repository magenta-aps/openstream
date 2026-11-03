# Wayfinding – Feature Specification

Status: Draft
Date: 2026-10-21

## 1. Summary

Wayfinding lets a branch upload images of floor plans and turn them into an
interactive map that shows visitors how to get from the screen they are
standing at to a point of interest (POI), such as "Toilet", "McDonald's" or
"Exit".

A **wayfinding system** (e.g. a mall, a town hall, a campus) consists of one or more
**maps**. Each map is a separately uploaded image: one per floor, plus
optionally outdoor maps. On each map the admin places:

- **Walkways** – the routes people can actually walk, drawn as lines.
- **Screens** – markers for the physical screens in the building, each with a
  position and a rotation.
- **POIs** – destinations that visitors can be guided to.
- **Floor connector stops** – places where you can move to another map:
  stairs, elevators, escalators, building exits.

Routes are **never drawn by hand**. The system works out the shortest route
from every screen to every POI in the system, along the drawn walkways and, when
needed, through floor connectors. Drawing effort depends on the size of the
building, not on the number of screens × POIs. Adding a new screen or POI only
means placing a pin.

## 2. Goals and non-goals

### Goals

- Simple to build and simple to use for non-technical admins.
- Works on any uploaded image (PNG, JPEG, SVG, WebP) with no geo-referencing.
- Routes update automatically when walkways, screens, POIs or connectors
  change.
- Routes can span several floors and the outdoor area of a system.
- The map on a physical screen is rotated so that "up" on the map is the
  direction the viewer is facing.
- Built for **touch displays only**. Visitors pick a destination by tapping.
- Clear feedback in the editor on what is and isn't reachable.

### Non-goals (for now)

- Turn-by-turn text instructions on the same floor ("turn left at...").
- Automatic detection of walkways or connectors from the image.
- Automatic alignment of floor images to each other.

## 3. Concepts

| Concept | Description |
|---------|-------------|
| Wayfinding system | A collection of maps that belong together and share one routing graph. Owned by a branch. A single-floor setup is a system with one map. |
| Map | One uploaded image: a floor of a building, or an outdoor area. Has a level (for ordering and direction) and an optional scale. |
| Walkway | A polyline drawn on a map. All walkways on a map make up that map's *walkway network*. |
| Node / Edge | Points and straight segments of the walkway network. Edges are undirected; their length is their weight. |
| Screen marker | A pin that represents a physical screen. Has a position, a rotation and an optional link to a `DisplayWebsite`. |
| POI | A named destination pin with a category, optional logo, description and opening hours. |
| Floor connector (FC) | A named way of moving between maps, e.g. "Elevator A", "Main stairs", "North exit". Has a type and a direction. |
| FC stop | Where a floor connector appears on one map. A connector has one stop per map it serves. **All stops of the same connector are linked to each other.** |
| Connector edge | An invisible, automatically generated edge that joins a screen, POI or FC stop to the nearest point on the walkway network. |
| Route | The computed shortest path from a screen marker to a POI, made of one or more *legs* (one leg per map visited). |

## 4. Coordinates and scale

- All positions are stored as **normalized coordinates** `(x, y)` in the range
  `0.0–1.0`, relative to the map image's width and height. `(0, 0)` is the
  top-left corner. This lets the image render at any size, and keeps the
  drawing aligned if the image is replaced with a different resolution of the
  same plan.
- Distances within a map are computed in **image-aspect-corrected space**
  (`x * width`, `y * height`), so horizontal and vertical lengths are
  comparable on non-square images.
- **Scale:** each map can optionally have a scale, set with a *calibrate* tool
  (draw a line on the map over something of known size and enter its real
  length in metres). The scale converts image distances to metres.
  - Routing across maps adds distances from different images. Without a scale
    these aren't comparable, so routes could favour whichever floor image
    happens to be drawn "smaller".
  - If no map in the system has a scale, all maps are assumed to have the same
    pixels-per-metre. If some maps have a scale and others don't, the editor
    shows a warning on the uncalibrated ones.
- **Walking distance and time** are only shown on the display when the maps
  involved are calibrated. Walking time = walking distance ÷ a fixed walking
  speed (1.2 m/s), rounded up to whole minutes ("< 1 min" below 60 s), plus
  a fixed time per connector use (e.g. 60 s for an elevator, 15 s per level
  for stairs). Uncalibrated systems still route correctly; they just show no
  numbers.
- Rotation is stored in **degrees, clockwise, 0–359**. `0` means "the viewer
  faces the top of the image".
- **Map rotation:** floor images in one system are not guaranteed to face the
  same direction (an outdoor map is often north-up while the building plans
  aren't). Each map has a rotation offset (degrees, clockwise, default 0)
  relative to the system's **reference map** (the first map added; its
  offset is always 0). Screen marker
  rotations are relative to their own map image; the offset is only used
  when showing *another* map than the POV screen's own (§7.2).

## 5. Admin editor

### 5.1 System and maps

- The admin creates a **wayfinding system** with a name. A system is the unit shown in the
  "Wayfinding" branch page.
- Inside the system, the admin adds **maps**. Each map has:
  - Name (e.g. "Ground floor", "Floor 2", "Campus")
  - Image (from the media library, see §8). PNG, JPEG, WebP, SVG or PDF.
    SVGs must have an intrinsic size (`width`/`height` or `viewBox`) so
    normalized coordinates can be resolved. PDFs are converted, see below.
- **PDF floor plans** are converted to images automatically:
  - The admin uploads a PDF and sees page thumbnails. For a single map they
    pick the page; for a multi-page PDF they can choose **"One map per
    page"**, which creates a map for each selected page (named "Page 1",
    "Page 2", … and levels 0, 1, 2, … to be adjusted afterwards).
  - Pages are rendered at high resolution (long edge ~6000–8000 px), not
    at the 72 DPI default. Floor plans are usually vector drawings, so this
    keeps room names readable.
  - This builds on the existing PyMuPDF conversion
    (`convert_pdf_to_png` in `app/utils.py`), extended with page selection
    and a target resolution. The current behaviour for other uploads
    (first page, default resolution) is unchanged.
  - The rendered PNG is stored as a normal `Document` in the media library,
    so it can be reused and replaced like any other map image.
  - Level: an integer used for ordering and for connector direction
    (`0` = ground floor, `-1` = basement, `1` = first floor, ...). Outdoor
    maps normally use the level of the floor they connect to (typically `0`).
  - Kind: `indoor` or `outdoor` (affects icons and labels only)
  - Optional building name, to group floors when a system has several buildings
    (e.g. a campus)
  - Optional scale (§4)
  - Map rotation (§4). Set in the map settings with an **align view**:
    another map of the system (chosen in a dropdown, default the reference
    map) is shown semi-transparent underneath, and the admin rotates the
    image with a handle or types the angle until the two line up. Shift
    snaps to 90° steps, which covers most cases.
- The editor shows a **floor switcher** (tabs or a vertical list sorted by
  building and level). Everything in §5.2–§5.7 is done per map.
- Replacing a map's image keeps all drawn objects (normalized coordinates).
  The editor warns that objects may need adjusting if the new image doesn't
  match the old one, and warns more strongly if the aspect ratio differs,
  since everything will then be stretched.
- Large images: the backend stores a display version of each map image
  (longest edge capped, e.g. 4096 px, WebP) for the player, so kiosk
  hardware doesn't have to decode huge plans. The editor uses the original.

### 5.2 Walkway tool

- **Click** to add vertices, **double-click**, **Enter** or **Esc** to finish
  the polyline. What's drawn stays; each segment is its own undo step.
- **Snapping:** a new vertex within a snap radius (fixed, 12 screen pixels) of
  an existing node snaps onto it. A vertex near an existing edge snaps onto the
  edge and splits it into two edges with a new node in between.
- **Auto-intersections:** when a new segment crosses an existing segment, a
  node is inserted at the crossing and both segments are split. The admin never
  has to "connect" lines manually.
- Holding **Shift** constrains the segment to 0°/45°/90°.
- Vertices can be dragged afterwards. Connected edges follow.
- Selecting a node or edge and pressing **Delete** removes it. Nodes left with
  no edges are removed automatically.
- Walkways are shown as a semi-transparent line in the editor only. On the
  display they are only shown as part of a highlighted route (§7).

### 5.3 Screen tool

- **Click** to place a screen marker. It shows as a pin with a direction arrow
  ("view cone").
- **Rotate tool:** drag the handle on the arrow to set the direction the
  viewer faces when standing in front of the physical screen. Holding
  **Shift** snaps to 15° steps. The exact value can also be typed in the
  properties panel.
- Properties panel:
  - Name (required, unique within the system)
  - Rotation (degrees)
  - Linked display (optional, a `DisplayWebsite` in the same branch)
- A display can be linked to at most one screen marker per system.

### 5.4 POI tool

- **Click** to place a POI. The POI can be placed anywhere, including inside a
  shop away from the walkways.
- Properties panel:
  - Name (required, unique within its map; the same name on different floors
    is allowed, e.g. "Toilet" on every floor)
  - Category (required, from the system's category list, see below)
  - Icon (defaults to the category's icon; can be overridden from the
    built-in set)
  - Logo (optional image from the media library, e.g. a shop's logo; shown in
    lists and on the place card instead of the icon)
  - Short description (optional, ~200 characters)
  - Opening hours (structured, see below)
  - Search keywords (optional, comma separated synonyms, e.g. "WC, restroom,
    lavatory" for a toilet)
  - Entrance direction: every POI pin shows an entrance arrow. It is
    automatic by default (grey, pointing where the POI joins the nearest
    walkway). Dragging the arrow (or typing an angle) makes it manual (pink),
    and the POI joins the walkway it faces (§5.6). "Back to automatic" clears
    it. A click without dragging doesn't change it. Hidden once the POI has
    entrances (below), which replace it.
  - **Outline** (optional): the place's shape, drawn as a polygon ("Draw
    outline": click the corners, click the first corner, double-click or
    Enter to finish, Esc cancels). Corners are selected and dragged with the
    select tool; Delete removes a corner (removing one of the last three
    removes the outline). Clicking inside an outline with the select tool
    selects the place (the smallest outline when they overlap). The display
    highlights the outline when the place is chosen, and tapping inside it
    opens the place.
  - **Entrances** (optional, any number): points where the place opens onto
    a walkway ("Add entrance": clicks near the outline land on it). Each
    entrance joins the walkway network like a pin (§5.6), and routes end at
    the nearest entrance instead of the pin. A shop with doors onto two halls
    is reached from either side. Entrances are moved and deleted like
    corners. Each entrance has its own direction, like the place's
    entrance direction: an arrow that is automatic (pointing where it joins
    the nearest walkway) until dragged or typed, after which the entrance
    joins the walkway it faces (§5.6).
  - **On the display's map**: *Pin with name*, *Name only* or *Nothing*,
    defaulting to the map's setting (map settings → "Places on the
    display's map", default *Pin with name*). *Nothing* suits map images
    that already name every shop; the place is still found by search and
    shows when chosen.
  - Translations tab: name, description, opening hours note and keywords per
    enabled language (§7.7)
- **Bulk editing:** the objects panel (§5.9) has a table view of all POIs
  where name, category and keywords can be edited inline, so admins don't
  have to click each pin.

**Categories** are managed per wayfinding system (a "Categories" dialog in
the editor):

- Name, icon, colour and sort order.
- **Amenity** flag: amenity categories (toilets, exits, info, ATM, first aid,
  parking, ...) are shown as quick buttons on the display and route to the
  **nearest** POI of that category (§7.6). Non-amenity categories (shops,
  food, services, ...) are shown as category tiles and in the directory.
- A new system is created with a default set of categories (Shops, Food &
  drink, Services, Toilets, Exits, Information, Elevators, Parking, First
  aid), which can be renamed, removed or extended.
- Category colours default to the organisation's custom colours where
  possible.
- A category that still has POIs can't be deleted directly; the dialog asks
  which category to move its POIs to first.

**Opening hours** are structured, so the display can show whether a place is
open right now (§7.3) and avoid routing to closed amenities (§7.6).

- **Building hours** are set once per system (top bar → "Opening hours" →
  "Building hours") and are the
  default for every POI. A POI has one of three modes:
  - *Same as building* (default)
  - *Own hours*
  - *Always open* (e.g. exits, information boards) or *No hours* (status
    isn't shown)
- **Weekly schedule** editor: one row per weekday, each with a "Closed"
  toggle and one or more time intervals (e.g. 10:00–14:00 and 15:00–20:00
  for a lunch break). Intervals may cross midnight (22:00–02:00 counts as
  open until 02:00 the next morning). Shortcuts: "Copy Monday to all
  weekdays", "Copy to …" (other POIs, multi-select).
- **Exceptions** override the weekly schedule for specific dates. They are
  always entered manually, since places differ (some shops stay open on
  public holidays, others don't). See *Exceptions manager* below.
- **Note** (optional, translatable free text) for things the schedule can't
  express, e.g. "Kitchen closes 30 min before".
- Times are interpreted in the system's **timezone** (IANA, defaults to the
  server timezone `Europe/Copenhagen`, same convention as scheduled
  content).
- Bulk table view (§5.9) has an "Opening hours" column showing a summary
  ("Building hours", "Own hours", "Always open") and allows setting the mode
  for several POIs at once.

**Exceptions manager**

An exception is a single object that is **applied to a selection of
places**, so a closing day is entered once and not per POI.

- Each exception has:
  - Date or date range (from–to, inclusive)
  - Type: *Closed* or *Special hours* (one or more intervals, applied to
    every day in the range)
  - Label (optional, translatable), e.g. "Christmas Day", "Inventory day"
  - **Applies to**:
    - *Everything that follows building hours* (checkbox), and/or
    - a list of specific POIs
- **Exceptions dialog** (opened from the top bar, "Opening hours" →
  "Exceptions"):

  ```
  ┌─ Exceptions ───────────────────────────────────────────────────────────┐
  │ [+ New exception]                        Show: (●) Upcoming ( ) Past   │
  │                                                                        │
  │ 24 Dec 2026        Christmas Eve   10:00–14:00   Building + 3 places ⋯ │
  │ 25–26 Dec 2026     Christmas       Closed        Building + 18 places ⋯│
  │ 31 Dec 2026        New Year's Eve  10:00–15:00   12 places           ⋯ │
  └────────────────────────────────────────────────────────────────────────┘
  ```

  Row menu (⋯): edit, duplicate (e.g. for next year: copies everything and
  moves the dates forward one year), delete. Past exceptions are kept but
  hidden by default.

- **Editing an exception**, with a place picker:

  ```
  ┌─ Christmas ────────────────────────────────────────────────────────────┐
  │ Dates  [25 Dec 2026] – [26 Dec 2026]    Type (●) Closed ( ) Special    │
  │ Label  [Christmas            ]  (Translations ›)                       │
  │                                                                        │
  │ Applies to                                                             │
  │ [✓] Everything that follows building hours (14 places)                 │
  │                                                                        │
  │ 🔍 [filter…]   Category [All ▾]   Floor [All ▾]   [Select all shown]   │
  │ ▾ Food & drink                                   [select all]          │
  │   [✓] McDonald's        Floor 1   Own hours                            │
  │   [ ] Starbucks         Floor 0   Own hours      ⚠ also in "Xmas Eve"  │
  │ ▾ Shops                                          [select all]          │
  │   [—] H&M               Floor 1   Building hours (included above)      │
  │   ...                                                                  │
  │                                                [Cancel]  [Save]        │
  └────────────────────────────────────────────────────────────────────────┘
  ```

  - POIs that follow building hours are shown as included when the
    building checkbox is on (they can't be selected twice).
  - POIs with *Always open* or *No hours* are not listed.
  - "Select all" per category and for the filtered list, so e.g. "all
    shops on floor 1" takes two clicks.
- **Other entry points to the same objects:**
  - Bulk table view (§5.9): select several POIs → "Add exception…" opens
    the editor with those POIs preselected.
  - POI properties → Opening hours shows the exceptions that apply to that
    POI (directly or via building hours), with "Add exception" (creates one
    applying to that POI only) and "Remove this place" per exception.
- **Precedence**, when several exceptions cover the same date for a POI:
  1. An exception that lists the POI directly beats one that applies via
     building hours. This makes "Building closed, but McDonald's open
     10–16" possible.
  2. Two direct exceptions on the same POI and date are not allowed; the
     editor marks the conflict (⚠ in the picker) and saving the exception is
     blocked until it's resolved.

### 5.5 Floor connector tool

Floor connectors are managed in two places: a **connector list** for the whole
system, and **stops** placed on each map.

**Creating a connector (system level):**

- Name (required, unique within the system), e.g. "Elevator A", "Stairs north".
- Type, which sets the icon and default behaviour:

  | Type | Default direction | Step-free | Default transfer cost |
  |------|-------------------|-----------|-----------------------|
  | Elevator | Both | Yes | 30 m + 5 m per level |
  | Stairs | Both | No | 15 m per level |
  | Escalator | Up *or* down (must be chosen) | No | 8 m per level |
  | Ramp | Both | Yes | 10 m per level |
  | Exit / entrance | Both | Yes | 5 m |

  Transfer costs are expressed as "equivalent walking metres". They make the
  router prefer a slightly longer walk on the same floor over taking an
  elevator, and the elevator over many flights of stairs (with the defaults,
  stairs and elevator break even at three levels).

- **Cost fields** (base cost, cost per level) and the step-free flag are
  shown in the connector form, **prefilled with the type's defaults**. The
  admin can edit them for an individual connector when needed (e.g. a very
  slow elevator). A "Reset to defaults" link restores the type values.
  Changing the type of a connector updates fields that still have their
  default values; edited values are kept.

- Direction: `both`, `up_only` or `down_only`. "Up" means from a lower level
  to a higher level (§5.1). `up_only`/`down_only` is mainly for escalators;
  an up and a down escalator next to each other are two separate connectors.

**Placing stops (map level):**

- With the FC tool active on a map, the admin picks a connector from the list
  (or creates a new one inline) and clicks to place its stop on the current
  map.
- A connector has **at most one stop per map**. Placing it again moves the
  existing stop.
- **A connector only links the maps where it has a stop.** An elevator that
  serves floors 0, 1 and 3 gets stops on those three maps only; there is
  nothing to configure for floor 2.
- All stops of the same connector are linked to each other (subject to
  direction). The admin never links stops pairwise.
- Helpers:
  - When a connector is selected, the editor shows which maps it already has
    a stop on, as a checklist in the connector panel. Clicking an unchecked
    map jumps there with the FC tool ready.
  - "Place at same position as on <other map>": a shortcut for buildings
    whose floor images are aligned. The stop is placed at the same normalized
    coordinates and can be adjusted afterwards.

**Exits and outdoor maps:**

- An exit is a connector of type *Exit / entrance* with a stop on the indoor
  map (at the door) and a stop on the outdoor map (at the building entrance).
- A campus is a system with an outdoor map and several buildings. Each building
  entrance is an exit connector between that building's ground floor and the
  campus map. Routes between buildings then go out through one building's
  exit, across the campus map, and into the other building.

### 5.6 Automatic connector edges

- Every screen marker, POI and FC stop is joined to its map's walkway network
  at the **closest point on any walkway edge** (perpendicular projection,
  clamped to the segment). If that point is in the middle of an edge, the edge
  is split there at compute time; the stored walkway is not modified.
- These edges are shown as thin dashed lines in the editor so the admin can
  see where each pin joins the network.
- **Max connector length:** if the nearest walkway is further than a fixed
  threshold (15% of the image diagonal), the pin is treated as *not connected* and
  flagged (§5.7).
- **Entrance direction (POIs):** the closest walkway isn't always the one a
  place opens onto. A shop between a narrow back path and a wide hall (whose
  walkway runs down the middle, further away) would otherwise get routes to
  its back. A POI can therefore have an entrance direction (degrees clockwise
  relative to the image, like a screen's direction). The POI then joins the
  network where a ray in that direction first hits a walkway edge, within the
  max connector length. If the ray hits nothing, the POI falls back to the
  nearest walkway and gets a warning (§5.7). Without a direction, the POI
  joins the nearest walkway as above.

### 5.7 Validation

Validation runs live while editing, across the whole system, and shows its
results on the canvas and in a side panel:

| Check | Display |
|-------|---------|
| POI reachable from all screens | POI pin is green |
| POI unreachable from one or more screens | POI pin is red; panel lists which screens can't reach it |
| Screen, POI or FC stop not connected (no walkway within max connector length) | Pin is red with a "not connected" badge |
| Walkway network on a map has multiple disconnected parts | Each part is tinted a different colour; warning in panel (often fine if the parts are joined via connectors) |
| Connector with fewer than two stops | Warning: "Elevator A has a stop on one map only and connects nothing" |
| Escalator with direction `both` | Warning: escalators are normally one-way |
| Map that can't be reached from any other map | Warning on that map's tab |
| Some maps have a scale and others don't | Warning on the uncalibrated maps |
| POI whose entrance direction faces no walkway | Warning: it falls back to the nearest walkway (§5.6) |
| Screen marker without linked display | Info hint (not an error) |

Saving is always allowed. Validation is guidance, not a blocker. Unreachable
POIs are hidden on the display for the screens that can't reach them.

### 5.8 Preview

- **Preview mode:** the admin clicks a screen marker (on any map) and then a
  POI (on any map), and the route is shown leg by leg, exactly as on the
  display (§7.4).
- **"View as screen"** renders the system exactly as the chosen screen will show
  it, including rotation (§7.2), so the admin can check the orientation before
  going live. It opens the real display UI (§7) in a dialog at a chosen
  resolution (landscape or portrait preset), and can be used with the mouse
  as if it were the touch screen.

### 5.9 Editor layout and UX

The editor is a full-screen page in the admin (Bootstrap 5, like the rest of
the admin) and follows the familiar layout of drawing tools: tools on the
left, canvas in the middle, properties on the right.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ← Wayfinding  Mall – main building   ● Unsaved   ↶ ↷   [Preview] [Save]      │
├────┬───────────────────────────────────────────────────────┬─────────────────┤
│ ▢  │                                                       │ PROPERTIES      │
│ ⤡  │                                                       │                 │
│ ╱  │                                                       │ POI             │
│ ▣  │               ( map image + overlays )                │ Name  [McDon..] │
│ ◉  │                                                       │ Cat.  [Food ▾]  │
│ ⇅  │                                                       │ Logo  [Choose]  │
│ 📏 │                                                       │ ...             │
│    │                                          ┌──────┐     ├─────────────────┤
│    │                                          │ + ─  │     │ OBJECTS │ ISSUES│
│    │                                          │  ⌖   │     │ 🔍 filter       │
│    │                                          └──────┘     │ ▸ Screens (5)   │
├────┴────────────────────┬──────────────────────────────────┤ ▸ POIs (25)     │
│ Floors:  [B] [0] [1] [2] [+]       Map opacity ──●──       │ ▸ Connectors (4)│
└─────────────────────────┴──────────────────────────────────┴─────────────────┘
```

**Top bar**

- Back link to `manage-wayfinding-systems`, system name (editable inline).
- Save status: "Saved", "● Unsaved changes", "Saving…". Leaving the page
  with unsaved changes asks for confirmation.
- **Undo / redo** for every edit (Ctrl+Z / Ctrl+Shift+Z). This is essential
  for drawing tools.
- Menus: **Categories** (§5.4), **Opening hours** (building hours and
  exceptions, §5.4), **Languages** (§7.7) and **Display settings** (§7.3).
- **Preview** (§5.8) and **Save**. Saving recomputes routes (§6.5) and then
  shows the validation result.
- Opening hour exceptions are saved directly from their dialog (see API,
  §9) and are not part of the editor's undo history or Save.
- Saving is explicit, not autosave. Simultaneous editing by several users is
  not supported; if the system was saved by someone else since it was
  opened, saving shows a conflict warning instead of overwriting.

**Tool rail (left)**, with tooltips and keyboard shortcuts:

| Tool | Key | Purpose |
|------|-----|---------|
| Select / move | `V` | Select, drag and delete objects |
| Pan | `H` (or hold `Space`) | Move the canvas |
| Walkway | `W` | Draw walkways (§5.2) |
| Screen | `S` | Place screen markers (§5.3) |
| POI | `P` | Place POIs (§5.4) |
| Floor connector | `C` | Place connector stops (§5.5) |
| Calibrate | `K` | Set the map scale (§4) |

The active tool shows a one-line hint at the bottom of the canvas, e.g.
"Click to add points. Double-click to finish. Shift for straight lines."

**Canvas**

- Mouse wheel / pinch zooms around the cursor; zoom controls and
  "fit to screen" in the corner.
- **Map opacity** slider, to fade the image when the drawn layer is hard to
  see.
- **Layer toggles** (walkways, screens, POIs, connectors, labels) to reduce
  clutter.
- Visual language in the editor:

  | Object | Look |
  |--------|------|
  | Walkway | Thick (~6 px) semi-transparent line in the editor accent colour; nodes appear as small circles on hover and when selected |
  | Intersection created automatically | Brief highlight pulse when created, so the admin sees the network was joined |
  | Screen marker | Dark pin with a direction cone showing its rotation, labelled with its name |
  | POI | Round pin with the category icon in the category colour, labelled with its name |
  | FC stop | Rounded square with the connector type icon |
  | Automatic connector edge | Thin dashed grey line |
  | Validation problem | Red outline and badge on the object |

- Labels hide automatically when zoomed out far enough that they'd overlap.

**Right panel**

- **Properties** of the selected object (§5.3–§5.5). Multi-select (Shift+click
  or drag a box) allows moving or deleting several objects at once and
  changing the category of several POIs.
- **Objects** tab: searchable tree of screens, POIs (grouped by category) and
  connectors on all floors. Clicking an item switches floor, centres and
  selects it. A table view allows bulk editing (§5.4).
- **Issues** tab: the validation list from §5.7 with a count badge on the
  tab. Clicking an issue jumps to the object.

**Floor bar (bottom)**

- One button per map, ordered by building and level, plus "+" to add a map.
  A floor button shows a red dot if it has validation problems.
- Right-click / long-press on a floor: rename, replace image, set level,
  delete.

**Getting started**

A new, empty system shows a short checklist in place of the properties
panel, which ticks off automatically:

1. Upload a floor plan
2. Draw the walkways
3. Place your screens and set their direction
4. Add places (POIs)
5. Preview a route

Each step has a one-sentence explanation and a "Show me" link that selects
the matching tool.

**`manage-wayfinding-systems` page**

Follows `manage-content`: a list (table or cards) of systems with a thumbnail
of the first map, number of floors, screens and POIs, a status badge (OK /
number of issues), last modified, and actions (edit, duplicate, delete).
Duplicating copies everything except the display links of screen markers
(a display can only have one POV per system, and the copy is usually for a
different setup).
Delete is blocked while the system is in use (§8.2) and shows where it's
used.

## 6. Routing

### 6.1 Graph

One routing graph per **system**, built from:

1. All walkway nodes and edges of all maps. Edge weight = length in metres
   (using the map's scale, or the shared default scale, §4).
2. A virtual node for each screen marker, POI and FC stop, joined to its map's
   network with a connector edge (§5.6). A POI with entrances (§5.4) gets a
   node per entrance instead, and its route ends at whichever entrance is
   cheapest to reach (the first listed on a tie).
3. **Transfer edges** between the stops of each floor connector: for every
   pair of stops `(a, b)` of the same connector, an edge `a → b` is added if
   the connector's direction allows going from `level(a)` to `level(b)`.
   Weight = the connector's transfer cost (§5.5), using the level difference
   `|level(a) − level(b)|` for "per level" costs.

Transfer edges are directed. Walkway and connector edges are undirected
(modelled as two directed edges).

### 6.2 Algorithm

- Shortest path by **Dijkstra** from each screen marker (one run per screen
  covers all POIs on all maps). System graphs are small (at most a few thousand
  nodes), so performance isn't a concern.
- The resulting path is split into **legs** wherever it follows a transfer
  edge. Each leg holds the map ID and the ordered list of normalized points on
  that map. Each transition between legs holds the connector used and the
  target map.
- Consecutive collinear points within a leg are merged.
- If the path goes through a stop of the same connector twice in a row (e.g.
  elevator 0 → 1 → 3), it's collapsed into one transition (0 → 3). This can't
  happen with the direct links from §6.1 anyway, but the rule keeps
  instructions clean if costs are ever edited.

### 6.3 Distance-aware connector choice

The router always minimises the **total** cost of the trip: walking to the
connector, the connector's transfer cost, and walking from it on the target
map. The connector is never chosen by type alone. Example, going up one
floor with the default costs:

| Option | Walk to connector | Transfer | Total (excl. walk on target floor) |
|--------|-------------------|----------|------------------------------------|
| Stairs at the far end | 80 m | 15 m | 95 m |
| Elevator right in front | 5 m | 35 m | **40 m** |

The elevator is chosen. Transfer costs only decide the outcome when the
walking distances are similar, so the defaults in §5.5 must be tuned so the
results feel natural.

### 6.4 Route options per connector type

When a route changes map, the visitor can choose how to change floors (§7.4).
For this, the backend computes several **route options** per
(screen, POI) pair:

- **Default:** the cheapest route overall, with no restriction. It may mix
  connector types (e.g. stairs to floor 1, then an elevator to floor 4).
- **One option per connector type** (`elevator`, `stairs`, `escalator`): the
  cheapest route that only uses transfer edges of that type to change
  floors. *Exit / entrance* and *Ramp* connectors are **neutral**: they're
  allowed in every option, since nobody needs to avoid them.

Rules:

- Options that produce **no route** (e.g. no escalators lead to the target
  floor) are left out.
- Options whose route is **identical** to another option are merged. In
  practice the default is usually identical to one of the per-type options;
  it's then shown as that type, marked as default.
- If the default route mixes types, it's labelled with all of its types
  (e.g. stairs + elevator icons).
- Each option stores its **cost** (what the router minimised, including
  transfer costs) and its **walking distance** (walkway metres only), plus
  the number of connector uses, so the display can show walking time when
  calibrated (§4).
- Routes that stay on one map have only the default option.

Computation: one constrained Dijkstra run per screen per connector type,
where transfer edges of other non-neutral types are skipped. That's at most
four runs per screen on a small graph, and it's done at save time.

**Step-free routing:** the *Elevator* option is also the step-free option for
floor changes, since elevators, ramps and exits are the step-free connector
types (§5.5). Later, walkway edges can get an `accessible` flag (e.g. to avoid
a few steps in a corridor), which the elevator option then also respects.

### 6.5 When routes are computed

- **On save** of the system (or of any map in it), the backend rebuilds the system
  graph and computes every screen → POI route. The result is stored as a
  precomputed route table.
- The editor runs the same algorithm client-side for live validation and
  preview. The backend computation is the source of truth.
- The display never computes routes. It only fetches the routes for its own
  screen marker.

## 7. Display (player)

### 7.1 Which screen am I?

The player needs to know which screen marker is its point of view (POV).

- The POV is stored as the link between a screen marker and a
  `DisplayWebsite` (`WayfindingScreen.display`). It's set per display, either
  in the display group UI (§8.3) or in the editor's screen properties (§5.3).
  Both edit the same field.
- The POV is **not** stored in the slideshow or the slide data. The same
  slideshow can run on many displays, and each display gets its own POV
  without duplicating slideshows or creating extra display groups.
- At runtime the player already knows its display: the player URL carries
  `displayWebsiteId`. The wayfinding view calls the player API with the
  system ID and the display ID, and the backend resolves which screen marker
  is linked to that display.
- If the display has no linked screen marker in that system, the system is
  shown on its lowest indoor level (or the first map) without rotation and
  without a "You are here" marker. POIs are listed with their floor, but no
  routes are drawn. The display group UI flags these displays (§8.3).
- Preview in the content engine (where there is no real display) lets the
  editor pick a screen marker to preview from. This choice isn't saved.

### 7.2 Rotation

- The map is rotated by **−rotation** of the POV screen marker, around the
  screen marker's position, so the direction the viewer faces points up on the
  screen.
- After rotation, the map is scaled and panned so that the relevant area
  fills the viewport, with the "You are here" marker kept visible.
- Icons and labels are **counter-rotated** so they stay upright.
- **Other maps** (other floors, outdoor) are rotated by
  `−(POV rotation) − (POV map rotation) + (other map rotation)`, using the
  map rotation offsets (§4), so that the real-world direction the viewer
  faces points up on every floor, even when the floor images are drawn in
  different directions.
- If the rotation doesn't match reality on site, the admin adjusts the screen
  marker's rotation in the editor (§5.3). The display picks up the change on
  its next content refresh, like any other content change.

### 7.3 Screen layout

The screen is split into a **map area** and a **panel**. The panel position
depends on the orientation of the area the wayfinding view is rendered in:
the whole display when assigned directly (§8.1), or the element's own box
when embedded in a slide (§8.2). Wider than tall → landscape layout,
otherwise portrait. Appearance settings (title, logo, panel side, map
dimming, colours, font, default language) are edited in a **Display
settings** dialog in the editor, with a live preview.

**Landscape** (panel on the side, ~30–35% width; left or right, configurable
per system, default left):

```
┌───────────────────────┬──────────────────────────────────────────────────┐
│ [logo]   Find your way│                                       ┌───┐      │
│ ┌───────────────────┐ │                                       │ 2 │      │
│ │ 🔍 Search places… │ │                                       │ 1 │      │
│ └───────────────────┘ │                                       │▶0◀│      │
│  🚻   🚪   🛗   ℹ️    │                ( map )                │ B │      │
│ WC  Exit Lift  Info   │                                       └───┘      │
│ ┌──────┐ ┌──────┐     │               ◉ You are here                     │
│ │ 🛍   │ │ 🍔   │     │                                                  │
│ │Shops │ │ Food │     │                                       ┌───┐      │
│ └──────┘ └──────┘     │                                       │ + │      │
│ ┌──────┐ ┌──────┐     │                                       │ − │      │
│ │ 🏥   │ │ 🅿   │     │                                       │ ⌖ │      │
│ │Serv. │ │Park. │     │                                       └───┘      │
│ └──────┘ └──────┘     │                                                  │
│   A–Z directory  ›    │                                                  │
│ [⌂ Home]      [♿] [DA]│                                                  │
└───────────────────────┴──────────────────────────────────────────────────┘
```

**Portrait** (map on top ~60%, panel at the bottom, within easy reach):

```
┌──────────────────────────────┐
│ [logo]         Find your way │
│                        ┌───┐ │
│                        │ 1 │ │
│         ( map )        │▶0◀│ │
│                        └───┘ │
│        ◉ You are here  ┌───┐ │
│                        │+ −│ │
│                        │ ⌖ │ │
├──────────────────────────────┤
│ 🔍 Search places…            │
│  🚻 WC  🚪 Exit  🛗 Lift  ℹ️ │
│ [Shops] [Food] [Services] …  │
│ A–Z directory ›              │
│ [⌂ Home]          [♿] [DA]  │
└──────────────────────────────┘
```

**Map area**

- The map the POV screen is on, rotated (§7.2), slightly dimmed/desaturated
  (configurable) so that pins, labels and the route stand out against
  arbitrary uploaded images.
- **"You are here"**: a pulsing dot in the primary colour with a direction
  cone pointing up (the way the viewer faces), and a label "You are here".
- POI pins in their category colour with icon, a name only, or nothing,
  per the place's marker (§5.4). Names are outlined text (no box), so the
  floor plan shows around them. Labels are placed most important first:
  the chosen place and "You are here" (always shown), then names shown
  instead of a pin, then places with an outline (biggest first), then the
  rest. Each label takes the first free side of its pin (below, right,
  left, above) where it covers no other label or pin, and hides when no
  side is free, so zooming in shows more names (amenities show icons
  only).
- Places with an outline: the chosen place's outline is highlighted, and
  tapping inside any outline opens that place.
- FC stops shown with their type icon.
- **Floor selector**: vertical stack of floor buttons on the map edge, like
  elevator buttons. The current floor is highlighted, and the viewer's own
  floor carries a small "you are here" dot. Tapping a floor shows that map
  (rotated the same way, §7.2). Hidden when the system has one map.
- **Map controls**: zoom +/−, and ⌖ "re-centre on me".

**Panel**

- Header: organisation/branch logo (optional, set per system) and a title
  ("Find your way", editable per system).
- **Search field** (§7.6).
- **Amenity buttons**: one large icon button per amenity category present in
  the system (max ~6, in category sort order). Tapping one routes to the
  **nearest** POI of that category (§7.6).
- **Category buttons**: one per non-amenity category, continuing the same
  grid as the amenity buttons and looking the same (icon with the name
  below, two lines at most). Below the grid, every POI in these
  categories is listed from the start, so visitors see places without
  tapping anything. Tapping a category narrows the list to it (the button
  is ringed); tapping it again shows everything again. The button grid
  shows at most two rows, with a peek at the third fading out; the rest
  scrolls inside the grid, so the list stays in view however many
  categories there are. The place list scrolls on its own too, between the
  buttons and the A–Z link, so the search field and buttons never scroll
  away.
- **A–Z directory**: all reachable POIs alphabetically, with a letter index
  for quick scrolling.
- Footer: **Home** (reset to idle state), **accessibility mode** (♿, §7.7)
  and **language** switch (§7.7).
- Lists show: logo or icon, name, floor (e.g. "Floor 1"), and walking time
  from this screen when calibrated (§4). Only POIs reachable from this
  screen are shown.

**Place card**

Tapping a POI (in a list or on the map) opens a place card in the panel
(the map pans to show the POI):

```
┌───────────────────────┐
│ ← Back                │
│ [logo]  McDonald's    │
│ Food & drink · Floor 1│
│ ● Open · closes 22:00 │
│ Opening hours ›       │
│ Burgers, fries and …  │
│ 🚶 3 min · 220 m      │
│ ┌───────────────────┐ │
│ │  ➜  Show route    │ │
│ └───────────────────┘ │
└───────────────────────┘
```

**Opening status** (on the place card, and as a small badge in lists and
search results):

| Status | Shown as |
|--------|----------|
| Open | ● green "Open · closes 22:00" |
| Closes within 30 min | ● amber "Closes soon · 21:45" |
| Closed, opens later today or another day | ● grey/red "Closed · opens 10:00" / "Closed · opens Monday 10:00" |
| Closed today by an exception | "Closed today · Christmas Day" |
| Always open | "Always open" |
| No hours | nothing |

- "Opening hours ›" expands the full week (today highlighted) plus upcoming
  exceptions within the next 14 days, and the note.
- Day names and time formats follow the selected display language.
- Status is computed on the display from the schedule, the system timezone
  and the display clock, and refreshes every minute. No server round trip is
  needed.
- Closed places are **not hidden**. They stay in lists and search (people
  still look for them), but sort after open places with equal relevance.
- Showing a route to a closed place is allowed; the route view shows the
  closed status prominently.

Tapping **Show route** draws the route (§7.4). Selecting an amenity button
or a search result with a single obvious match goes straight to the route.

### 7.4 Multi-floor routes

When a POI is selected, its route is shown leg by leg:

1. **Leg on the current map:** highlighted path from "You are here" to the
   first FC stop (or straight to the POI if it's on the same map), with an
   animated dash showing the walking direction.
2. **Transition card** at the FC stop: icon + instruction, e.g.
   "Take **Elevator A** to **Floor 3**", "Take the **stairs** down to
   **Basement**", "Go out through **North exit**".
3. **Next leg:** the target map, with the path from the arriving FC stop to
   the next stop or to the POI.

Presentation:

- **Step-through** (default): one leg at a time, auto-advancing every few
  seconds, with a step indicator ("1 / 3"). Viewers can also tap
  next/previous.
- **Overview strip:** a small row of thumbnails at the bottom with all legs,
  the current one highlighted, so viewers see the whole journey at a glance.

**Connector choice:**

- When the route changes map and more than one route option exists (§6.4),
  a row of **option buttons** is shown with the route: one icon per option
  (elevator, stairs, escalator), each with its walking time when calibrated
  (§4), e.g. "Elevator · 2 min", "Stairs · 1 min".
- The **default** (cheapest) option is preselected and visually marked. If
  the default mixes types, its button shows all of its icons.
- Tapping another option switches the displayed route immediately and
  restarts the step-through from leg 1.
- The choice resets to the default together with the POI selection after the
  idle timeout (§7.5).

### 7.5 Interaction

Wayfinding is **touch-only**: it's only used on touch displays, and there is
no non-interactive mode.

- **Idle state:** the map the POV screen is on, centred on "You are here",
  with the panel in its start view (search, amenities, categories). The
  zoom depends on how close the pins are, not on the map's size: it zooms
  in until the pins nearest "You are here" are a readable distance apart
  on screen (within the zoom limits), so a big mall isn't shown whole with
  its pins piled up; the panel finds the rest. A subtle
  **attract prompt** ("Touch to find your way" with a hand icon) pulses over
  the map until someone touches the screen. The first touch removes it and
  also acts on what it touched, so tapping a place straight away shows its
  route.
- Tapping a POI on the map or in a list (search results, categories, A–Z)
  shows its route straight away (§7.4), with its opening status and opening
  hours, also when the POI is on another floor. A list row for same-named
  POIs routes to the nearest one and lists the others under "Other
  locations". When there is no route from this screen, the place card is
  shown instead.
- Viewers can pan and zoom the map with the usual gestures (drag, pinch).
  The map stays rotated to the POV (§7.2); free rotation by gesture is
  disabled.
- After an **idle timeout** (configurable per system in Display settings,
  15–120 s, default 30 s), the display resets to
  the idle state: POI selection, connector choice, pan and zoom are all
  cleared.
- Touch targets (POI pins, list items, option buttons, next/previous) are at
  least ~48 px, so they can be hit reliably on large public screens.
- Every tap gives immediate visual feedback (pressed state), since kiosk
  touch panels can feel laggy.
- No hover states, long-press or double-tap actions; everything is a single
  tap or a pan/pinch on the map.

### 7.6 Search and finding places

- Tapping the search field opens an **on-screen keyboard** in the panel (or
  across the bottom on portrait). Kiosks have no physical keyboard. The
  layout matches the display language (Danish layout with Æ Ø Å).
- **Results as you type**, after the first character. Matching covers POI
  names, category names and search keywords (§5.4), and is case- and
  accent-insensitive with prefix and simple fuzzy matching ("mcdonalds",
  "mc d", "toilet" → "WC").
- Results show logo/icon, name, category, floor and walking time, sorted by
  match quality and then by distance.
- No results: "No places found for “…”" with the category tiles shown below
  as a fallback.
- **Nearest**: amenity buttons, and search results that match an amenity
  category (e.g. "toilet"), route to the POI of that category with the
  lowest route cost from this screen (default option, §6.4; the elevator
  option in accessibility mode, §7.7)
  **among those currently open**. Only if all are closed does it fall back
  to the nearest one, showing its closed status. The
  route view shows "Nearest toilet" and lists other toilets below as
  alternatives.
- POIs with the same name on several floors (e.g. "Toilet") appear once in
  the directory and search, as "Toilet · 3 locations", and route to the
  nearest one.

### 7.7 Visual style, accessibility and language

**Theming**

- Colours and fonts come from the organisation's existing **custom colours**
  and **custom fonts**. The system's settings pick which to use (with
  sensible defaults by colour type):
  - Primary: "You are here", route line, primary buttons
  - Accent: selected POI, highlights
  - Background / text: panel
  - Font: panel and labels
- Category colours (§5.4) are used for pins and tiles.
- A neutral built-in theme is used when the organisation has no custom
  colours.
- Contrast between text and background must meet WCAG AA (4.5:1). The
  system settings warn if the chosen colours don't.

**Style**

- Clean and flat: large type (body ≥ 20 px at 1080p, scaled by viewport),
  generous spacing, rounded cards, consistent icon set (one icon library for
  editor and display).
- The **route line** is thick (≈ 8–12 px at 1080p), in the primary colour
  with a white outline so it's visible on any map image, with animated
  dashes or chevrons in the walking direction. Start = "You are here" dot,
  end = destination pin enlarged with a label.
- Motion is short and purposeful (≤ 300 ms transitions; the map animates
  pan/zoom to fit the route). No decorative animation besides the attract
  prompt and the route direction.

**Accessibility**

- **Accessibility mode** button (♿): moves all interactive controls
  (panel, keyboard, floor selector, map controls) into the lower part of the
  screen, within reach from a wheelchair, and preselects the *Elevator*
  route option (§6.4) for routes that change floor, including for
  "nearest" (§7.6). Resets with the idle timeout.
- Information is never conveyed by colour alone: categories have icons,
  issues have labels.
- Text sizes and contrast as above.

**Language**

A language on the display consists of three parts that must all exist for
the language to work:

1. **UI strings** of the display (buttons, labels, instructions such as
   "Take Elevator A to Floor 3"), ~50–60 strings.
2. **On-screen keyboard layout** (§7.6), e.g. Æ Ø Å for Danish, Ä Ö Ü ß for
   German.
3. **Search normalisation** (accent folding, fuzzy matching).

Therefore:

- **Supported languages are a fixed list**, defined by us, not by admins.
  Adding a language to the list is a data task, not a code change: UI string
  translations through the normal translation flow plus a keyboard layout
  file. v1 ships with **Danish and English**. Further languages are added
  **on demand**, when a customer needs one, and then become available to
  every system. Likely early requests are Ukrainian (non-Latin script, left
  to right) and Arabic (right to left, needs a mirrored layout); German is
  the cheapest addition.
- Right-to-left languages and non-Latin scripts are out of scope until
  needed; they also require a mirrored layout and other keyboards.
- **Per system**, the admin chooses which supported languages are enabled
  and which one is the **default** (Display settings, §7.3).
- **Content translations** (POI name, description, opening hours note, keywords,
  and category names) are optional per enabled language:
  - The default language is required and stored in the normal fields.
  - Other languages are entered in a **Translations** tab in the POI and
    category properties, one section per enabled language.
  - A missing translation falls back to the default language, field by
    field. A partly translated system always works.
  - The editor shows completeness per language ("English: 18 / 25 places")
    in the Issues tab as an info hint, not an error.
- **Language switch** in the panel footer, shown only when more than one
  language is enabled. Languages are listed by their own name ("Dansk",
  "English", "Deutsch"), not by flags. The choice applies to the current
  visitor and resets to the default language with the idle timeout.
- **Search** (§7.6) matches the selected language and the default language,
  so names that are only entered once are always found.
- **Later, if needed:** organisations could supply UI strings themselves for
  a Latin-script language we don't support (prefilled from English, with a
  completeness check). Not planned until a customer asks for it.

### 7.8 Updates, offline behaviour and performance

- **Live updates:** saving a system (or an exception, or a POV change)
  triggers a refresh through the existing polling server (`trigger-refresh`)
  for the affected display groups. The wayfinding view fetches the new
  player payload, but **applies it only when it's in the idle state**, so a
  visitor is never interrupted mid-route. If it isn't idle, the update is
  applied at the next idle timeout. The same applies to scheduled overrides
  starting (§8.1). Emergency slideshows are the exception and take over
  immediately.
- **Offline:** the view keeps the last player payload and map images in the
  browser cache. If the network drops or the backend is unreachable, the
  kiosk keeps working with the last known data. Opening status keeps
  updating, since it's computed locally (§7.3).
- **Clock:** opening status depends on the display's clock and the system
  timezone. Daylight saving changes are handled by computing in the system
  timezone, not the device's local time.
- **Performance targets** on typical kiosk hardware (low-end Android/Chrome
  or mini PC): first render < 2 s from cached data, tap feedback < 100 ms,
  route animation at 60 fps. Map rendering uses the downscaled display
  image (§5.1); pins, labels and routes are drawn as an SVG or canvas
  overlay.

## 8. Integration with existing OpenStream concepts

| Area | Integration |
|------|-------------|
| Permissions | Same as slideshows and display groups: every endpoint uses the existing branch access check (`handle_branch_request` / `user_can_access_branch`), so super, org, suborg and branch admins and employees of the branch can do everything in wayfinding: create, edit and delete systems, maintain opening hours and exceptions, and assign POVs. Placing a *screen marker* on a map is not the same as adding a physical screen; physical screens are still only added by devices registering with a branch API key, which only org/suborg admins can manage. The player endpoint uses player authentication (§9). |
| Ownership | `WayfindingSystem` belongs to a `Branch`, like other content. Systems are **branch-only**: they describe a physical place, and their linked displays must be in the same branch. They are not shared across a sub-organisation; floor plan images can still come from the sub-organisation's shared media library. |
| Map images | Stored as `Document`s in the branch's media library. |
| Screens | `WayfindingScreen.display` is an optional FK to `DisplayWebsite` in the same branch. |
| Admin UI | A new branch page, **"Wayfinding"** (`manage-wayfinding-systems`), similar to `manage-content`: lists wayfinding systems with create/edit/delete/duplicate. Edit opens the editor from §5. Wayfinding is a separate system from slideshows. |
| Showing on displays | Two ways: assigned **directly to a display group** (§8.1), or **embedded in a slideshow or interactive slideshow** via a wayfinding element (§8.2). |
| POV per display | Set in the display group UI in `manage-displays` (§8.3). |
| Translations | All new UI strings go through the normal frontend translation flow (Danish). |

### 8.1 Direct assignment to a display group

- A wayfinding system can be chosen as a display group's content, next to the
  existing slideshow and playlist options. The display then runs the
  wayfinding view full screen, with no slideshow around it.
- This adds a third option to the group's **default content**
  (`default_slideshow` / `default_playlist` / `default_wayfinding_system`,
  exactly one set). Wayfinding is **only supported as default content**; it
  can't be chosen for scheduled or recurring scheduled content.
- **Scheduled content on a wayfinding group is override only.** Slideshows
  and playlists can still be scheduled on a group whose default is
  wayfinding, but they always replace the wayfinding view while active and
  are never combined with it (`combine_with_default` must be false):
  - Creating or editing scheduled/recurring content with
    `combine_with_default` on such a group is rejected; in the UI the
    option is disabled with the explanation "Wayfinding can't be combined
    with other content".
  - Changing a group's default to wayfinding is rejected while the group
    has scheduled or recurring content with `combine_with_default`. The
    error lists those entries so they can be switched to override first.
- **Interruptions:** a scheduled override that starts while a visitor is
  using the map waits until the view is idle (at most one idle timeout),
  like live updates (§7.8). When the override ends, wayfinding returns in
  its idle state.
- Aspect ratio validation is skipped for wayfinding systems: the wayfinding
  view is responsive and adapts to any aspect ratio.
- **Emergency slideshows** override wayfinding exactly like other content
  and **always take over immediately**, even while a visitor is using the
  map; they are never deferred. Wayfinding comes back in its idle state
  when the emergency ends.

### 8.2 Embedded in slideshows

- The content engine gets a **wayfinding element**. Its only setting is which
  wayfinding system to show. It has no POV setting (§7.1), and nothing
  wayfinding-specific beyond the system ID is stored in the slide data.
- **Rotating slideshow with wayfinding:** the wayfinding element is
  **pinned** (existing "pin to all slides" feature), so it stays rendered and
  keeps its state (selected POI, route step, pan/zoom) while the slides
  around it change.
- **General info kiosk with several pages:** an **interactive slideshow**
  where wayfinding is one page among others (e.g. "Opening hours", "Events",
  "Find your way"), using the interactive slideshow's existing navigation.
  Interactive slideshows can't be added to playlists (existing rule), so the
  interactive slideshow is assigned to the group directly.
- The element's idle timeout (§7.5) only resets the wayfinding state.
  Returning to a "home" page after inactivity is the interactive slideshow's
  concern.
- The element must handle being hidden and shown again (page change in an
  interactive slideshow) without reloading the system data or losing its
  state until the idle timeout runs out.

**Referenced systems:**

- Each `Slideshow` has a `wayfinding_systems` relation (outside the slide
  data JSON) listing every wayfinding system used by its slides. The display
  group UI uses it to know which systems need POVs (§8.3).
- Screens show the slideshow's **published version**
  (`Slideshow.published_version`), not the working copy. The relation
  therefore lists the systems used by the published version, and is
  **derived by the backend when a slideshow is published**, by scanning the
  published slide data for wayfinding elements. The client never sends it.
  This keeps it correct regardless of how the slideshow changes
  (collaborative editing, restoring a version, duplicating, templates,
  deleting a slide), since none of those affect screens until published.
- A wayfinding system can't be deleted while it is used:
  - by a published version (via the relation, `PROTECT`),
  - as a group's default content (`PROTECT`), or
  - by the working copy of a slideshow. This is checked on demand by
    scanning working copies, the same way `find_document_usage` finds
    documents used in slides.

  The delete dialog lists the slideshows and display groups that use it.

### 8.3 Assigning POVs in the display group UI

In `manage-displays`, a group gets a **Wayfinding** section when any content
that can play on it uses a wayfinding system. "Content that can play on it"
is the union of:

- the default content (wayfinding system, slideshow, or every slideshow in
  the default playlist),
- the slideshows in scheduled and recurring scheduled content (which can
  contain a wayfinding element, §8.2),

where each slideshow contributes its `wayfinding_systems` (§8.2).

The section shows a table with one row per display in the group and one
column per wayfinding system:

| Display | Mall – main building | Parking garage |
|---------|----------------------|----------------|
| Entrance north | ▾ "Screen N1" | ▾ — |
| Food court | ▾ "Screen F2" | ▾ — |
| Lift lobby | ⚠ not set | ▾ "Screen P1" |

- Each cell is a dropdown of the screen markers in that system (grouped by
  floor). Choosing one sets `WayfindingScreen.display` for that marker.
- Markers already linked to another display show which display, and choosing
  one moves the link (after confirmation), since a marker can only belong to
  one display.
- Cells without a POV are flagged, and the group gets a warning badge in the
  group list, so admins notice displays that will show the map without
  "You are here" (§7.1).
- A "Show on map" button opens the editor at that marker, so the admin can
  check the position and rotation.
- POVs belong to the display, not the group: moving a display to another
  group keeps its POVs.

### 8.4 Impact on existing code

Today a display group always plays a slideshow or a playlist, and the player
receives a list of slideshow items. Wayfinding adds a third kind of content,
which touches the following existing code. File references are as of
2026-10-21.

**Rule for mixing content (§8.1):** wayfinding is only available as a
group's default content, and scheduled content on such a group is override
only. Wayfinding is therefore never combined into a rotation with
slideshows, and the player only ever gets a wayfinding item on its own.

**Backend**

| Where | Change |
|-------|--------|
| `app/models.py` – `DisplayWebsiteGroup` (~line 725) | New `default_wayfinding_system` FK; `clean()` changes from "exactly one of slideshow/playlist" to "exactly one of three". |
| `app/models.py` – `ScheduledContent`, `RecurringScheduledContent` (~line 892) | No new fields. Validation: `combine_with_default` is rejected when the group's default is wayfinding. `DisplayWebsiteGroup.clean()` rejects switching to a wayfinding default while combined scheduled content exists. |
| `app/models.py` – `Slideshow` | New derived `wayfinding_systems` relation (§8.2). |
| `app/serializers/screens.py` (lines 27–86) | Group serializer: add `default_wayfinding_system(_id)`; the logic that clears the other field when one is set must clear both others. |
| `app/views/scheduling.py` – `_default_content_cross_org_error`, `prefetch_content_relations` (lines 44, 116) | Include the wayfinding FK. |
| `app/views/scheduling.py` – `GetActiveContentAPIView` (line 734) | `serialize_content` / `get_playlist_items` get a `"wayfinding"` type, returning one item `{"id", "position", "wayfinding_system": {"id", "name"}}` instead of a `"slideshow"` key. Only the default-content paths need it; active scheduled content already replaces the default because it can't be combined. `metadata_payload()` gets `wayfinding_system_ids`. The emergency branch is unchanged, so emergency slideshows keep overriding wayfinding. |
| `app/views/scheduling.py` – `BranchActiveContentAPIView`, `BranchUpcomingContentAPIView` (lines 981, 1228) | Show wayfinding content in the dashboard's "playing now" and "upcoming" lists. |
| `app/views/scheduling.py` – scheduled/recurring content API views | Return the validation errors above as 400 responses. |
| `app/views/content.py` – publish (~line 201) | Derive `Slideshow.wayfinding_systems` from the published version's data. |
| `app/views/documents.py` – `find_document_usage` (line 98) | Also report usage by wayfinding map images, POI logos and system logos. Otherwise deleting such a document fails on `PROTECT` instead of showing the normal "in use" dialog. |
| `app/utils.py` – `convert_pdf_to_png` (line 152) | Optional page index and target resolution parameters (§5.1); defaults keep today's behaviour. |
| `app/signals.py` – `notify_express_of_change` (line 91) | Send refresh events for wayfinding changes with `reason="WayfindingSystem"` and the system ID: system save, exception changes, POV changes (§7.8). Working-copy-only saves must not trigger events (same idea as `_SLIDESHOW_WORKING_COPY_FIELDS`). |
| `app/admin.py` (line 183) | Group content description handles wayfinding. |
| `app/permissions.py` | No changes; wayfinding reuses the branch access check (§8). |
| `seed_loadtest`, `create_realms_from_config` commands | No changes needed (they create groups with slideshows/playlists, which stay valid). |
| Polling server (`polling-server/main.js`) | No changes; it forwards any `reason`/`object_id`. |

**Frontend**

| Where | Change |
|-------|--------|
| Player – `content-engine/modules/core/renderSlide.js` | Render an item with `wayfinding_system` as the full-screen wayfinding view. `shouldReloadForLiveEvent` (line 917) gets a `"WayfindingSystem"` case matching `metadata.wayfinding_system_ids`. **Live reloads and scheduled transitions are deferred while a wayfinding view is in use** (at most one idle timeout), both for direct wayfinding and for a slideshow containing a wayfinding element, so a visitor is never interrupted (§7.8). **Emergency events are never deferred.** |
| Content engine – `modules/elements/` | New wayfinding element, registered in `registerElementRenderers.js` / `elementRendererRegistry.js`, with a system picker and a preview POV picker (§7.1). |
| `manage-displays/main.js` | Wayfinding as a third option for group default content (not for scheduled content); "combine with default" disabled with explanation on wayfinding groups; POV section and warning badges (§8.3). |
| Dashboard page | Show wayfinding in "playing now" / "upcoming". |
| New page `manage-wayfinding-systems` + editor page | New `.hbs` pages and navigation entry among the branch pages. |
| Translations | New strings in the normal translation flow. |

## 9. Data model

Proposed Django models (names indicative):

```python
class WayfindingSystem(models.Model):
    branch = FK(Branch, related_name="wayfinding_systems", on_delete=CASCADE)
    name = CharField(max_length=255)
    # Display appearance (§7.3, §7.7):
    # {"title": "Find your way",
    #  "panel_side": "left"|"right", "map_dim": 0.15,
    #  "colors": {"primary": <custom_color_id>, "accent": ..., "background": ...,
    #             "text": ...},
    #  "font": "<css_family>", "idle_timeout": 30}
    display_settings = JSONField(default=dict)
    # A real FK (not in the JSON) so document usage checks can find it (§8.4)
    logo = FK(Document, null=True, blank=True, on_delete=SET_NULL,
              related_name="+")
    # Codes from the fixed list of supported languages (§7.7)
    default_language = CharField(max_length=8, default="da")
    languages = JSONField(default=list)  # enabled languages, e.g. ["da", "en"]
    # IANA timezone for opening hours; same default as scheduled content
    timezone = CharField(max_length=64, default=default_content_timezone)
    # Default weekly opening hours for POIs with hours_mode == "building".
    # Weekly format (also used by WayfindingPOI.opening_hours):
    # {"mon": [["10:00", "20:00"]], ..., "sun": []}   # [] = closed
    # An interval whose end is <= its start crosses midnight.
    # Date exceptions are separate objects (WayfindingHoursException).
    building_hours = JSONField(default=dict)
    # Precomputed on save. One or more options per (screen, POI), §6.4;
    # the first option is the default (cheapest):
    # {"<screen_id>": {"<poi_id>": [
    #     {"types": ["elevator"],   # connector types used; [] = same map
    #      "cost": 119.2,           # routing cost incl. transfer costs
    #      "distance": 84.2,        # walking distance (metres if calibrated)
    #      "calibrated": true,      # all maps on the route have a scale
    #      "legs": [
    #        {"map": <map_id>, "points": [[x, y], ...]},
    #        {"via": <connector_id>, "from_map": <map_id>, "to_map": <map_id>},
    #        {"map": <map_id>, "points": [[x, y], ...]}
    #      ]},
    #     {"types": ["stairs"], "cost": 107.0, "distance": 97.0, ...}
    # ]}}
    routes = JSONField(default=dict)
    created_at / updated_at

    class Meta:
        unique_together = (("branch", "name"),)


class WayfindingMap(models.Model):
    class Kind(models.TextChoices):
        INDOOR = "indoor"
        OUTDOOR = "outdoor"

    system = FK(WayfindingSystem, related_name="maps", on_delete=CASCADE)
    name = CharField(max_length=255)
    image = FK(Document, on_delete=PROTECT)
    level = SmallIntegerField(default=0)
    kind = CharField(max_length=16, choices=Kind.choices, default=Kind.INDOOR)
    building = CharField(max_length=255, blank=True)
    # Metres per unit of image width; null = use system default (§4)
    metres_per_width = FloatField(null=True, blank=True)
    # Rotation offset relative to the system's reference map (§4), degrees
    # clockwise, 0..359. Always 0 for the reference map.
    rotation = PositiveSmallIntegerField(default=0)
    # Walkway network, saved atomically from the editor:
    # {"nodes": [{"id": "n1", "x": 0.12, "y": 0.40}, ...],
    #  "edges": [{"id": "e1", "a": "n1", "b": "n2"}, ...]}
    walkways = JSONField(default=dict)
    # How places on this map show on the display: "pin", "text" or "none".
    poi_marker = CharField(max_length=8, default="pin")

    class Meta:
        unique_together = (("system", "name"),)
        ordering = ("building", "level")


class WayfindingScreen(models.Model):
    map = FK(WayfindingMap, related_name="screens", on_delete=CASCADE)
    name = CharField(max_length=255)
    x = FloatField()  # 0..1
    y = FloatField()  # 0..1
    rotation = PositiveSmallIntegerField(default=0)  # degrees clockwise, 0..359
    # The POV link (§7.1). Edited from the editor and from the display group UI.
    display = FK(DisplayWebsite, null=True, blank=True, on_delete=SET_NULL,
                 related_name="wayfinding_screens")
    # Validation: name unique within system; display unique within system


class WayfindingCategory(models.Model):
    system = FK(WayfindingSystem, related_name="categories", on_delete=CASCADE)
    name = CharField(max_length=100)
    icon = CharField(max_length=32, choices=...)
    color = CharField(max_length=7)  # '#RRGGBB'
    is_amenity = BooleanField(default=False)  # quick button + "nearest" (§7.6)
    position = PositiveIntegerField(default=0)
    # {"en": {"name": "..."}}; default language lives in the normal fields
    translations = JSONField(default=dict)

    class Meta:
        unique_together = (("system", "name"),)
        ordering = ("position", "name")


class WayfindingPOI(models.Model):
    map = FK(WayfindingMap, related_name="pois", on_delete=CASCADE)
    name = CharField(max_length=255)
    x = FloatField()
    y = FloatField()
    # Degrees clockwise relative to the image; null = join the nearest walkway.
    entrance_direction = PositiveSmallIntegerField(null=True, blank=True)
    # Shape, [{"x", "y"}, ...] normalized (at least 3 points, or []).
    outline = JSONField(default=list)
    # Entrances, [{"x", "y", "direction"}, ...]; direction (degrees, or null
    # for the nearest walkway) works like entrance_direction for that door.
    # With any, routes end at the nearest one and entrance_direction is unused.
    doors = JSONField(default=list)
    # "pin", "text", "none", or blank for the map's poi_marker.
    marker = CharField(max_length=8, blank=True)
    category = FK(WayfindingCategory, related_name="pois", on_delete=PROTECT)
    icon = CharField(max_length=32, blank=True)  # blank = category icon
    logo = FK(Document, null=True, blank=True, on_delete=SET_NULL)
    description = CharField(max_length=255, blank=True)
    class HoursMode(models.TextChoices):
        BUILDING = "building"      # use WayfindingSystem.building_hours
        OWN = "own"
        ALWAYS_OPEN = "always_open"
        NONE = "none"              # no status shown

    hours_mode = CharField(max_length=16, choices=HoursMode.choices,
                           default=HoursMode.BUILDING)
    opening_hours = JSONField(default=dict)  # used when hours_mode == OWN
    opening_hours_note = CharField(max_length=255, blank=True)
    keywords = CharField(max_length=500, blank=True)  # comma separated
    # {"en": {"name": ..., "description": ..., "opening_hours_note": ...,
    #         "keywords": ...}}; missing fields fall back to default language
    translations = JSONField(default=dict)

    class Meta:
        unique_together = (("map", "name"),)


class WayfindingHoursException(models.Model):
    system = FK(WayfindingSystem, related_name="hours_exceptions",
                on_delete=CASCADE)
    date_from = DateField()
    date_to = DateField()  # inclusive; >= date_from
    intervals = JSONField(default=list)  # [] = closed; [["10:00", "14:00"]]
    label = CharField(max_length=100, blank=True)
    translations = JSONField(default=dict)  # {"en": {"label": "..."}}
    applies_to_building_hours = BooleanField(default=False)
    pois = ManyToManyField(WayfindingPOI, blank=True,
                           related_name="hours_exceptions")
    # Validation (§5.4): at least one target (building or POIs); POIs belong
    # to the same system; no two exceptions list the same POI directly on
    # overlapping dates.


class FloorConnector(models.Model):
    class Type(models.TextChoices):
        ELEVATOR = "elevator"
        STAIRS = "stairs"
        ESCALATOR = "escalator"
        RAMP = "ramp"
        EXIT = "exit"

    class Direction(models.TextChoices):
        BOTH = "both"
        UP_ONLY = "up_only"
        DOWN_ONLY = "down_only"

    system = FK(WayfindingSystem, related_name="floor_connectors", on_delete=CASCADE)
    name = CharField(max_length=255)
    type = CharField(max_length=16, choices=Type.choices)
    direction = CharField(max_length=16, choices=Direction.choices, default=Direction.BOTH)
    # Prefilled from the type's defaults on creation and editable (§5.5)
    base_cost = FloatField()
    cost_per_level = FloatField()
    step_free = BooleanField()

    class Meta:
        unique_together = (("system", "name"),)


class FloorConnectorStop(models.Model):
    connector = FK(FloorConnector, related_name="stops", on_delete=CASCADE)
    map = FK(WayfindingMap, related_name="connector_stops", on_delete=CASCADE)
    x = FloatField()
    y = FloatField()

    class Meta:
        unique_together = (("connector", "map"),)
```

Changes to existing models:

```python
class Slideshow(models.Model):
    ...
    # Derived on save from the slide data (§8.2); never written by the client.
    wayfinding_systems = ManyToManyField(
        WayfindingSystem, blank=True, related_name="slideshows",
        through="SlideshowWayfindingSystem",  # through model with PROTECT FKs
    )


class DisplayWebsiteGroup(models.Model):
    ...
    default_wayfinding_system = FK(WayfindingSystem, null=True, blank=True,
                                   on_delete=PROTECT,
                                   related_name="default_wayfinding_groups")
    # clean(): exactly one of default_slideshow / default_playlist /
    # default_wayfinding_system is set.


# ScheduledContent / RecurringScheduledContent: no new fields. Wayfinding is
# default content only; combine_with_default is rejected on groups whose
# default is wayfinding (§8.1).
```

Notes:

- A single-floor setup is a system with one map and no connectors. Systems are
  part of the model from day one, so adding floors later needs no migration of
  existing data.
- The walkway network is stored as JSON on each map rather than as
  `Node`/`Edge` rows. The editor always saves a map's whole network at once,
  it's never queried piecewise, and JSON keeps the save atomic. Edge
  attributes (e.g. `accessible`) can be added to the edge objects later.
- Screens, POIs, connectors and stops are real rows, because they're
  referenced from outside (display link, route table) and need
  stable IDs.
- **Stable IDs on save:** the whole-system save (API below) updates
  existing rows by ID, creates new ones and deletes removed ones. It must
  never delete and recreate all rows, since screen markers carry display
  links (§8.3) and POIs carry opening hour exceptions. The editor uses
  temporary client IDs for new objects, which the response maps to real
  IDs.
- Validation: `x`/`y` in `[0, 1]`, `rotation` in `[0, 359]`, linked display
  in the same branch as the system, stop's map belongs to the connector's system,
  edges reference existing nodes, no zero-length edges.

### API (indicative)

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET/POST | `/api/wayfinding-systems/?branch_id=` | List / create systems |
| GET/PUT/DELETE | `/api/wayfinding-systems/<id>/` | Read / save / delete a whole system: maps, walkways, screens, POIs, connectors and stops in one payload. Save recomputes `routes`. |
| GET/POST | `/api/wayfinding-systems/<id>/hours-exceptions/` | List / create opening hour exceptions. Exceptions are saved on their own when the exception dialog is saved, not with the editor's Save, since they don't affect routes and are often maintained separately from the map. |
| PUT/DELETE | `/api/wayfinding-systems/<id>/hours-exceptions/<exception_id>/` | Update / delete an exception. |
| GET | `/api/wayfinding-systems/<id>/player/?display=<id>` | Player payload: image URLs for all maps, the POV screen resolved from the display (§7.1), reachable POIs and their routes for that screen only. `?screen=<id>` instead of `?display=` is used for previews in the editor and content engine. |
| GET | `/api/display-website-groups/<id>/wayfinding/` | For the display group UI (§8.3): the wayfinding systems used by the group's content, their screen markers, and the current POV of each display in the group. |
| PUT | `/api/display-website-groups/<id>/wayfinding/` | Set POVs for displays in the group: a list of `{display, system, screen}` (`screen: null` clears it). |

The player endpoint uses the same authentication as the existing player
endpoints (display/API key), not admin login. All other endpoints use normal
admin authentication and branch permissions.

Saving the whole system in one request keeps the route table consistent with
the data it was computed from. If payloads get too large for big systems, the
save can be split per map, with route recomputation still done for the whole
system.

## 10. Future extensions

- **Accessible walkways:** an `accessible` flag on walkway edges, respected
  by the elevator option (§6.4).
- **Turn-by-turn text:** derived from the angles between route segments,
  relative to the POV rotation ("Go straight, then turn left").
- **Manual route override:** a hand-drawn route for one specific
  (screen, POI) pair, used instead of the computed route.
- **QR code handoff:** a QR on the display that opens the same route on the
  visitor's phone.
- **Temporary closures:** mark a walkway edge or a connector as closed (e.g.
  elevator out of service) without deleting it; routes are recomputed around
  it.

## 11. Decisions

Questions raised while writing this spec, and how they were resolved:

| Question | Decision |
|----------|----------|
| Do all floor images face the same direction? | No assumption. Each map has a rotation offset, set with an align view (§4, §5.1, §7.2). |
| Connector costs | Type defaults (stairs 15 m per level, elevator 30 m + 5 m per level, …) are prefilled in the connector form and can be edited per connector (§5.5). No system-wide cost settings. |
| Snap radius, max connector length, idle timeout | Snap radius and max connector length are fixed. Idle timeout is configurable per system, 15–120 s, default 30 s (§7.5). |
| Branch-only or shared across a sub-organisation? | Branch-only (§8). |
| Languages after Danish and English | Added on demand when a customer needs one (§7.7). |
| PDF floor plans | Converted automatically with page selection and high resolution; multi-page PDFs can create one map per page (§5.1). |
| Usage statistics | Not planned. |
| Permissions | Same as slideshows: everyone with branch access, employees included, can do everything in wayfinding (§8). |
| Wayfinding and scheduling | Wayfinding is only supported as a group's default content, not in schedules. Scheduled content on a wayfinding group is override only (§8.1). |

There are no open questions at the moment.

## 12. Phases

### Phase 1 – Single floor

1. `manage-wayfinding-systems` page: system and map CRUD (a system with one
   map) with images from the media library, including PDF conversion with
   page selection and high resolution (§5.1).
2. Editor (§5.9 layout): walkway tool with snapping and auto-intersections,
   screen tool with rotation, POI tool, categories, automatic connector
   edges, undo/redo, objects and issues panels, live validation, preview,
   getting-started checklist.
3. Backend route computation on save, and the player API.
   Calibrate tool and per-map scale (§4), so walking times can be shown.
4. Wayfinding view (§7.3–§7.7): landscape and portrait layouts, rotated map,
   "You are here", amenity buttons with "nearest", category tiles, A–Z
   directory, search with on-screen keyboard, place card, highlighted route,
   pan/zoom, attract prompt and idle reset, theming from custom colours and
   fonts.
5. Structured opening hours (§5.4): building hours, per-POI modes, weekly
   schedule, exceptions manager with multi-place selection, note;
   open/closed status on the display and
   "nearest open" for amenities.
6. Direct assignment to display groups as default content (§8.1).
7. Wayfinding element in the content engine, derived
   `Slideshow.wayfinding_systems`, works when pinned and as a page in an
   interactive slideshow (§8.2).
8. POV assignment in the display group UI (§8.3).
9. Danish translations.

The data model from §9 is used in full from phase 1, including
`FloorConnector`/`FloorConnectorStop`, even though the UI for them comes in
phase 2.

### Phase 2 – Multiple floors and outdoor maps

1. Multiple maps per system, floor switcher, levels, building grouping, map
   rotation with align view (§4, §5.1), "one map per page" PDF import.
2. Floor connector list and stop placement, including exits and outdoor maps.
3. Transfer edges, multi-leg routing and route options per connector type.
4. Multi-leg presentation on the display (step-through, overview strip and
   connector choice buttons).
5. Extra validation checks from §5.7.
6. Accessibility mode on the display (§7.7).
7. Languages (§7.7): enabled languages per system, content translations
   with fallback and completeness hints, language switch, keyboard layouts
   per language.

### Phase 3 – Later

Items from §10, prioritised based on customer feedback.

## 13. Testing

- **Routing (backend unit tests):** graph building from walkways (auto
  intersections, edge splitting at connector projections), max connector
  length, Dijkstra results, transfer edge directions (escalators), level
  difference costs, route options per type (neutral exits/ramps, merging
  identical options, missing options), leg splitting.
- **Client/backend parity:** the editor's client-side routing (§6.5) and the
  backend must produce the same routes; a shared set of fixture systems is
  run through both.
- **Opening hours:** status at boundaries (opening/closing minute, "closes
  soon"), intervals across midnight, exceptions over date ranges,
  precedence (direct vs. building), conflict validation, daylight saving
  transitions.
- **Data integrity:** whole-system save keeps IDs (display links and
  exceptions survive), derived `Slideshow.wayfinding_systems` after edits,
  version restore and duplication, `PROTECT` on deletion.
- **End-to-end (existing e2e suite):** create a system, draw walkways, place
  screen and POIs, assign to a group, set a POV, and check the display
  shows "You are here" and the route; embedded element when pinned and in
  an interactive slideshow; idle reset; deferred live update.

## 14. Implementation plan (phase 1)

Phase 1 is split into merge requests that each can be reviewed on their own.
MRs 1–3 and 5–10 form a **thin end-to-end slice** (one map, walkways, a
screen, a few POIs, direct assignment, route on the display). They come first
because they contain the riskiest parts: the drawing tool, editor/backend
route parity, and the player changes. The navigation entry for the new page
is only added in the last MR, so unfinished work isn't visible to users.

| # | MR | Contents |
|---|----|----------|
| 1 | Models | All wayfinding models from §9 (including floor connectors, categories, exceptions), changes to existing models (§8.4), migrations, admin registration. No UI. |
| 2 | Routing engine | Backend graph building (walkways, auto-split at projections, connector edges, max connector length), Dijkstra, route options, legs, collinear merging. Shared JSON fixture systems for parity tests (§13). |
| 3 | System API | Whole-system save with stable IDs and route recomputation, validation, list/create/duplicate/delete with usage checks, `find_document_usage` extension, PDF conversion with page selection and resolution. |
| 4 | `manage-wayfinding-systems` page | List, create, duplicate, delete (§5.9). |
| 5 | Editor shell | Spike and choice of rendering, pan/zoom and icon libraries; canvas, top bar, save/dirty state, conflict warning, undo/redo infrastructure, map upload incl. PDF page picker. |
| 6 | Walkway tool | Drawing, snapping, auto-intersections, editing (§5.2). |
| 7 | Screen and POI tools | Screen markers with rotation, POIs, categories dialog, properties and objects panels (§5.3, §5.4). |
| 8 | Client routing and validation | JS routing matching the backend (parity tests against the fixtures), live validation, Issues tab, preview (§5.7, §5.8). |
| 9 | Player integration (backend) | Player API with player authentication, direct assignment as group default content, `GetActiveContentAPIView` item type and exclusivity rule, metadata IDs, refresh signals, dashboard/upcoming views (§8.4). |
| 10 | Wayfinding view, part 1 | Landscape/portrait layout, rotation, "You are here", route drawing, A–Z directory, place card, attract prompt and idle reset, theming, offline cache, deferred reloads, player rendering of wayfinding items. |
| 11 | Wayfinding view, part 2 | Search with on-screen keyboard (Danish layout), category tiles, amenity buttons with "nearest" (§7.6). |
| 12 | Opening hours, backend | Hours fields, exceptions API and validation, precedence, timezone handling, tests (§5.4, §13). |
| 13 | Opening hours, UI | Building hours, POI modes, weekly editor, exceptions manager with place picker, bulk actions; status on the display and "nearest open". |
| 14 | Display groups | Wayfinding in the group default content picker, override-only validation and UI for scheduled content, POV section and API, warning badges (§8.1, §8.3). |
| 15 | Content engine element | Wayfinding element, derived `Slideshow.wayfinding_systems` on publish, working-copy usage check on delete, pinned and interactive slideshow behaviour (§8.2). |
| 16 | Calibration and walking times | Calibrate tool, per-map scale, walking time on the display (§4). |
| 17 | Finish | "View as screen", getting-started checklist, display settings dialog, navigation entry, Danish translations, e2e tests (§13). |

Phase 2 (multiple floors, connectors, accessibility mode, languages) is
planned after phase 1 is in use, based on what was learned.

