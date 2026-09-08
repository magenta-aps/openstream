# Globale Indstillinger

Som organisationsadministrator kan du tilgå siden "Globale indstillinger" for at konfigurere organisationens fælles udseende og ressourcer. Her kan du:

* Angive standardfarver og skrifttyper, der anvendes ved oprettelse af indhold.
* Oprette organisationens egne temaer til slidetyper.
* Oprette og vedligeholde kategorier og tags, der kan anvendes af hele organisationen.
* Oprette og vedligeholde globale skabeloner, som underorganisationer kan bruge.
* Administrere globale mediefiler, fx logoer.

Ændringerne gælder på tværs af underorganisationer og afdelinger.

For at tilgå globale indstillinger, tryk på knappen "Globale Indstillinger" ved organisationens oversigtsside. 

![Globale Indstilinger](/docs/docs_images/da/global_settings_da.png)

Efter at have trykket på knappen, vil du se en ny navigationsmenu med mulighederne:

* Skrifttyper og farver
* Temaer
* Kategorier og tags
* Skabeloner
* Mediefiler
* Dokumentation *(Denne side)*

Som standard lander du på siden "Skrifttyper og farver".


## Skrifttyper og farver

Siden **Skrifttyper og farver** lader dig administrere organisationens fælles skrifttyper og farveskema. Indholdet er opdelt i to sektioner: Brugerdefinerede Skrifttyper og Brugerdefinerede Farver. Alle skrifttyper og farver, du konfigurerer her, bliver tilgængelige i organisationens indholdsredigering.

![Skrifttyper og farver side](/docs/docs_images/da/manage_fonts_and_colors_da.png)

### Brugerdefinerede Skrifttyper
Sektionen **Brugerdefinerede Skrifttyper** viser alle uploadede skrifttyper. Tryk på **Tilføj Skrifttype** for at uploade en ny skrifttype med tilhørende fil og visningsnavn. Eksisterende skrifttyper kan omarrangeres via drag-and-drop, hvilket ændrer den rækkefølge, de bliver vist i inde i editoren. Skrifttyper kan redigeres eller slettes via handlingsknapperne *(Blyant ikonet)*.

Under **Tekstboks værktøjslinjeindstillinger** bestemmer du, hvilke formateringsknapper brugerne ser i teksteditoren. Slå fed, kursiv eller understregning til og fra, så værktøjslinjen matcher organisationens skrifttyper.
- Hvis jeres organisation bruger skrifttyper med prædefinerede indstillinger, såsom kursiv eller fed tekst, bør fed tekst og kursiv slås fra.

**Bemærk** - Undgå helst at navngive skrifttyper med tal og specialtegn. De vil oftest virke, men visse tegn såsom '!' eller ':' kan godt forvirre browseren og fortolke skrifttypen som en CSS regel ved en fejl.

### Brugerdefinerede Farver
I **Brugerdefinerede Farver** sektionen håndteres organisationens farver. Klik på **Tilføj Farve** for at tilføje en ny farve. Farver kan enten defineres ved at indtaste en HEX kode, eller ved at bruge browserens farvevælger.

Tabellen med de eksiterende farver giver en oversigt over organisationens farver, samt en drag-and-drop funktion til at ændre rækkefølgen af farverne. Rækkefølgen i tabellen afgør hvilken rækkefølge farver bliver vist i editoren.

Hver farve kan enten have typen 'Primær' eller  'Sekundær'. Dette kan hjælpe brugerne i organisationen med at benytte farverne til de rigtige formål.
Farver kan redigeres eller slettes via handlingsknapperne *(Blyant ikonet)*.

## Temaer

Et **tema** er det sæt af farver og skrifttyper, som en slidetype tegnes med — sidens baggrund, sidehovedet, rækkerne, accenten og teksten på hver af dem. OpenStream leveres med en række temaer, og på siden **Temaer** kan en organisationsadministrator oprette organisationens egne, så slidetyper kan tegnes i jeres egne farver og skrifttyper i stedet for det indbyggede tema, der lignede mest. Et tema oprettet her er tilgængeligt for alle i organisationen på alle slidetyper, der bruger et tema.

### Oprettelse af et tema
Tryk på **Tilføj tema**, giv temaet et navn og angiv hver farve. Klik på en farve for at vælge fra organisationens egen palet *(de samme farver, som du administrerer under [Skrifttyper og farver](#04_Global_Settings#41-skrifttyper-og-farver))*, eller indtast en hex-værdi for en farve, der endnu ikke findes i paletten. Alle farver skal angives — et tema er et helt udseende og ikke et sæt justeringer af et eksisterende — og forhåndsvisningen øverst i vinduet viser cirka, hvordan et slide kommer til at se ud, mens du ændrer dem.

Eksisterende temaer kan omarrangeres via drag-and-drop, hvilket ændrer den rækkefølge, de vises i inde i editoren, og de kan redigeres eller slettes via handlingsknapperne.

**Bemærk** - Sletning af et tema ændrer ikke de slides, der bruger det. De falder tilbage til det indbyggede tema, indtil nogen åbner dem og vælger et nyt.

### Skrifttyper til hver slags tekst
Under **Skrifttyper** i temavinduet kan du vælge en af organisationens uploadede skrifttyper til hver slags tekst: den almindelige tekst, dæmpet tekst, sidehovedtekst, sektionstekst og accenttekst. Alt, der står som standard, bruger temaets **standardskrifttype**, og et tema uden standardskrifttype bruger OpenStreams egen.

Det er nyttigt, når jeres organisation bruger skrifttyper med prædefinerede indstillinger, såsom en separat fed eller kursiv fil *(se [Brugerdefinerede Skrifttyper](#04_Global_Settings#411-brugerdefinerede-skrifttyper))*. Da hver af dem uploades som sin egen skrifttype, er valg pr. slags tekst måden, et tema for eksempel får en fed overskrift over en almindelig brødtekst.

### Hvilke temaer må bruges
Kortet til højre bestemmer, hvad alle i organisationen kan vælge imellem:

- **Indbyggede temaer og jeres egne** *(standard)* — alle kan vælge mellem de temaer, OpenStream leveres med, og dem I har oprettet.
- **Kun jeres egne temaer** — de indbyggede temaer skjules. Slides, der allerede var gemt med et indbygget tema, tegnes med temaet valgt under **Tema der faldes tilbage til**, så eksisterende indhold også følger jeres branding. Lad feltet stå tomt for at bruge det første tema på listen.

**OBS:** Valget **Kun jeres egne temaer** ændrer, hvordan eksisterende indhold ser ud på skærmene, så snart det er gemt. Skifter I tilbage, vender hvert slide tilbage til det tema, det stadig har gemt.

## Kategorier og tags

På denne side kan organisationsadministratorer opsætte de tilgængelige kategorier og tags i systemet. Tags bruges eksempelvis i slideshows og uploadede billeder. Brugere i systemet kan kun vælge tags eller kategorier, der er defineret her. Hvert stykke indhold eller billede kan have én kategori, men kan have flere tags.

Kategorier og tags er inddelt i tre separate områder, der vises som faner øverst på siden: **Slideshows**, **Skabeloner** og **Medier**. Hvert område har sine egne kategorier og tags — dem, du opretter under **Slideshows**, gælder for indhold, dem under **Skabeloner** gælder for skabeloner, og dem under **Medier** gælder for uploadede mediefiler. Skift fane for at administrere hvert område for sig.

![Categories and tags tabs](/docs/docs_images/da/manage_tags_and_cats_tabs_da.png)

For at tilføje en kategori, tryk på **+ Tilføj Kategori**. Indtast navnet på kategorien og tryk på Gem. Det samme gælder for tags. For at redigere et tag eller en kategori, tryk på 'Rediger', og en dialogboks vil åbne, hvor du kan indtaste det nye navn. For at slette en kategori eller et tag, tryk på 'Slet'.

![Kategorier og tags](/docs/docs_images/da/manage_tags_and_cats_da.png)

## Skabeloner

De globale skabeloner er det første skridt i processen for at lave indhold i OpenStream. Hver enkel underorganisation er afhængig af de globale skabeloner, for at kunne skabe deres egne underorganisations skabeloner. De globale skabeloner kan skabes på denne skabelons side under de globale indstillinger. Globale skabeloner er tilgængelige for alle underorganisationer, og kan sikre en fælles indholdsstruktur og udseende på tværs af organisationen. Globale skabeloner og de tilhørende features og funktioner bliver yderligere beskrevet i afsnittet om [Skabeloner](#05_Templates).

## Globale mediefiler

På denne side kan de globale mediefiler administreres. Disse mediefiler er tilgængelige for hele organisationen, og kan eksempelvis være logo'er eller fælles ikoner, der kan benyttes på tværs af organisationen. Som organisationsadministrator kan du uploade, redigere og slette globale mediefiler, og tildele dem en kategori og tags.

### Administrering af mediefiler  

**Upload ny mediefil**  
Klik på **+ Upload ny mediefil** knappen, der befinder sig til venstre på siden. Dette åbner et modal vindue, hvor én eller flere mediefiler kan vælges i fil inputfeltet. Hvis der uploades flere filer på samme tid, er det ikke muligt at navngive dem, da de i stedet vil beholde deres filnavn. Disse navne kan ændres bagefter, ved at redigere hver enkel fil. Ved upload af en enkelt mediefil kan filnavnet ændres med det samme.

Det er muligt at tildele mediefilerne et eller flere tags og en kategori. Disse kan hjælpe brugerne i organisationen til at finde de korrekte mediefiler i deres redigering af indhold. Mediefilen gemmes og uploades ved klik på gem knappen.

**Bemærk** - OpenStream kan håndtere disse filformater:  
- PNG, JPEG, JPG, SVG, PDF, WebP
- GIF, MP4, WebM

![Upload globale mediefiler](/docs/docs_images/da/global_media_upload_da.png)  

**Redigering af eksisterende mediefiler**  
Ved at klikke på ellipse tegnet (de tre prikker) ved en eksisterende mediefil, kan flere handlings muligheder ses:
![Handlings muligheder for global mediefil](/docs/docs_images/da/global_media_more_options_da.png) 

Her kan filen redigeres, forhåndsvises eller slettes. Ved klik på redigerings knappen, bliver det muligt at redigere mediefilens navn, tags eller kategorier. Klik på gem for at gemme mediefilen med de nye ændringer. Det er også muligt i redigerings modal vinduet at slette filen. 

**Forhåndsvisning af mediefil**  
Det er muligt at se en forhåndsvisning af mediefilen i et modal vindue. I denne visning er det muligt at se filen med en lys eller mørk baggrund, hvilket kan gøre det nemmere at se lyse eller gennemsigtige filer. Dette kan styres med sol og måne ikonerne i bundet af vinduet.  
![Forhåndsvisning af mediefil lys](/docs/docs_images/da/global_media_preview_light_da.png)  
![Forhåndsvisning af mediefil mørk](/docs/docs_images/da/global_media_preview_dark_da.png)  
Det er også muligt at afspille videoer i forhåndsvisningen med eller uden lyd.  

### Overblik over mediefiler

Det er muligt at ændre overblikket over alle de globale mediefiler, ved at benytte filtrerings mulighederne til venstre på siden.  
* Der kan søges efter mediefiler ved filnavn i søgefeltet.  
* Antallet af resultater per side kan justeres ved brug af dropdown feltet. Som standard vises der et antal, der er tilpasset størrelsen af browserens vindue.  
* Baggrunden kan skiftes mellem lys og mørk, ved klik på sol og måne ikonerne.  
* Der kan sættes filtering på hvilke mediefiler, der skal vises i overblikket. Dette kan ske ved filtypen, kategorier og tags.  
![Filtrerings muligheder](/docs/docs_images/da/global_media_filtering_da.png) 
