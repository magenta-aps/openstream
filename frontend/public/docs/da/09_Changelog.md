# Ændringslog
I dette kapitel vises alle de nyeste ændringer og rettelser lavet i OpenStream programmet. Siden opdateres løbende med vores udgivelser og beskriver kort, hvad de indeholder.

<!-- Forslag til næste release changelog - To do - Skal tilrettes og korrekt version og dato skal rettes -->
## [v. 6.16.3] - x-06-2026
- **Nyt udseende af slide editoren:** 
    - Dette introducerer et nyt, opdateret design af slide editor siden. Et nyt panel er blevet tilføjet ved siden af lag panelet til højre, kaldet Element:    
    ![New panel in editor](/docs/docs_images/da/changelog_new_panel_editor_da.png) 
    I dette element panel er alle egenskaberne for det valgte element blevet samlet: Elementets redigeringsmuligheder, stylingsmuligheder samt indstillinger. Før var dette placeret i top-værktøjslinjen, men det kan nu findes i dette panel.   
    Altså betyder det, at du nu kan finde elementets specifikke redigeringsmuligheder under den første sektion i panelet, kaldet elementtypens navn *(eks. Billede)*. Under denne sektion kan du finde alt fra baggrundsfarve til spejl styling under **Stil** sektionen, og til sidste alle indstillingerne, såsom Position og Størrelse eller låsning af elementet i **Indstillinger** sektionen.
    - Udvalget af elementer til at indsætte på slidet er blevet rykket, og kan nu findes ved klik på "+ Tilføj element" i væktøjslinjen i toppen af editoren. Herfra kan du vælge det element, du vil indsætte.
    - Indstilling af slidets visning i editoren (placeret i bunden af slidet) er også blevet opdateret til at gøre brugen af snapping bevægelsen nemmere. Det er nu muligt at se det gældende grid sat på slidet ved tjek af "Vis Gitter" checkboksen *(Hvis snapping bevægelse er valgt)*.   
    ![Updated slide view settings](/docs/docs_images/da/changelog_slide_view_settings_da.png)
    
    Læs dokumentation om alle disse tilføjelser ved [Kapitel 7, Redigér indhold](#07_Edit_Content).

- **Ny dokumentation:** Der findes nu dokumentation for slide editoren (Redigér Indhold), så det er muligt at finde informationer om alle dens funktionaliteter. Dette findes i [Kapitel 7](#07_Edit_Content).

- **Forbedret oplevelse ved Administrer Skærme:** 
    - Nye funktionaliteter er blevet tilføjet til Administrer Skærme siden. Det er nu muligt at markere flere skærme ad gangen, ved at holde control knappen *(ctrl)* eller shift knappen nede samtidig med, at du klikker på de skærme, du vil vælge. Herfra er det muligt at rykke flere skærme til en anden skærmgruppe via drag-and-drop, eller slette skærmene ved at højre klikke og vælge slet. 
    - Det er også muligt at rykke en eller flere skærme til en kollapset skærmgruppe via drag-and-drop, da gruppen vil åbne sig efter du giver slip på skærmen(e).
    - Sidepanelet til venstre, hvori alle skærme og skærmgrupper er vist, kan udvides til at fylde mere i bredden. Dette gøres ved at holde musen over den højre kant af panelet, hvorefter dette ikon vises og musen kan holdes nede for at trække panelet breddere eller kortere:
    ![Manage displays feature](/docs/docs_images/da/changelog_manage_display_sidepanel_da.png)

- **Skjul arrangører eller åbningstider:** Ved **KMD integrationen** er det nu muligt at skjule begivenheder baseret på deres arrangører, på samme måde som det i forvejen er muligt at skjule ud fra begivenhedens titel. Derudover er det ved **DDF Åbningstider** også blevet muligt at skjule bestemte åbningstider ud fra deres navn.

- **Diverse rettelser:** Diverse rettelser og bug-fixes er blevet indført.