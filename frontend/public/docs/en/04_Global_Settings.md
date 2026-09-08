# Global Settings

As an organization administrator, you can access the "Global Settings" page to configure the organization's appearance and resources. Here you can:

* Specify default colors and fonts used when creating content.
* Define the organization's own themes for slide types.
* Create and maintain categories and tags that can be used by the entire organization.
* Create and maintain global templates for sub-organizations to use.
* Manage global media files, e.g. logos.

The changes apply across sub-organisations and departments.

To access global settings, press the "Global Settings" button on the organization overview page.

![Global Settings](/docs/docs_images/en/global_settings_en.png) 

After clicking the button, you will see a new navigation menu with the options:

* Fonts & Color Scheme
* Themes
* Categories & Tags
* Templates
* Media files
* Documentation *(This page)*

By default, you land on the "Fonts & Color Scheme" page.

## Fonts and colors

The **Fonts & Color Scheme** page lets you manage your organization's common fonts and color scheme. The content is divided into two sections: Custom Fonts and Custom Color Scheme. Any fonts and colors you configure here will be available in the organization's content editor.

![Manage Colors and Fonts](/docs/docs_images/en/manage_fonts_and_colors_en.png)  

### Custom Fonts
The **Custom Fonts** section displays all uploaded fonts. Press **+ Add Font** to upload a new font with associated file and font name. Existing fonts can be rearranged via drag-and-drop, changing the order in which they appear inside the editor. Fonts can be edited or deleted via the action buttons *(Pencil icon)*.

Under **Textbox Toolbar Options** you decide which formatting buttons users see in the text editor. Turn bold, italic, or underline on and off so the toolbar matches your organization's fonts.
- If your organization uses fonts with predefined settings, such as italics or bold, bold and italics should be turned off.

**Note** - Avoid naming fonts with numbers and special characters. They will usually work, but certain characters such as '!' or ':' can confuse the browser and interpret the font as a CSS rule by mistake.  

### Custom Color Scheme
In the **Custom Color Scheme** section, the organization's colors are handled. Click **+ Add Color** to add a new color. Colors can either be defined by entering a HEX code, or by using the browser's color picker.

The table with the existing colors provides an overview of the organization's colors, as well as a drag-and-drop function to change the order of the colors. The order in the table determines the order in which colors are displayed in the editor.

Each color can either be of 'Primary' or 'Secondary' type. This can help the users in the organization use the colors for the right purposes.
Colors can be edited or deleted via the action buttons *(Pencil icon)*.  

## Themes

A **theme** is the set of colours and fonts a slide type is drawn with — the page background, the header, the rows, the accent, and the text on each of them. OpenStream ships a number of themes, and on the **Themes** page an organization administrator can define the organization's own, so slide types can be drawn in your own colours and fonts rather than the closest one we happened to include. A theme created here is available to everyone in the organization, on every slide type that takes a theme.

### Creating a theme
Press **+ Add Theme**, give the theme a name and set each colour. Click a colour to pick one from the organization's own palette *(the same colours you manage under [Fonts & Color Scheme](#04_Global_Settings#41-fonts-and-colors))*, or type a hex value for a colour that is not in the palette yet. All colours must be set — a theme is a complete look, not a set of adjustments to an existing one — and the preview at the top of the window shows roughly how a slide will look as you change them.

Existing themes can be rearranged via drag-and-drop, which changes the order they appear in inside the editor, and edited or deleted via the action buttons.

**Note** - Deleting a theme does not change the slides that use it. They fall back to the built-in theme until someone opens them and picks a new one.

### Fonts for each kind of text
Under **Fonts** in the theme window you can choose one of the organization's uploaded fonts for each kind of text: the ordinary text, muted text, header text, section text and accent text. Anything left as the default uses the theme's **default font**, and a theme with no default font set uses OpenStream's own.

This is useful when your organization uses fonts with predefined settings, such as a separate bold or italic file *(see [Custom Fonts](#04_Global_Settings#411-custom-fonts))*. Since each of those is uploaded as its own font, choosing them per kind of text is how a theme gets, for example, a bold heading above a regular body.

### Which themes may be used
The card on the right decides what everyone in the organization can choose from:

- **Built-in themes and your own** *(default)* — everyone can pick from the themes OpenStream ships as well as the ones you have defined.
- **Only your own themes** — the built-in themes are hidden. Slides that were already saved with a built-in theme are redrawn with the theme selected under **Theme to fall back to**, so existing content follows your branding as well. Leave that unset to use the first theme in the list.

**Note** - Choosing **Only your own themes** changes how existing content looks on the screens as soon as it is saved. Switching back restores every slide to the theme it still has saved.

## Categories and Tags

On this page, organization administrators can set up the available categories and tags in the system. Tags are used, for example, in slideshows and uploaded images. Users in the system can only select tags or categories defined here. Each piece of content or image can have one category, but can have multiple tags.

Categories and tags are organised into three separate areas, shown as tabs at the top of the page: **Slideshows**, **Templates** and **Media**. Each area keeps its own categories and tags — those created under **Slideshows** apply to content, those under **Templates** apply to templates, and those under **Media** apply to uploaded media files. Switch tabs to manage each area separately.

![Categories and tags tabs](/docs/docs_images/en/manage_tags_and_cats_tabs_en.png)

To add a category, press **+ Add Category**. Enter the name of the category and press Save. The same goes for tags. To edit a tag or category, press 'Edit' and a dialog box will open where you can enter the new name. To delete a category or tag, press 'Delete'.  

![Categories and tags](/docs/docs_images/en/manage_tags_and_cats_en.png)

## Templates

The global templates are the first step in the process of creating content in OpenStream. Each individual sub-organization relies on the global templates to create their own sub-organization templates. The global templates can be created on this template's page under the global settings. Global templates are available to all sub-organizations and can ensure a common content structure and appearance across the organization. Global templates and the associated features and functions are further described in the section on [Templates](#05_Templates).

## Global media files

On this page, the global media files can be managed. These media files are available to the entire organization, and can for example be logos or common icons that can be used across the organization. As an organization administrator, you can upload, edit and delete global media files and assign them a category and tags.

### Managing media files  

**Upload new media file**  
Click the **+ Upload new media file** button located on the left of the page. This opens a modal window where one or more media files can be selected in the file input field. If multiple files are uploaded at the same time, it is not possible to name them as they will keep their filename instead. These names can be changed later by editing each individual file. When uploading a single media file, the file name can be changed immediately.

It is possible to assign one or more tags and a category to the media files. These can help users in the organization find the correct media files in their content editing. The media file is saved and uploaded by clicking the save button.

**Note** - OpenStream can handle these file formats:  
- PNG, JPEG, JPG, SVG, PDF, WebP
- GIF, MP4, WebM  

![Upload global media files](/docs/docs_images/en/global_media_upload_en.png)  

**Editing existing media files**  
By clicking on the ellipsis sign (the three dots) next to an existing media file, several action options can be seen:  
![Action options for global media file](/docs/docs_images/en/global_media_more_options_en.png) 

Here the file can be edited, previewed or deleted. By clicking on the edit button, it becomes possible to edit the media file's name, tags or categories. Click save to save the media file with the new changes. It is also possible in the editing modal window to delete the file.  

**Media File Preview**  
It is possible to preview the media file in a modal window. In this view, it is possible to see the file with a light or dark background, which can make it easier to see light or transparent files. This can be controlled with the sun and moon icons at the bottom of the window.  
![Preview of media files, light](/docs/docs_images/en/global_media_preview_light_en.png)  
![Preview of media files, dark](/docs/docs_images/en/global_media_preview_dark_en.png) 
It is also possible to play videos in the preview with or without sound.  

### Overview of media files

It is possible to change the overview of all the global media files by using the filtering options on the left of the page.  
* You can search for media files by file name in the search field.  
* The number of results per page can be adjusted using the dropdown field. By default, the amount is adapted to the size of the browser's window.  
* The background can be changed between light and dark by clicking on the sun and moon icons.  
* Filtering can be set on which media files are to be displayed in the overview. This can be done by the file type, categories and tags.  
![Filter options](/docs/docs_images/en/global_media_filtering_en.png) 