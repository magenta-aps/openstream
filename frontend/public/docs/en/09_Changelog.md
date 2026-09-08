# Changelog
In this chapter, all the latest changes and corrections made in the OpenStream program are mentioned. The page is continuously updated with our releases and briefly describes what they contain.

## [v. 7.13.2] - 10-09-2026
- **Real-time collaborative editing:** You can now edit a slide together with your colleagues at the same time. You can see who else is in the editor, and an element that someone else is editing is locked so your changes don't collide. A connection-status banner tells you if you lose or regain your connection, and undo/redo takes other people's changes into account. Read more about [Real-time collaborations](#07_Edit_Content#712-collaborative-editing).

- **Emergency slideshows:** A new **Emergency Slideshows** page lets you take over one or more display groups with an urgent message. An active emergency slideshow overrides both the default content of the group and everything scheduled in the calendar, and the screens switch over immediately. Emergency slideshows are created and kept on their own page, they can be deactivated and reused later, and each emergency can also be switched on and off by an external system such as an alarm system with ready-made commands from the **API** button — including a single command that flips the current state, so one physical button can both raise and end an emergency. A display group only ever shows one emergency at a time, so activating one takes over from whatever was already active on those groups, and a **Disable All Emergencies** button ends every active emergency in the branch at once. The list also updates by itself when a colleague or an external system changes something. Read more about [Emergency slideshows](#06_Branch_Subpages#66-emergency-slideshows).

- **Publish and version slideshows:** A slideshow now keeps a live working copy that is separate from what the screens show. Your edits only go live when you press **Publish**, so you can work on a slideshow without affecting the screens until you are ready. A new docked **Publish & Versions** panel shows when the slideshow was last published and keeps a list of earlier versions that you can restore at any time. Read more about [Publish and versions](#07_Edit_Content#713-publish-and-versions).

- **Live previews across the app:** You can now see a live preview of your content without having to open it. The Manage Content and Manage Templates overviews show a preview panel for the selected slideshow or template, and the slideshow picker and playlist page preview what will actually play. Each earlier version in the Publish & Versions panel now has a **Preview** button so you can check a version before restoring it. In Manage Displays, the edit window for a screen shows a live **Currently playing** preview of what the screen is showing right now.

- **Redesigned template editing:** Slide templates now open one at a time in their own editor, instead of editing all templates at once. The Manage Templates page has become an overview from which you open a single template, each template has its own address so you can link directly to it, and templates can be edited collaboratively just like slides.

- **Template locks:** It is now possible to further lock a global or sub-organization template by locking various slide settings. This includes background, margin, and motion settings, allowing administrators to restrict the template even more strictly. Read more about [Template locks](#05_Templates#543-template-locks).

- **Timezones for scheduled and recurring content:** When you schedule content you can now choose which timezone it applies to, defaulting to your own. This is useful when you manage screens in other countries: the screen plays the content according to the timezone set on the entry, no matter where you are. The calendar shows the timezone of each entry. Read more about [Timezones](#06_Branch_Subpages#6531-timezones).

- **New Iframe element:** A new **Iframe** element embeds a website directly on the slide using the browser's own iframe. Unlike **Embed Website**, which only renders in the OpenStream desktop app, the Iframe element is shown everywhere — in the editor, in previews and on every screen. The address is entered in the element panel, and you can switch between the two element types via **Change Element Type** if a website refuses to be embedded. Read more in [Edit Content](#07_Edit_Content#73-elements).

- **Your organisation's own themes:** A new **Themes** page under Global Settings lets organization administrators define the organization's own themes for slide types: every colour of the theme, plus a font per kind of text chosen from the organization's own uploaded fonts. That is what makes a bold heading above a regular body possible on the same slide when the two are uploaded as separate fonts. You can either let your themes sit alongside the built-in ones or show **only your own**, in which case slides already using a built-in theme are redrawn with a theme you pick. Read more in [Global Settings](#04_Global_Settings#42-themes).

- **Quicker element adding:** The editor toolbar now has one-click buttons for the most common elements — Textbox, Image, Video and Integration — next to the existing **More elements** button, so you can add a common element without opening the picker.

- **Smart alignment guides:** When you drag or resize an element it now snaps to the edges and centres of the other elements and the slide itself, with guide lines showing what it lines up with, much like in Figma or PowerPoint. Hold **Alt** while dragging to switch the guides off. Selection handles also stay the same size on screen no matter how far you zoom in. Read more about [Smart alignment guides](#07_Edit_Content#781-smart-alignment-guides).

- **Reworked slide settings:** The snap and grid controls now live in their own **Slide Settings** panel, where you choose between **Free**, **Pixel Snap** and **Grid** movement, set a **slide margin** to keep elements within a safe area, and show or hide the grid lines. A new **Enable/Disable Margins** checkbox enforces the margin in every movement mode — including **Free** — so you can move elements freely while still keeping them inside the margin.

- **Categories and tags for templates:** Global and sub-organisation templates can now be given a category and tags, just like content, making them easier to find and filter on the Manage Templates page.

- **Sub-organisation settings:** Each sub-organisation now has its own **Suborg Settings** area, reached from the organisation overview. From there, sub-organisation and organisation administrators manage that sub-organisation's own templates, categories and tags, and media files in one place, with a shared navigation between the three pages.

- **Separate categories and tags per area, and per sub-organisation:** Categories and tags are now kept separately for **Slideshows**, **Templates** and **Media**, each on its own tab, so every area has its own vocabulary. In addition to the organisation-wide categories and tags, each sub-organisation can define its own. Organisation-level entries are still shown for reference.

- **Language and user settings:** In the user menu located at the top right of the navigation bar *(not visible in the documentation's navigation)*, you will now find settings for the OpenStream language. Your selected language will be remembered for your next login, and the default language is set to English. The user menu also contains a link to user settings. **Note:** This link is only visible if your organization has been configured by the OpenStream team to allow user settings. Since some organizations use an IdP *(Identity Provider)* for OpenStream logins, changing your email, password, or name is not possible; consequently, the link to user settings will not be visible. Read more about [User Menu and language](#08_User_Menu).

- **Various fixes:** A range of stability improvements and bug fixes, primarily around collaborative editing and saving.

## [v. 7.0.0] - 02-06-2026
- **New look of the slide editor:** 
    - This introduces a new, updated design of the slide editor page. A new panel has been added next to the Layers panel on the right, called Element:
    ![New panel in editor](/docs/docs_images/da/changelog_new_panel_editor_da.png)  
    In this element panel, all the properties of the selected element have been collected: the element's editing options, styling options and settings. Previously this was located in the top toolbar, but it can now be found in this panel.   
    So this means that you can now find the element's specific editing options under the first section in the panel, called the element type's name *(eg Image)*. Under this section you can find everything from background color to mirror styling under the **Style** section, and finally all the settings, such as Position and Size or locking the element in the **Settings** section.
    - The selection of elements to insert on the slide has been moved, and can now be found by clicking on "+ Add element" in the toolbar at the top of the editor. From here you can select the element you want to insert.
    - Slide view setting in the editor (located at the bottom of the slide) has also been updated to make using the snapping gesture easier. It is now possible to see the current grid set on the slide by checking the "Show Grid" checkbox *(If snapping motion is selected)*.
    ![Updated slide view settings](/docs/docs_images/da/changelog_slide_view_settings_da.png)

    Read documentation about all these additions at [Chapter 7, Edit Content](#07_Edit_Content).

- **New Documentation:** There is now documentation for the slide editor (Edit Content), so it is possible to find information about all its functionalities. This is found in [Chapter 7](#07_Edit_Content).

- **Improved experience at Manage Screens:** 
    - New functionalities have been added to the Manage Displays page. It is now possible to select several screens at a time, by holding down the control button *(ctrl)* or the shift button at the same time as you click on the screens you want to select. From here it is possible to move several screens to another screen group via drag-and-drop, or delete the screens by right-clicking and selecting delete. 
    - It is also possible to move one or more screens to a collapsed screen group via drag-and-drop, as the group will open after you let go of the screen(s).
    - The side panel on the left, in which all screens and screen groups are shown, can be expanded to take up more width. This is done by hovering the mouse over the right edge of the panel, then this icon will appear and the mouse can be held down to drag the panel wider or shorter:
    ![Manage displays feature](/docs/docs_images/da/changelog_manage_display_sidepanel_da.png)

- **Hide organizers or opening hours:** With the **KMD integration** it is now possible to hide events based on their organizers, in the same way as it is already possible to hide based on the event title. In addition, at **DDF Opening Hours** it has also become possible to hide specific opening times based on their name.

- **Various fixes:** Various corrections and bug fixes have been introduced.
