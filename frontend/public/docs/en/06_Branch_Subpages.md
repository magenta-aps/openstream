# Branch Subpages
In this chapter, all the subpages available under a branch will be introduced and explained. If you are only associated with one branch, you will automatically be sent here when you log in. If you have access to several branches, you can see how to select a specific branch here: [Employee view](#03_Organisation_Overview#31-employee-view).

## Navigation menu
After selecting a branch, the navigation menu will change. Now the navigation menu will show a button on the right that shows which branch you have selected. This button can be clicked to change branches. In addition to that, there will be the following menu items:

* **Dashboard:** An overview page of what is going on in the branch right now
* **Content:** This page is an overview page of created content. From here you can open, create and delete content.
* **Playlists:** A page where you can put together slideshows for playlists.
* **Manage Screens:** On this page you can connect screens to the system and assign them content, as well as a calendar system where you can schedule content.
* **Emergency Slideshows:** A page where you activate an emergency slideshow that overrides what the screens normally play.
* **Documentation:** *(This page)* Documentation page.

![Branch Navigation Menu](/docs/docs_images/en/branch_navbar_en.png)

## Dashboard
This first page that is displayed after opening a branch is the dashboard. On this page, you can see the most recently edited content and playlists, and have a quick access. Along with this, there is an overview of what content is playing on the screens right now and what is planned next.

![Afdelings Navigationsmenu](/docs/docs_images/en/dashboard_en.png)

## Content
This page displays an overview of created content and allows you to create, edit, duplicate or delete content.

### Find existing content
You can search for content by name, mode *(slideshow or interactive)*, aspect ratio *(eg 16:9 or 4:3)*, tags or category. In addition, you can filter by categories and mode in the left side panel. 

![Find Existing Content](/docs/docs_images/en/find_existing_content_en.png)

### Edit existing content
![Edit existing content](/docs/docs_images/en/edit_existing_content_en.png)

#### Edit metadata
To change metadata (e.g. name, category or tags) click the pencil icon next to the field you want to edit. The changes are saved when you confirm the edit.

#### Open content
Click "Open" under Actions to open the content in the editor. The editor is explained in the section [Edit Content.](#07_Edit_Content)

#### Duplicate Content
Click "Duplicate" to make a copy. The new copy is given the same name as the original with "(Copy)" appended.

#### Delete Content
Click "Delete" under Actions and confirm to remove the content. Note: If the content is already assigned to screens, they will become empty when the content is deleted.

### Create Content
Click "Add Content" on the top right to create new content.

![Add content](/docs/docs_images/en/add_content_en.png)

After clicking, a dialog opens with several settings. These settings are explained below:

##### Name content
Enter the name of the content in the "Name" text field.

##### Select mode
Choose between two modes: "Slideshow" and "Interactive". The mode is selected in a dropdown and cannot be changed after creation.

**Slideshow:** In this mode, you build a slideshow with slides, where you insert content, choose order and specify display time for each slide. Read more about slideshow mode in the [Edit Content chapter.](#07_Edit_Content#711-slideshow)

**Interactive:** In this mode you create interactive pages, e.g. for touch screens. Elements can be configured as buttons that navigate between pages. Read more about interactive mode in the [Edit Content chapter.](#07_Edit_Content#712-interactive)

##### Aspect ratio
Select the aspect ratio in which the content should be displayed (e.g. 16:9 for wide format or 9:16 for portrait format). Content must be created with a view to the aspect ratio of the screen(s) that will display the content.

##### Save
Click "Create Content" when you're done. After creation, you get the option to either go directly to the editor or stay on the overview page.

## Playlist
![Playlist view](/docs/docs_images/en/playlists_en.png)

This page is used to create and manage playlists consisting of slideshows.
The purpose is to gather multiple slideshows in a sequence, which can then be assigned to screens or scheduled in schedules.

**Layout and main features**
- The left sidebar displays all created playlists in a list. The "Add Playlist" button at the top opens a modal for creating a new playlist.
- When a playlist is selected, the main area displays the name of the selected playlist and two actions: "Rename Playlist" and "Add content to Playlist".
- If no playlist is selected, a guiding text "No Playlist selected. Please add or select a playlist" is displayed in the main area.

**Editing section**
- When a playlist is selected, you can view and edit the slideshow sequence in a table format. The table displays each row with its progress (slideshow), position, and a column for actions (e.g. remove or move).
- Order can be changed using drag-and-drop in the table — allowing you to adjust the position of each slideshow in the playlist.

## Manage screens
![Manage screens](/docs/docs_images/en/manage_displays_en.png)

The "Manage Displays" page is divided into a sidebar on the left and a calendar on the right. The sidebar is used to create and maintain display groups and displays, while the calendar displays scheduled content for the groups you select.

**Terms**
- A *group* gathers one or more displays that are to display the same content and share the same aspect ratio. You control default content, scheduled playbacks, and metadata at the group level.

- A *display* is the physical client that is registered in OpenStream. The display is associated with a specific aspect ratio, and it is the user's responsibility to enter the correct aspect ratio in OpenStream when the display is registered.
- After a display has been registered, it must be associated with a group in order to display content.

### Sidebar: Groups and Displays
#### Add Display Group
Click **Add Display Group** to create a new display group. In the dialog, you select the name, aspect ratio, and default content. When you click the pencil button in the list of displays, a dialog box opens where you can rename, change format, or adjust default content.

![Add group button](/docs/docs_images/en/add_group_btn_en.png)
![Add group dialog](/docs/docs_images/en/add_group_en.png)

#### Register Screen
Select **Register Screen** to open the registration dialog and copy either the registration URL or API key for external tools like OS2BorgerPC.

![Add screen button](/docs/docs_images/en/register_screen_en.png)
![Add Screen](/docs/docs_images/en/screen_registration_dialog_en.png)

After a screen has been registered, it will automatically appear at the bottom of the left side menu in "Inactive Displays". To give the screen some content, simply drag it into a screen group that has content associated with it.

![Inactive Screens](/docs/docs_images/en/inactive_screen_en.png)

### Default content for groups
- Each group has default content that plays when there are no planned deviations. Choose between individual slideshows/interactive content or a complete slideshow playlist.
- Edit the default content for a group by clicking the pencil icon next to the group.

![Default content](/docs/docs_images/en/edit_group_en.png)

### Schedule content in the calendar
- The calendar fills the main area and shows all scheduled playbacks for the selected groups.
- Use **Add Scheduled Content** button or drag your mouse over the calendar for one-time events on specific dates and times. Choose whether the content should replace the default content or play in combination.
![Scheduled Content Button](/docs/docs_images/en/add_scheduled_content_btn_en.png)
![Scheduled Content](/docs/docs_images/en/add_scheduled_content_modal_en.png)

- Use **Add Recurring Content** button for recurring scheduling, e.g. every Monday 10:00-12:00. Recurring events can be added in combination mode or overwrite mode.
- It is possible to combine multiple items in the calendar at the same time.
![Recurring Content Button](/docs/docs_images/en/recurring_content_en.png)
![Recurring Content](/docs/docs_images/en/recurring_content_modal_en.png)

#### Timezones
When you create a scheduled or recurring playback, you can choose which **timezone** the times apply to. The field defaults to your own current timezone, so you usually do not need to change it. This is useful when you manage screens in other countries: the screen plays the content according to the timezone set on the entry, no matter where you are when you set it up. The calendar shows the timezone of each entry.

### Maintaining Displays
- Existing events can be edited or deleted by clicking on them in the calendar. 
- Select the same aspect ratio on the display and in the group, otherwise the program will block the operation.
- If a display needs to change aspect ratio, remove it from its current group and add it back to "Inactive Displays". When the display is inactive, you can change its aspect ratio.

## Emergency slideshows
The "Emergency Slideshows" page is used to take over the screens when something urgent has to be shown — an evacuation message, a service disruption or another critical announcement. An active emergency slideshow takes priority over both the default content of a display group and everything scheduled in the calendar.

**Terms**
- An *emergency slideshow* is an ordinary slideshow that is marked as an emergency slideshow when it is created. It is that marking which makes it appear in the list on this page.
- An *emergency* is the combination of one emergency slideshow and the display groups it should take over. The emergency is kept even while it is inactive, so the same setup can be reused the next time it is needed.

The page is split in two. On the left you select a slideshow and the display groups it should take over. On the right, "Emergencies Status" lists every emergency that is already configured for the branch.

### Create an emergency slideshow
Click **Create New Emergency Slideshow** above the slideshow list to open the creation dialog. Enter a name, optionally a category and tags, and select the aspect ratio that matches the screens that are going to show the message. After clicking "Create slideshow" you are offered a shortcut straight to the editor, where you build the slideshow exactly like any other content — see [Edit Content](#07_Edit_Content).

A newly created slideshow is empty and unpublished. Remember to press **Publish** in the editor: an unpublished slideshow is marked with "(NOTE: not published)" in the list and cannot be selected for activation, because the screens only ever render the published version.

Since an emergency has to go live without delay, prepare and publish the slideshows you may need in advance. Then activating them is a matter of a few clicks when the situation actually occurs.

### The slideshow list
The **Select Slideshow** list shows every emergency slideshow in the branch along with its aspect ratio. Use "Quick Filter" to search by name or aspect ratio, and "Clear" to empty the search field. Each row has two actions: **Edit** opens the slideshow in the editor, and **Delete** deletes the slideshow itself. **Reload** fetches the list again, for example after a colleague has added a slideshow.

### Activate an emergency slideshow
1. Select a slideshow in the **Select Slideshow** list.
2. Tick the groups that are to be taken over under **Select Display Groups**. "Select all" marks every group currently shown by the filter, and "Clear" removes the selection again. All selected groups must belong to the same branch.
3. Click **Activate** in the upper right corner.

The screens in the selected groups switch over as soon as the activation is registered — you do not have to wait for the next scheduled change. As long as the emergency is active, the default content of the group and all scheduled and recurring playbacks are ignored.

A display group can only show one emergency at a time, so activating an emergency takes over from whichever one was already active on the selected groups. That emergency is switched off completely — including on any other groups it covered — and you are asked to confirm before it happens. The same rule applies to activations from an external system, which get the takeover without being asked.

### Emergencies Status
The panel on the right lists every emergency configured for the branch with its slideshow, the affected display groups and whether it is **Active** or **Inactive**. Each row has the following actions:

- **Deactivate** / **Activate:** Turns the emergency off or on. Deactivating returns the groups to their normal content and keeps the setup in the list for later use.
- **Change:** Opens a dialog where you can swap the slideshow or adjust which display groups the emergency covers.
- **API:** Shows ready-made commands for activating and deactivating this exact emergency from an external system — see the next section.
- **Delete:** Removes the emergency configuration. The slideshow itself is not deleted and can be used in a new emergency later.

Above the list are two branch-wide buttons:

- **Disable All Emergencies:** Ends every active emergency in the branch at once, so nobody has to find them one by one — useful when several were raised, or when an external system activated something you did not set up yourself. You are shown what is about to be switched off and asked to confirm. The button is greyed out when nothing is active.
- **API:** Shows the command that does the same thing from an external system — see the next section.

The list keeps itself up to date: when an emergency changes — whether a colleague did it in another browser or an alarm system did it over the API — the panel updates on its own within a moment. **Refresh** above the list is still there if you want to fetch everything again immediately.

### Activation from an external system
An emergency can also be switched on and off without logging in, for example by an alarm system or a building management system. Click **API** on the row to get the exact commands for that particular emergency, together with the branch API key that they authenticate with. Everything can be copied directly with the copy buttons next to the fields.

Three commands are available:

- **Activate** and **Deactivate** each set the state explicitly. Use these when the external system knows which state it wants — an alarm that only ever raises the emergency, for instance.
- **Toggle on/off** flips whichever state the emergency is in right now, so a single physical button can both raise and end it without keeping track of what the screens are showing. The answer reports the state it ended up in.

The **API** button above the emergency list gives one further command, which ends every active emergency in the branch. It needs no ids — the API key decides which branch is cleared — and it is safe to call when nothing is active.

The API key gives access to the emergencies of the branch, so treat it like a password and only pass it on to systems that are supposed to be able to trigger an emergency.