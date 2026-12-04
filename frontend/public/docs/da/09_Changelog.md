# Ændringslog
I dette kapitel vises alle de nyeste ændringer og rettelser lavet i OpenStream programmet. Siden opdateres løbende med vores udgivelser og beskriver kort, hvad de indeholder.

## [v. 7.18.1] - 04-12-2026
- **Rettelser til tabel elementet:**
    - Ændringer i tabellens celler bliver nu altid gemt. Før kunne autogem nogle gange overse en ændring, så teksten forsvandt igen, når siden blev genindlæst, eller når slideshowet blev udgivet.
    - Linjeskift, som du skriver i en celle med **Enter**, bliver nu gemt og vist, både i editoren og på skærmene. Før blev linjerne sat sammen til én linje.
    - Tabeller ser nu ens ud i editoren og på skærmene. Når **Cellestørrelse** er sat til **Lige**, er overskriftsrækken nu kun så høj som dens tekst, og de øvrige rækker deler resten af højden ligeligt. En række med meget tekst får præcis den plads, teksten skal bruge, uden ekstra tomrum. Før kunne overskriftsrækken være højere på skærmene end i editoren, og rækker med meget tekst kunne få ekstra tomrum, især på Firefox.

- **Bemærk ved eksisterende tabeller:** Tabeller, hvor **Cellestørrelse** er sat til **Lige**, kan se en smule anderledes ud på skærmene end før, typisk med en lavere overskriftsrække og lidt højere rækker under den. Indholdet i tabellerne er ikke ændret.

## [v. 7.17.0] - 02-11-2026
- **Tidspunktindstilling ved slide aktivering:** Ved slide aktiveringsindstillingerne under de enkelte slides i et slideshow er det nu muligt at tilføje specifikke tidspunkter på dagen, hvor et slide skal aktiveres/deaktiveres, når Engangsaktivering er valgt. Før var det kun muligt at vælge hele dage, men nu er det muligt at tilføje tidspunkter også.

- **Diverse rettelser:** En række fejlrettelser og forbedringer er blevet implementeret, med fokus på optimering ved multi-upload af mediefiler og HTML-escaping.

## [v. 7.16.0] - 20-10-2026
- **Ny widget - Nedtælling:** En ny widget er blevet tilføjet til udvalget af integrationer og widgets. Nedtælling giver dig mulighed for at vise en nedtælling til en valgt dato og tid, og viser en besked, når nedtællingen er slut. Eksempelvis kunne det være en nedtælling til et kommende arrangement eller en årlig begivenhed som nytår. Læs mere om den nye widget [her.](#07_Edit_Content#73310-nedtlling)

- **Diverse rettelser:** En række fejlrettelser og forbedringer er blevet implementeret, med fokus på copy/paste af tekst i tekstbokse og validering af mediefilnavne.

## [v. 7.15.0] - 19-10-2026
- **Temaer til integrationer og widgets:** Alle integrationer og widgets, såsom kalendere, bookinglister, DDF-Events, åbningstider, nyhedsfeeds og nyhedstickeren, deler nu de samme temaer. I stedet for at hver integration og widget har deres egne farveindstillinger, vælger du nu blot et **Tema** i integrationens indstillinger. Der er 15 temaer at vælge imellem, for eksempel **Mørk**, **Lys**, **Papir**, **Nordisk** og **Solnedgang**. Da temaerne er de samme for alle integrationer og widgets, er det nemt at give alle slides i et slideshow det samme udseende.

- **Nemmere tekststørrelse:** Integrationer og widgets har nu en fælles indstilling for **Tekststørrelse** med seks trin, fra **Ekstra lille** til **Meget stor**. Når du ændrer tekststørrelsen, skaleres al tekst på sliden, mens overskrifter altid forbliver større end resten af teksten. Et trin betyder det samme på alle integrationer og widgets, så "Stor" ser ens ud overalt.

- **Tekstfarve til ur og dato:** Ur og dato widgets har ingen baggrund selv, så i stedet for et tema vælger du nu en **Tekstfarve** blandt din organisations egne farver.

- **Bemærk ved eksisterende slides:** De gamle indstillinger for farver og skriftstørrelse ved integrationer og widgets er blevet erstattet af temaer og tekststørrelser. Eksisterende slides har fået et tilsvarende tema, men nogle kan se en smule anderledes ud end før. Vi anbefaler, at du gennemgår dine slides og vælger et andet tema eller en anden tekststørrelse, hvis det er nødvendigt.

- **Rettelser til integrationer og widgets:**
    - Bjælken nederst med information om arrangementet i **DDF Events** vises igen, når sliden er i portrætformat, og dens tekst og QR-kode følger nu den valgte tekststørrelse.
    - QR-koden i **DDF Events** tegnes nu i temaets farver, så den også er synlig på mørke temaer.
    - Titler og datoer på arrangementer i **DDF Events** fortsætter nu på en ny linje i stedet for at blive skåret af, og arrangementets korte beskrivelse vises nu. I portrætformat kan du vælge, hvor mange linjer titlen og beskrivelsen må fylde, med indstillingerne **Afkort titlen efter linje** og **Afkort beskrivelsen efter linje**. På den måde bestemmer du selv, om længere tekst skal vises helt eller afkortes.

- **Ny dokumentation:** Der er blevet tilføjet dokumentation til alle de tilgængelige integrationer og widgets*. Dette kan findes her: [Integrationer og widgets](#07_Edit_Content#733-integrationer-og-widgets).

***OBS:** Gælder ikke de integrationer, der kun er tilgængelig for udvalgte kunder. Kun de integrationer og widgets, der er tilgængelige for alle brugere har dokumentation.

- **Justerbar indholdsfortegnelse:** Det er nu muligt at trække i indholdsfortegnelsen i dokumentationen, så den bliver breddere og mere overskuelig.

- **Diverse rettelser:** En række fejlrettelser og forbedringer er blevet implementeret.

## [v. 7.13.2] - 10-09-2026
- **Samtidig redigering i realtid:** Du kan nu redigere en slide sammen med dine kolleger på samme tid. Du kan se, hvem der ellers er i editoren, og et element, som en anden er i gang med at redigere, bliver låst, så jeres ændringer ikke støder sammen. En bjælke for forbindelsesstatus fortæller dig, hvis du mister eller genvinder din forbindelse, og fortryd/gentag tager højde for andres ændringer. Læs mere om [samtidig redigering](#07_Edit_Content#712-samtidig-redigering).

- **Nødslideshows:** En ny side, **Nødslideshows**, gør det muligt at overtage én eller flere skærmgrupper med en akut meddelelse. Et aktivt nødslideshow tilsidesætter både gruppens standardindhold og alt, hvad der er planlagt i kalenderen, og skærmene skifter over med det samme. Nødslideshows oprettes og bevares på deres egen side, de kan deaktiveres og genbruges senere, og hver nødsituation kan også slås til og fra af et eksternt system såsom et alarmsystem med færdige kommandoer fra **API**-knappen — heriblandt en enkelt kommando, der vender den nuværende tilstand, så én fysisk knap både kan udløse og afslutte en nødsituation. En skærmgruppe viser kun én nødsituation ad gangen, så når man aktiverer en, overtager den fra den, der i forvejen var aktiv på de grupper, og en **Deaktivér alle nødsslideshows**-knap afslutter alle aktive nødsituationer i afdelingen på én gang. Listen opdaterer sig også selv, når en kollega eller et eksternt system ændrer noget. Læs mere om [Nødslideshows](#06_Branch_Subpages#66-ndslideshows).

- **Udgiv og versionér slideshows:** Et slideshow har nu en aktiv arbejdskopi, der er adskilt fra det, skærmene viser. Dine ændringer går først i luften, når du trykker **Udgiv**, så du kan arbejde på et slideshow uden at påvirke skærmene, før du er klar. Et nyt panel, **Udgiv & versioner**, viser, hvornår slideshowet sidst blev udgivet, og indeholder en liste over tidligere versioner, som du til enhver tid kan gendanne. Læs mere under [Udgiv og versioner](#07_Edit_Content#713-udgiv-og-versioner).

- **Live-forhåndsvisninger i hele programmet:** Du kan nu se en live-forhåndsvisning af dit indhold uden at skulle åbne det. Oversigterne Administrer indhold og Administrer skabeloner viser et forhåndsvisningspanel for det valgte slideshow eller den valgte skabelon, og slideshow-vælgeren og playliste-siden forhåndsviser, hvad der rent faktisk afspilles. Hver tidligere version i panelet Udgiv & versioner har nu en **Forhåndsvis**-knap, så du kan tjekke en version, før du gendanner den. På Administrer skærme viser redigeringsvinduet ved en skærm en live **Afspiller nu**-forhåndsvisning af det skærmen viser lige nu.

- **Nyt design af skabelonredigering:** Slide-skabeloner åbnes nu én ad gangen i deres egen editor i stedet for at redigere alle skabeloner på én gang. Siden Administrer skabeloner er blevet en oversigt, hvorfra du åbner en enkelt skabelon, hver skabelon har sin egen adresse, så du kan linke direkte til den, og skabeloner kan redigeres samtidigt ligesom slides.

- **Skabelonlåse:** Det er nu muligt at låse en global eller underorganisationsskabelon yderligere ved at låse diverse slide indstillinger. Dette inkludere baggrunds-, margin- og bevægelsesindstillinger, så skabelonen kan blive endnu mere fastlåst af administratorerne. Læs mere om dette ved [Skabelonlåse](#05_Templates#543-skabelonlse). 

- **Tidszoner for planlagt og tilbagevendende indhold:** Når du planlægger indhold, kan du nu vælge, hvilken tidszone det gælder i, med din egen som standard. Det er nyttigt, når du administrerer skærme i andre lande: skærmen afspiller indholdet efter den tidszone, der er sat på posten, uanset hvor du selv befinder dig. Kalenderen viser tidszonen for hver post. Læs mere om [tidszoner](#06_Branch_Subpages#6531-tidszoner).

- **Nyt Iframe element:** Et nyt element, **Iframe**, indlejrer en hjemmeside direkte på slidet med browserens egen iframe. Modsat **Integreret Webside**, der kun vises i OpenStream desktop-appen, vises Iframe elementet alle steder — i editoren, i forhåndsvisninger og på alle skærme. Adressen indtastes i element-panelet, og du kan skifte mellem de to elementtyper via **Skift Element Type**, hvis en hjemmeside ikke tillader at blive indlejret. Læs mere i [Redigér indhold](#07_Edit_Content#73-elementer).

- **Hurtigere tilføjelse af elementer:** Værktøjslinjen i editoren har nu ét-kliks knapper til de mest brugte elementer — Tekstboks, Billede, Video og Integration — ved siden af den eksisterende **Flere elementer**-knap, så du kan tilføje et almindeligt element uden at åbne vælgeren.

- **Smarte justeringsguider:** Når du trækker eller ændrer størrelse på et element, snapper det nu til kanterne og midten af de øvrige elementer og selve slidet, og guidelinjer viser, hvad det flugter med — ligesom i Figma eller PowerPoint. Hold **Alt** nede, mens du trækker, for at slå guiderne fra. Markeringshåndtagene beholder desuden samme størrelse på skærmen, uanset hvor langt du zoomer ind. Læs mere om [Smarte justeringsguider](#07_Edit_Content#781-smarte-justeringsguider).

- **Nyt panel til slideindstillinger:** Snap- og gitterkontrollerne ligger nu i deres eget panel, **Slideindstillinger**, hvor du vælger mellem **Fri**, **Pixel-snap** og **Gitter** bevægelse, sætter en **slidemargin** for at holde elementerne inden for et sikkert område og viser eller skjuler gitterlinjerne. Et nyt afkrydsningsfelt **Aktivér/deaktivér margener** håndhæver marginen i alle bevægelsestilstande — også **Fri** — så du kan bevæge elementerne frit, mens de stadig holdes inden for marginen.

- **Kategorier og tags til skabeloner:** Globale- og underorganisationsskabeloner kan nu få en kategori og tags, ligesom indhold, hvilket gør dem nemmere at finde og filtrere på siden Administrer skabeloner.

- **Underorganisationsindstillinger:** Hver underorganisation har nu sit eget **Underorganisationsindstillinger**-område, som tilgås fra organisationsoverblikket. Herfra kan underorganisations- og organisationsadministratorer administrere underorganisationens egne skabeloner, kategorier og tags samt mediefiler ét sted med en fælles navigation mellem de tre sider.

- **Separate kategorier og tags pr. område og pr. underorganisation:** Kategorier og tags holdes nu adskilt for **Slideshows**, **Skabeloner** og **Medier**, hver på sin egen fane, så hvert område har sit eget ordforråd. Ud over organisationens fælles kategorier og tags kan hver underorganisation definere sine egne. Kategorier og tags på organisationsniveau vises stadig til reference.

- **Sprog og brugerindstillinger:** I brugermenuen placeret øverst til højre i navigationen *(ikke synlig fra dokumentationens navigation)*, finder du nu indstillinger til sproget i OpenStream. Dit valgte sprog vil blive husket til næste gang du logger ind, og standard sproget er sat til engelsk. I brugermenuen er det også muligt at finde et link til brugerindstillingerne. **OBS:** Dette link vil kun være synligt, hvis din organisation er sat op af os i OpenStream teamet til at tillade brugerindstillinger. Da nogle organisationer benytter en IdP *(identitetsudbyder)* til login i OpenStream, vil ændring af mail, password og navn ikke være muligt, og derfor vil linket til brugerindstillinger ikke være synligt. Læs mere om [Bruger menuen og sprog](#08_User_Menu). 

- **Diverse rettelser:** En række stabilitetsforbedringer og fejlrettelser, primært omkring samtidig redigering og lagring.

## [v. 7.0.0] - 02-06-2026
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