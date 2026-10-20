# Edit Content
In this chapter, you will find an introduction to the editor and all of its components. The editor is where you can be creative and where content is created. There are lots of possibilities within the editor, for you to create the content, you specifically need. All of these possibilities will be presented and explained on this page.

The editor is accesible either by opening a piece of content (slideshow or interactive) from a branch [Content site](#06_Branch_Subpages#632-edit-existing-content) or by opening a piece of the content directly from a branch [Dashboard site](#06_Branch_Subpages#62-dashboard).

Editing global and sub-organization templates takes place in a similar editor, which contains the same elements and functions as those used when editing branch content. However, the template editor includes additional features and elements, which are explained in the [section regarding templates](#05_Templates).

**Note:** Content created at the branch level **must** be built based on existing sub-organization templates. This is also described in the [section regarding templates](#05_Templates).

## State of Content
Two different types of content can be created - Slideshows and Interactive Content. Both forms of content serve their own specific purposes, which are explained below.

### Slideshow
Slideshows are content intended for display on non-interactive information screens, which is screens that convey information without reacting to user clicks. Within a slideshow, you can create one or more slides containing the desired content in the form of text, images, and much more.

**Slide duration**   
Each slide can be set to a specific duration before it transitions to the next. The duration can be edited by clicking the slide's clock icon in the slide overview located on the left side of the page:   
![Slide duration](/docs/docs_images/en/edit_content_slide_duration_en.png)   
The duration is set in seconds and is set to 5 seconds by default.

**Advanced Slide Scheduling**   
It is possible to have slides within a slideshow that should only be displayed at specific times. For example, this could be a slide that only appears on a specific date or on certain days and times during the week. To configure this, click the slide's calendar icon in the slide overview on the left side of the page:   
![Advanced slide scheduling](/docs/docs_images/en/edit_content_slide_planning_en.png)   
A modal window will then open, where you can enable date scheduling and choose between a one-time activation or a recurring weekly activation. Configure the slide activation as desired and then click "Save Changes" to save the setting. Once configured, the slide will only appear as part of the slideshow when it is active.

### Interactive
Interactive content is for displaying content on interactive screens (also known as touchscreens). These are screens that allow users to click on the content and control the display. For example, this could be information screens in public spaces where elements, functioning as buttonsm allow users to click from one slide to another. In this mode slides do not change automatically, instead they transition when link-configured elements on the slide are clicked.

To configure an element to function as a button that links to another slide, go to the "Layers" sidebar and click the "Link" dropdown input for that element. Here, you can select the specific slide you want the element to link to. Once set, clicking that element will switch the view to the chosen slide. The location of the link button can be seen in the example below:
![Interactive - link element](/docs/docs_images/en/edit_content_interactive_link_en.png)

## Slide Creation
To add a slide, click the **+ Add Page / + Add Slide** button on the left side of the page. This opens a modal window where you can select which sub-organization template the slide should be based on. You can search for templates in the search field or filter by category and/or tags. A preview of the template is displayed on the right side of the window, and the slide's name and duration can be specified at the bottom. The slide is automatically given a pre-made name and a duration of 5 seconds, so providing a custom name is not a requirement.

**Note:** Only templates with the same aspect ratio as the one selected for the content will be displayed.   
![Add slide](/docs/docs_images/en/edit_content_add_slide_en.png) 

### Editing Slide Names
It is possible to edit the name of a slide after it has been created. This is done by clicking the current name, which enables editing. Click outside the field or press Enter to save the new name.   
![Edit slide name](/docs/docs_images/en/edit_content_edit_name_en.png) 

## Elements
There are several different types of elements that can be added to a slide. The top toolbar has quick-add buttons for the most common elements — **Textbox**, **Image**, **Video** and **Integration** — so you can add one with a single click. Next to them is a **More elements** button, which opens a modal window where every element type is represented. By hovering your mouse over the icons, you can see the name of each element:
![Add element window](/docs/docs_images/en/edit_content_add_element_en.png)   
All elements will be introduced below:

### Image and Video Elements
When adding an image or video element, a modal window opens where the organization's media files can be selected. The image element displays image files, while the video element displays video files. It is possible to upload a new media file by clicking the **Upload Image** or **Upload Video** button. Media files uploaded by a branch can also be used by the rest of the organization. To view media files from other branches, they can be selected via the **Uploaded by** dropdown menu in the filtering options. By default, global media files and the branch's own media files are shown.

You can view the media files with a dark background by clicking the **moon icon** at the top of the modal window. This can make it easier to see media files with light colors. Media files can be filtered by category, file type (PNG, SVG, MP4, etc.), and tags. It is also possible to search for a media file's title in the search field. If there are a large number of media files, they will be displayed across multiple pages. Navigate to the next page using the numbers or arrows at the bottom of the window.

By clicking the ellipsis (the three dots) on each image/video, the file can be previewed in a larger format. If the image/video was uploaded by the branch, it can also be edited (name, category, or tags).

![Add image](/docs/docs_images/en/edit_content_add_image_en.png) 

**Image Settings**   
When an image element is clicked on the slide in the editor, its settings can be seen in the element panel. Here the image can be replaced and an **image editor** can be opened (crop, rotation, etc.). The image's **alignment settings** (horizontal and vertical) and **size** (scaled, stretched or original) can also be edited here.

**Video Settings**   
When selecting a video element on the slide, similar settings appear in the element panel. Here the video can be swapped out and its **volume** and **alignment settings** (horizontal and vertical) settings can be edited.

### Text Box Element
When adding a text box element, a text box appears on the slide. In this element you can write and insert your desired text. At the element panel, the font and font color can be selected from the globally available fonts. *(Read more about these at [Global Settings Section](#04_Global_Settings#41-fonts-and-colors))*. Font size and options for bold, italic or underlined text can also be set at the element panel.

**Note:** Organization administrators can disable bold, italic, and underline text settings for the organization if the available fonts do not support them. Read more about this in [the Section on Custom Fonts](#04_Global_Settings#411-custom-fonts).

Furthermore, the element panel allows you to adjust the text alignment *(left, center, or right-aligned, as well as top, middle, or bottom)*. It is possible to highlight specific parts of the text within a text box and apply different fonts, sizes, etc., within the same box.

![Text box](/docs/docs_images/en/edit_content_textbox_en.png) 

### Integrations and Widgets
As a unique feature of OpenStream, you can utilize integrations and widgets in your content. This can range from automatically retrieving and displaying opening hours to fetching and showing upcoming events in the municipality. We offer a selection of existing integrations and widgets, and we also offer the possibility of custom-building an integration tailored to your specific needs.

Integrations and widgets can be smart to use to display information that has changing content, such as an event overview or a queue system. It can also be used to show a news overview from DR (Danmarks Radio), the weather in your local area or simply the time and today's date. Integration and widget elements are automatically updated on the screens continuously, so that your content shows users the desired information. 

When selecting an integrations and widgets element, a modal window appears with an overview of the available integrations and widgets. From here it is possible to open a desired piece of content, after which a form to set the selected element appears. It is possible to change these settings at any time for an existing element on the slide.

An example of a dynamic content element can be seen below. This shows our News Ticker, which can be configured to display the time, news from DR, and the weather for a chosen location:

![Newssticker](/docs/docs_images/en/edit_content_newssticker_en.png) 

**Theme and text size**   
Many of the integrations and widgets share the same two appearance settings:
- **Theme:** Sets the colours of the element, e.g. *Dark*, *Light*, *Frost*, *Paper* or *Midnight*. The themes are shared by all integrations and widgets, so if you use the same theme throughout a slideshow, the elements will look consistent.
- **Text size:** Scales all the text in the element, from *Extra small* to *Huge*. Headings stay larger than the body text.

The available integrations and widgets are described below.

#### DDF Events API
Shows events from the libraries' shared event database (DDF – Danish Digital Library). The events are shown one at a time, and the element automatically moves on to the next event after a chosen number of seconds. This is useful for showing upcoming library events on an information screen.

**Settings:**
- **Municipality and libraries:** Choose a municipality and then one or more of its libraries whose events should be shown.
- **Other venues:** Events held somewhere other than a library can also be included by selecting the venue. Only venues with current events are listed.
- **Categories:** Show only events in certain categories. Leave it blank to include all categories.
- **Price:** Choose whether free events, paid events or both should be shown.
- **Fetch events automatically or manually:** Automatically shows all events matching your filters within a chosen number of days. Manually lets you search for and pick the exact events you want to show.
- **Layout:** Choose between a *vertical* layout (image with the text in a band at the bottom) and a *horizontal* layout (image with the text in a panel next to it).
- **Content:** Choose which information to show for each event: title, date & time, description, QR code (linking to the event), location and price.
- **Slide duration:** How many seconds each event is shown before moving on to the next.
- *(Only for vertical layout)* **Cut off title / description at line:** How many lines the title and description may take up before they are cut off.
- **Theme and text size.**

#### DDF Events API (Scrolling list)
Shows events from the same DDF event database as above, but as one continuously scrolling list instead of one event at a time. This gives an overview of many events at once.

**Settings:**
- **Municipality, libraries, other venues, categories and price:** Work the same way as for *DDF Events API* above.
- **Fetch events automatically or manually:** Same as above.
- **Content:** Choose whether the location and the price should be shown for each event.
- **Scroll speed:** How fast the list scrolls. Higher values mean faster scrolling.
- **Theme and text size.**

#### DDF Opening Hours
Shows the opening hours for a chosen library, fetched from DDF. The opening hours update automatically, so the screen always shows the current times.

**Settings:**
- **Municipality and library:** Choose the municipality and the library whose opening hours should be shown.
- **Number of days:** How many days ahead, starting from today, should be shown.
- **Hidden opening hours categories:** Opening hours are divided into categories (e.g. staffed or self-service hours). Type the exact name of a category and press **+** to hide it from the element.
- **Theme and text size.**

#### Calendar Events (ICS)
Shows upcoming events from a calendar feed in ICS format. Many calendar systems (e.g. Outlook and Google Calendar) can share a calendar as a public ICS link, which can then be shown on your screens.

**Settings:**
- **ICS Calendar URL:** The address of the calendar. The calendar must be publicly accessible.
- **Number of days to display:** How many days ahead, starting from today, events should be shown for *(1–365)*.
- **Layout:** Choose between a *scrolling list* and a *static list*. With a static list, only as many events as there is room for in the element are shown.
- **Scroll speed:** How fast the list scrolls *(only used with the scrolling list)*.
- **Theme and text size.**

#### Dreambroker
Plays a video from Dreambroker on the slide.

**Settings:**
- **Dreambroker Video URL:** Paste the link to the video, e.g. `https://dreambroker.com/channel/v0fmvsex/3hhn4c7v`.
- **Mute video:** Whether the video should play without sound. This is recommended for most screens.

**Note:** Videos are always muted in the editor. The sound setting only applies on the screens.

#### Newsfeed with image
Shows the latest news from DR as a carousel, where each news story is shown with its image *(if available)*, one at a time. The weather and the time can be shown alongside the news.

**Settings:**
- **Include clock:** Show the current time in the element.
- **Include weather:** Show the current weather from DMI.
- **Seconds per story:** How long each news story is shown before moving on to the next *(3–30 seconds)*.
- **Theme and text size.**

#### Newsticker
A narrow bar that continuously scrolls news headlines from DR, the time and the weather for a chosen location. The newsticker is typically placed at the bottom of the slide, but it can be moved and resized like any other element.

**Tip:** If the newsticker should be visible throughout the whole slideshow, then the element should be pinned. Then it will appear on all slides.

**Settings:**
- **Include news / clock / weather:** Choose which parts to show. At least one must be selected.
- **Weather location:** Choose the location to show the weather for. This is required when the weather is included.
- **Speed:** How fast the ticker scrolls, in pixels per second.
- **Theme and text size.**

#### Clock
Shows a digital clock with the current time, updated every second. The clock has no background of its own, so it is shown on top of whatever is behind it on the slide. The text automatically scales to fit the size of the element.

**Settings:**
- **Text color:** Choose a colour from your organisation's colours.

#### Date
Shows today's date. The date has no background of its own, so it is shown on top of whatever is behind it on the slide. The date is shown in the language chosen by the editor in OpenStream.

**Settings:**
- **Day of week, Day and Month:** Choose how each part of the date is written, e.g. the day of the week as *F*, *Fri* or *Friday*, and the month as *01*, *Jan* or *January*. A part can also be left out. At least one part must be selected. A preview of the date is shown in the form.
- **Text color:** Choose a colour from your organisation's colours.
- **Text size.**

#### Countdown
Counts down to a chosen date and time, and shows a message once the countdown is finished, e.g. for an upcoming event or for New Year. The countdown shows hours, minutes and seconds, plus days when there is more than one day left. The countdown has no background of its own, so it is shown on top of whatever is behind it on the slide. The text automatically scales to fit the size of the element.

**Settings:**
- **Countdown ends at:** The date and time the countdown should reach zero.
- **Which clock does that time follow?:** Choose how the time is read on the screens:
  - **Each screen's own local time:** Every screen reaches zero at the chosen time on its own clock. Use this e.g. for a New Year countdown on screens in several countries.
  - **One specific timezone:** Choose a timezone, and every screen reaches zero at the same moment, no matter where it is. Use this for a shared event such as a live stream.

  Below the field, a summary shows when the screens will reach zero. If the time has already passed, you will be warned, as the message will then be shown right away.
- **Message when finished:** The text shown instead of the countdown once the chosen date and time has passed *(max. 200 characters)*.
- **Language:** The language of the days, hours, minutes and seconds labels on the screen. Choose between Danish, Swedish, English, German and Norwegian.
- **Text color:** Choose a colour from your organisation's colours.

A preview of the countdown is shown in the form.

#### DR Video Streams
Shows a live TV stream from DR on the slide.

**Settings:**
- **Select channel:** Choose between DR1, DR2, Ramasjang and DRTV.
- **Mute audio:** Whether the stream should play without sound. This is recommended for most screens.

**Note:** Streams are always muted in the editor. The sound setting only applies on the screens.

### Integrated Website Element
With the Integrated Website element *(the globe icon)*, an element with an integrated website can be inserted. This element is for displaying a desired website on a slide, which could for example be your own website. Note that this element is only rendered in the OpenStream desktop app — in the editor, in previews and on screens running an ordinary browser it only shows a placeholder. If the website needs to be visible everywhere, use the **Iframe** element below instead.

### Iframe Element
The Iframe element *(the window icon)* also embeds a website on the slide, but does so using the browser's own iframe. This means the website is shown everywhere: in the editor, in previews and on every screen — whether it runs the desktop app or a browser.

Once the element has been added, enter the address of the website in the **Website URL** field in the element panel and click **Update**. If you type the address without `https://`, it is added automatically. Only ordinary websites *(http and https)* can be embedded, and for security reasons the OpenStream site itself cannot be embedded within itself. Clearing the field removes the website again, and the element shows a placeholder.

**Note:** Some websites do not allow themselves to be embedded in other pages *(e.g. Google and Facebook)*. Such a website will stay blank in the element. If that happens, you can switch the element to **Embed Website** via **Change Element Type** in the element settings — the address is carried over when you switch between the two element types.

### Shape Element
It is possible to insert a form using the form element. This can be anything from a square, triangle or round element to hearts, arrows or stars. The type of shape can be selected at the "Change Shape" button, and its outline, color and size can be edited at the element panel.

### Mask Element
With the mask element, you can select a piece of content (e.g., an image, video, or color) and then choose a mask to crop that content into. For example, this could be an image displayed in the shape of a heart, as shown in the example below:
![Mask element](/docs/docs_images/en/edit_content_mask_en.png)
The selected content can be adjusted to cover or fill the area, and the mask can similarly be adjusted to follow the content or stretch to fit.

### Box Element
The box element is similar to the shape element but has a fixed box shape. This element is ideal for use as a background element behind other elements, where its color can serve as a backdrop.

**Tip:** Insert a box element and stretch its size to fill the entire slide. This allows you to set a background color for the whole slide.

### HTML Element
The HTML element makes it possible to create HTML, CSS and JavaScript code that will act as its own element on the slide. When selecting the HTML element, the element is added to the slide, where some standard HTML is inserted. This HTML can be edited from the element panel, which can be expanded by expanding the element panel. In this HTML code, CSS and JavaScript code can be added in its style and script tags, respectively.

![HTML element](/docs/docs_images/en/edit_content_html_en.png)

### Table Element
The Table element displays a table with an optional number of rows and columns. The structure setting, as well as the size of cells, can be set in the element panel. The font size and font in the table can also be set, as well as the desired colors.
![Table element](/docs/docs_images/en/edit_content_table_en.png)

### QR Element
This element allows you to create a QR code on a slide. The URL to which the QR code must link is added at the element panel, where the color combination of the code can also be set.

**Note:** Please ensure that you set a foreground and background color with sufficient contrast so the code remains clear enough for users to scan.

## Layers Panel
On the right side of the content editor three panels can be seen. The first panel is the layers panel:
![Layer panel](/docs/docs_images/en/edit_content_layer_panel_en.png) 
The Layers Panel displays all the elements on the current slide. The panel can be opened and closed using the arrow icon at the top of the panel. The order of the elements is based on their position on the z-axis of the slide, this means that the top element in the list is the one positioned in the very front on the slide.

### Changing Element Names
For each element in the overview, the name can be seen, as well as icons for the element settings that have been set on the element *(More about this in the section further down, [Element Settings](#77-element-settings))*. It is possible to change the name of the element by clicking on the current name.

**Note:** If an element has the icon shown below in front of it, it means the element's settings have been locked from the template level. Consequently, the element's name and settings cannot be changed.   
![Locked element](/docs/docs_images/en/edit_content_locked_element_en.png)

### Hide Element
By the element in the layers panel, you can hide the element by clicking the eye icon.

### Element Placement
It is possible to change an element's position on the z-axis via drag-and-drop in the layers panel. Hold the mouse button down on the element you wish to move in the overview and drag it up or down in the order.

**Note:** If an element features the icon shown below, it means the "Always on Top" setting is enabled for that element. In this case, another element can only be placed above it if that element also has this setting enabled.

![Always top](/docs/docs_images/en/edit_content_top_element_en.png) 

## Element panel - Settings and styling
The middle panel contains element settings and styling. The panel can be opened and closed by the arrow icon at the top of the panel. This is where all settings and styling options can be set for an element:
![Element styling panel](/docs/docs_images/en/edit_content_element_panel_en.png)
The element panel shows all the options available to edit and style an element, as well as set its settings. Each section can be opened and closed by clicking on the small arrow icons.

**NOTE:** The element must be selected before its settings and styling can be viewed and changed in the panel.

The styling and setting sections are presented below:

## Element Styling
Under "Styling" in the element panel, you can see all the elements' styling settings (shown with a brush icon). All the available styling options are explained below:

### Background Color
Settings to apply a background color to the element. You can choose between the organization's colors or "None," which leaves the element without a background color.
![Background color](/docs/docs_images/en/edit_content_styling_background_en.png)

### Opacity
Settings to change the opacity of the element's background or the opacity of the entire element. Here, it is possible to enter the desired value (percentage) in the input field or use the slider.
![Opacity](/docs/docs_images/en/edit_content_styling_transparency_en.png)

### Border
Settings to apply a border to the element. Here, you can adjust the thickness and color, as well as specify which sides should have a border.

### Border Radius
Settings to apply a radius to the element's corners. The size of the corner radius can be entered in the input field or adjusted using a slider. By default, all corners receive a radius, but this can be changed by deselecting the "All corners" checkbox and selecting specifically which corners should have the radius applied.

### Box Shadow
Settings to apply a shadow to the element. Here, the shadow's horizontal and vertical size must be set, along with the amount of blur and spread. The color of the shadow can be selected from the organization's colors.

### Rotate
Settings to rotate the element. You can enter the desired number of degrees for the rotation in the input field or use the slider *(-180° to 180°)*. It is also possible to rotate an element by using the rotate-handle at the top of the element in the slide, when selected.

### Blur
Settings to add a blur effect to the element. This blurs the element by a desired amount *(between 0-50 px)*.

### Grayscale
Settings to adjust the element's grayscale. This applies a grayscale effect to the element, changing its appearance to black and white *(depending on the grayscale percentage)*.

### Scale
Settings to scale the element. This enlarges the element based on its original size *(x 1-5)*.

### Padding
Settings to apply padding to the element. This adds space around the element and is set as a percentage.

### Mirror
Settings to mirror the element horizontally or vertically. This flips the element in the desired direction.

## Element Settings
Under "Settings" in the element panel you can see the element settings (shown with a gear icon). This panel gives you precise control over an element's placement, behavior, and basic properties. You must select an item to access the item settings, as shown below:   
![Settings panel](/docs/docs_images/en/edit_content_element_settings_en.png)   
In the element settings panel, you can see all the available options for the settings of the element.

**Note:** The element must be selected before its settings can be viewed and modified in the panel.

### Position & Size
Here you can manually enter values for the element's X and Y position (coordinates on the slide) as well as its Width and Height. This is useful for precise adjustments where the mouse is not accurate enough.

### Pin Element
It is possible to pin an element so that it appears on all slides in the slideshow. This could be in case the same element needs to appear on all slides, such as a logo or clock widget. By checking this checkbox, the element remains visible on all slides.

**Note:** If an element has this option set, it will appear on all slides played along side it. This means that if the content in which an element has been pinned is combined in a playlist with other pieces of content, then the element will appear on all slides in the playlist. This also applies if other content is scheduled to play combined with this piece of content where an element is pinned. It may therefore be a good idea to also give the element the "Always On Top" setting, so that it does not end up being behind other elements.

### Lock Position & Size
By enabling this checkbox, you prevent the element from being moved or resized by mistake. This is ideal for finished designs that should remain fixed.

### Block Selection
By checking this checkbox, the element can no longer be selected directly on the slide. This is handy for background elements so they don't get in the way when you're working with other elements. However, the element can still be accessed by clicking on it in the Layers panel.

### Always on top
By enabling this checkbox, you force the element to remain above all other elements on the slide. As mentioned previously, only other elements with this setting enabled can be placed on top of it.

### Block Editing of Element Settings
This feature can only be seen and used in templates. It locks the element's properties so that other users using the template cannot change the position, size or other settings. Read more about this in [The chapter about Templates](#05_Templates#542-block-editing-of-an-elements-settings).

### Change Element Type
With "Change element type" you can change the element's type (eg from an image to a box) using a dropdown menu. This changes the element's type, but all its settings and styling are still set.

### Delete Element   
The 'Delete Element' button removes the element from the slide. It is also possible to delete an element by selecting it and pressing the backspace button on the keyboard, or by right-clicking on the element in the slide, after which a menu will appear where 'Delete Element' is an option.

## Slide view   
In the middle of the page is the slide that you are editing. Here you can move the elements and change their sizes by selecting and dragging the visible circle-shaped handles. It is possible to change the view of the slide to suit you. This is done in the menu bar at the bottom and in the slidesettings panel, which both can be seen here:   
![Slide menu](/docs/docs_images/en/edit_content_slide_menu_en.png)   

The menu bar at the bottom lets you switch between "Fit" and "Zoom" view, which determines how the slide is displayed. The selection handles keep the same on-screen size no matter how far you zoom in, so they stay easy to grab. How elements *move* when you drag them is controlled from the **Slide Settings** panel, described below.

### Smart alignment guides
While you drag or resize an element, it automatically snaps to the edges and centres of the other elements — and to the slide itself — when they line up. A guide line is drawn between the aligned boxes so you can see exactly what the element is lining up with, the same way you may know it from tools like Figma or PowerPoint. Hold down the **Alt** key while dragging to bypass the guides temporarily and place the element freely.

### Snapping and grid
How elements move when you drag them is set in the **Slide Settings** panel, which you open with its toggle button at the side of the editor. At the top you choose the movement mode:

- **Free:** Move elements freely around the slide without any restrictions. Elements can be placed anywhere, even beyond the edge of the slide.
- **Pixel Snap:** Elements move in fixed pixel steps. Choose the step size — for example a value of 20 moves an element 20px at a time, and 120 moves it 120px at a time.
- **Grid:** Divide the slide into a chosen number of rows and columns and snap elements to that grid, for example 4x6 *(first value is columns, second value is rows)*:   
![Grid movement](/docs/docs_images/en/edit_content_grid_en.png)  

**Slide margin:** Tick **Enable/Disable Margins** to set a margin in pixels on each side of the slide and keep elements inside it. This works in every movement mode — including **Free** — so elements stay within a safe area away from the edges no matter how you move them. Untick it to disable the margin; the side values are remembered but have no effect while it is off.

**Show grid:** Tick **Show grid** to see the active grid and margin while editing. The grid is only an editing aid — it is never shown on the screens.

### Fit and Zoom view
By default, the slide is displayed in "Fit" view, which shows the entire slide. However, it is possible to show the slide in "Zoom" mode, where it is possible to zoom in or out. This is selected in the bottom menu bar on the far right.

## Play content
In the top toolbar, a magenta colored play button is visible. This button allows you to view the slideshow in a full-screen preview. To exit the preview, press "Exit".

## Undo/redo
The top toolbar also contains the undo/redo buttons. These buttons allow you to undo the last action (Left arrow) or redo the last undo (Right arrow).

## Automatic save
Changes to the slide are automatically saved as you work. The top toolbar shows a connection indicator and the autosave status, so you can see that your changes are being saved.

**Note:** Autosave keeps a *working copy* of the slideshow. For slideshows, your edits do **not** appear on the screens until you publish them — see [Publish and versions](#713-publish-and-versions) below.

## Collaborative editing
You can edit a slide together with your colleagues at the same time. Everyone who has the same content open works on the same live document, and changes from others appear in your editor as they happen.

- **Who is present:** The avatars of the other people currently in the editor are shown in the top toolbar, so you can see who you are working with.
- **Element locking:** When someone is editing an element, that element is locked for everyone else. A locked element is shown with a colored outline and a badge with the editor's name, and it cannot be selected by others until they move on. This prevents two people from changing the same element at once and overwriting each other.
- **Connection status:** A connection-status banner appears if you lose your connection to the editing server. While disconnected your changes are not being saved; once the connection is restored the banner disappears and your buffered changes are merged automatically.
- **Undo/redo:** Undo and redo only affect your own actions and take other people's changes into account, so undoing your work does not roll back what a colleague did.

Templates can be edited collaboratively in exactly the same way. See the [Templates chapter](#05_Templates).

## Publish and versions
A slideshow keeps a **live working copy** that is separate from what the screens show. Your edits are autosaved to the working copy continuously, but they only go live on the screens when you **publish**. This lets you work on a slideshow without affecting the screens until you are ready.

Publishing is done from the docked **Publish & Versions** panel on the left side of the editor (open it with its toggle button). The panel shows:

- **Publish status:** when the slideshow was last published.
- **Publish to screens:** the button that releases the current working copy to all screens showing this slideshow.
- **Released versions:** a list of previously published versions. Each version has a **Preview** button that opens a live preview of exactly what that version looks like, so you can check it before deciding what to do. You can also **restore** an earlier version, which loads it back into the editor as the working copy. Restoring does not change what the screens show until you publish again.

**Note:** Changes are only shown on the screens after you press **Publish to screens**.   
![Publish and versions](/docs/docs_images/en/edit_content_publish_versions_en.png)