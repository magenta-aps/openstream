# Templates
In this chapter, the template structure in OpenStream is presented. Templates exist to enable an organization to control which layouts should be available for users to create content from. This can ensure a common look across the organization.

There are two levels of templates: **Global** and **Sub-organization templates**.  

## Global Templates
The global templates can be created by organization administrators on the **Template** page at the [global settings](#04_Global_Settings). These templates can be used by all the sub-organizations, and it is based on these that a sub-organization can create sub-organization templates for their branches.  

To create a global template, click **+ Add Template**. This opens a modal window where the template can be given a name and an aspect ratio *(eg 16:9 or 9:16)*, category and tags. The choice of aspect ratio determines which screen formats can use the template and this setting can **not** be changed afterwards. *(Read more about categories and tags at [Categories and tags for templates](#543-categories-and-tags-for-templates).)*  

![Global templates](/docs/docs_images/en/global_templates_en.png)  

## Sub-organization templates
Sub-organization templates can be created by organization administrators and the Sub-organization Administrator for each sub-organization. The templates are created based on the global templates, and branches must use the sub-organization templates for their content.

You can access sub-organization templates by clicking **Manage Templates** on the [organization overview](#03_Organisation_Overview#32-sub-organization-administrator-view). To create a template, click **+ Add Template**. This opens a modal window where you give the template a name and select which global template it should be based on.

![Creating sub-organization templates](/docs/docs_images/en/add_suborg_templates_en.png)  

## The template overview and editor
The **Manage Templates** page is an overview of all your templates, shown as a searchable table that lists each template's name, category, tags and aspect ratio. You no longer edit all templates together on one page — instead you open **one template at a time** in its own editor.

To open a template, click it in the overview (or use its **Open**/edit action). Each template has its own address, so you can bookmark a single template or share a direct link to it. To return to the overview, click on **Content** in the navigation menu.

When you select a template in the overview, a **preview panel** shows a live preview of it alongside its name, category, tags and aspect ratio, so you can see what a template looks like before opening it. This works for global and sub-organization templates.

The template editor works just like the content editor described in the [Edit Content chapter](#07_Edit_Content), with the additional template-only features described below. Like slides, **templates can be edited collaboratively** — several people can work in the same template at once, see who else is present, and have elements lock while someone else is editing them. Read more under [Collaborative editing](#07_Edit_Content#712-collaborative-editing).

## Common functions
Both global and sub-organization templates have specific functions that only these can use. These are presented below: 

### Placeholder element
Both types of templates have an element type called placeholder. This element can be used to place an element on a slide where the type of the element is not specified. This gives users of the template the opportunity to decide for themselves which element to use, but the location and size can be determined by the administrator. See an example of a template that uses placeholder elements below:  
![Placeholder element](/docs/docs_images/en/placeholder_templates_en.png)  

These two elements can be changed to become any element. This is done by clicking on the placeholder element, where you can then choose which element to add in the placeholder:  
![Pladsholder element muligheder](/docs/docs_images/en/placeholder_options_templates_en.png)  

### Block editing of an element's settings
It is possible to lock the settings of an element when creating a template. This prevents users of the template from changing the settings. When this setting is enabled, the settings menu becomes inaccessible to users of the template. This makes sense to enable if it should not be possible for users to change, delete or move the element.  
![Block editing of settings](/docs/docs_images/en/blocking_settings_templates_en.png)  
Read more about the other types of element settings in the "Edit content" chapter under [Element settings](#07_Edit_Content).  

### Template Locks
For both global and sub-organization templates, it is possible to lock the template's slide settings. This includes locking background, margin, and movement settings. This allows you to lock the template so that users work with the slide exactly as you intend. Once a setting is defined for a global template, it cannot be changed when that template is used for a sub-organization template. The template lock settings are located at the bottom of the slide settings panel:   
![Template locks](/docs/docs_images/en/template_locks_en.png)   

Available lock settings:   
**Background:**   
- **Lock background color:** Locks the set background color.
- **Lock background image:** Locks the set background image.   

**Margins:**   
- **Force enable margins:** Forces template users to have margins enabled *(**Note**: It is still possible to resize the margins if the next setting is not enabled)*.
- **Lock margin settings:** Locks the set margins *(**Note**: It is still possible to disable margins if the previous setting is not enabled)*.

**Movement:**   
- **Allowed movement modes (Free, Pixel-snap, and Grid):** The movement modes allowed in the template. For example, if a Grid layout is used and must not be disrupted, then Free and Pixel-snap should be disabled as allowed movement modes.
- **Lock pixel snap step:** Locks the set pixel-snap setting *(**Note**: If other movement modes are allowed, template users can bypass the pixel-snap settings by using a different movement mode)*.
- **Lock grid settings:** Locks the grid settings *(**Note**: If other movement modes are allowed, template users can bypass the pixel-snap settings by using a different movement mode)*.

### Categories and tags for templates
You can assign a category and one or more tags to **Global and sub-organization templates**, just like for content. This makes it easier to identify and find a template.

- **When creating:** the create-template modal includes a **Category** dropdown and a **Tags** selector.
- **Afterwards:** in the Manage Templates overview, each template's row shows its category and tags. Click the **edit (pencil) icon** next to the Category or Tags cell to change them.

![Categories and tags, templates](/docs/docs_images/en/edit_templates_en.png) 

### Deleting and editing templates
A template can be deleted by clicking the delete icon next to the template *(trash can icon)* in the overview, after which you confirm the deletion. This removes the template from the organization or sub-organization, but it **does not** remove the existing content that is based on the template. For the same reason, when editing a template, the changes do not affect the existing content that is already based on the template.  

To edit a template, open it from the overview as described in [The template overview and editor](#53-the-template-overview-and-editor).

### Finding and sorting templates
If you have a lot of templates, you can quickly find the one you need from the overview table. Use the search field at the top to search by name, category, aspect ratio or tags. You can also sort the table by clicking a column heading — for example **Name**, **Category** or **Aspect ratio** — and click again to reverse the order. For global and sub-organization templates, the sidebar also has a **Filter by Categories** section: tick one or more categories to show only the matching templates.

