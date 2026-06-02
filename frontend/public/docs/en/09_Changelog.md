# Changelog
In this chapter, all the latest changes and corrections made in the OpenStream program are mentioned. The page is continuously updated with our releases and briefly describes what they contain.

<!-- Forslag til næste release changelog - To do - Skal tilrettes og korrekt version og dato skal rettes -->
## [v. 6.16.3] - x-06-2026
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
