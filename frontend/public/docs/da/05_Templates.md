# Skabeloner
I dette kapitel bliver skabelon strukturen i OpenStream præsenteret. Skabeloner eksisterer for at gøre det muligt for en organisation at styre, hvilke layout, der skal være tilgængelige for brugerne at lave indhold ud fra. Dette kan sikre et fælles udseende på tværs af organisationen.

Der findes skabeloner i to niveauer: **Globale** og **Underorganisations skabeloner**.   

## Globale Skabeloner
De globale skabeloner kan laves af organisationsadministratorer på **Skabelon** siden ved de [globale indstillinger](#04_Global_Settings). Disse skabeloner kan benyttes af alle underorganisationerne, og det er ud fra disse, at en underorganisation kan lave underorganisations skabeloner til deres afdelinger.  

For at oprette en global skabelon skal du klikke på **+ Tilføj Skabelon**. Dette åbner et modal vindue, hvor skabelonen kan gives et navn, størrelsesforhold *(eks. 16:9 eller 9:16)*, kategori og tags. Valget af størrelsesforhold afgør, hvilke skærmformater, der kan benytte skabelonen og denne indstilling kan **ikke** ændres efterfølgende.

![Globale skabeloner](/docs/docs_images/da/global_templates_da.png)

## Underorganisations skabeloner
Underorganisations skabeloner kan laves af organisationsadministratorer og Underorganisationsadministrator for hver enkelt underorganisation. Skabelonerne bliver lavet ud fra de globale skabeloner, og afdelingerne skal benytte underorganisations skabelonerne til deres indhold.

Du kan tilgå underorganisation skabeloner ved at klikke på **Administrer Skabeloner** på [organisationsoversigten](#03_Organisation_Overview#32-underorganisationsadministrator-visning). For at oprette en skabelon skal du klikke på **+ Tilføj Skabelon**. Dette åbner et modal vindue, hvor det skal vælges, hvilken global skabelon skabelonen skal bygges ud fra. Derudover kan der gives et navn og varighed til skabelonen. Det er muligt at filtrere udvalget af globale skabeloner ud fra kategori, tags, størrelsesforhold eller ved at søge efter skabelonen.

![Oprettelse af underorganisations skabeloner](/docs/docs_images/da/add_suborg_templates_da.png)

## Fælles funktioner
Ved både globale og underorganisations skabeloner findes der specifikke funktioner, som kun disse kan benytte. Disse bliver præsenteret herunder:  

### Pladsholder elementet
Ved de to typer skabeloner findes en elementtype kaldet pladsholder. Dette element kan bruges til at placere et element på et slide, hvor typen af elementet ikke er fastlagt. Dette giver brugerne af skabelonen mulighed for selv at bestemme hvilket element, der skal benyttes, men hvor placeringen og størrelsen kan bestemmes af administratoren. Se et eksempel på en skabelon, der benytter pladsholder elementer herunder:   
![Pladsholder element](/docs/docs_images/da/placeholder_templates_da.png)

Disse to elementer kan ændres til at være et hvilket som helst element. Det gøres ved at klikke på pladsholder elementet, hvor man derefter kan vælge, hvilket element, der skal tilføjes ved pladsen:  
![Pladsholder element muligheder](/docs/docs_images/da/placeholder_options_templates_da.png)

### Bloker redigering af et elements indstillinger
Det er muligt at låse et elements indstillinger ved oprettelse af en skabelon. Dette forhindrer brugerne af skabelonen i at ændre på indstillingerne. Når denne indstilling er slået til, bliver indstillingsmenuen utilgængelig for brugerne af skabelonen. Dette kan give mening at slå til, hvis det ikke skal være muligt for brugerne at ændre, slette eller rykke på elementet.    
![Bloker redigering af indstillinger](/docs/docs_images/da/blocking_settings_templates_da.png)  
Læs mere om de andre typer element indstillinger i kapitlet "Redigér indhold" under [Element indstillinger](#07_Edit_Content).

### Kategorier og tags ved skabeloner
Det er muligt at tilknytte en kategori og én eller flere tags til en skabelon. Det kan gøre det nemmere for brugerne i organisationen at identificere og finde skabelonen. Kategori og tags kan ved begge typer skabeloner gives ved redigering af skabelonen efter oprettelsen, eller for de globale skabeloner ved oprettelsen af skabelonen. Ved klik på redigerings ikonet ved en skabelon åbner et modal vindue, hvori det er muligt at redigere navnet, kategorien og/eller tags for skabelonen.  
![Kategorier og tags, skabeloner](/docs/docs_images/da/edit_templates_da.png)  

### Sletning og redigering af skabeloner
En skabelon kan slettes ved klik på slet-ikonet ved skabelonen *(skraldespand ikon)*. Dette fjerner skabelonen fra organisationen eller underorganisationen, men fjerner **ikke** det allerede eksisterende indhold, der er baseret på skabelonen. Ved redigering af en skabelon slår ændringerne af samme grund heller ikke igennem på det allerede eksisterende indhold, der benytter skabelonen.  

### Filtrering og sortering af skabeloner
Hvis du har mange skabeloner, så kan det være rart at filtrere eller sortere overblikket over skabelonerne, som ses i venstre side. Dette kan gøres efter kategori, tags eller størrelsesforhold. De valgte filtreringsmuligheder ses som pille-elementer, der kan fjernes ved klik på kryds-ikonerne. Det er også muligt at søge efter en skabelon. Der kan sorteres i skabelonerne efter navn, kategori eller tags *(A-Å eller Å-A)* og ved oprettelses eller redigerings dato *(Nyest til ældst eller omvendt)*.  
![Filtrering af skabeloner](/docs/docs_images/da/filter_templates_da.png) 