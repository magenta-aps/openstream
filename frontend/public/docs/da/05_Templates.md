# Skabeloner
I dette kapitel bliver skabelon strukturen i OpenStream præsenteret. Skabeloner eksisterer for at gøre det muligt for en organisation at styre, hvilke layout, der skal være tilgængelige for brugerne at lave indhold ud fra. Dette kan sikre et fælles udseende på tværs af organisationen.

Der findes skabeloner i to niveauer: **Globale** og **Underorganisations skabeloner**.   

## Globale Skabeloner
De globale skabeloner kan laves af organisationsadministratorer på **Skabelon** siden ved de [globale indstillinger](#04_Global_Settings). Disse skabeloner kan benyttes af alle underorganisationerne, og det er ud fra disse, at en underorganisation kan lave underorganisations skabeloner til deres afdelinger.  

For at oprette en global skabelon skal du klikke på **+ Tilføj Skabelon**. Dette åbner et modal vindue, hvor skabelonen kan gives et navn og et størrelsesforhold *(eks. 16:9 eller 9:16)*, kategori og tags. Valget af størrelsesforhold afgør, hvilke skærmformater, der kan benytte skabelonen og denne indstilling kan **ikke** ændres efterfølgende. *(Læs mere om kategorier og tags ved [Kategorier og tags ved skabeloner](#543-kategorier-og-tags-ved-skabeloner).)*

![Globale skabeloner](/docs/docs_images/da/global_templates_da.png)

## Underorganisations skabeloner
Underorganisations skabeloner kan laves af organisationsadministratorer og underorganisationsadministrator for hver enkelt underorganisation. Skabelonerne bliver lavet ud fra de globale skabeloner, og afdelingerne skal benytte underorganisations skabelonerne til deres indhold.

Du kan tilgå underorganisation skabeloner ved at klikke på **Underorganisationsindstillinger** på [organisationsoversigten](#03_Organisation_Overview#32-underorganisationsadministrator-visning). For at oprette en skabelon skal du klikke på **+ Tilføj Skabelon**. Dette åbner et modal vindue, hvor du giver skabelonen et navn og vælger, hvilken global skabelon den skal bygges ud fra.

![Oprettelse af underorganisations skabeloner](/docs/docs_images/da/add_suborg_templates_da.png)

## Skabelonoversigten og editoren
Siden **Administrer Skabeloner** er en oversigt over alle dine skabeloner, vist som en søgbar tabel, der viser hver skabelons navn, kategori, tags og størrelsesforhold. Du redigerer ikke længere alle skabeloner samlet på én side — i stedet åbner du **én skabelon ad gangen** i dens egen editor.

For at åbne en skabelon skal du klikke på den i oversigten (eller bruge dens **Åbn**/rediger-handling). Hver skabelon har sin egen adresse, så du kan bogmærke en enkelt skabelon eller dele et direkte link til den. For at komme tilbage til oversigten kan du klikke på **Indhold** i navigation.

Når du vælger en skabelon i oversigten, viser et **forhåndsvisningspanel** en live-forhåndsvisning af den ved siden af dens navn, kategori, tags og størrelsesforhold, så du kan se, hvordan en skabelon ser ud, før du åbner den. Dette virker for globale og underorganisationsskabeloner.

Skabelons editoren fungerer ligesom indholds editoren beskrevet i [kapitlet Redigér indhold](#07_Edit_Content), med de ekstra skabelon-funktioner, der beskrives herunder. Ligesom slides kan **skabeloner redigeres samtidigt** — flere personer kan arbejde i den samme skabelon på én gang, se hvem der ellers er til stede, og elementer låses, mens en anden redigerer dem. Læs mere under [Samtidig redigering](#07_Edit_Content#712-samtidig-redigering).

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

### Skabelonlåse
Ved både globale og underorganisationsskabeloner er det muligt at låse skabelonens slide-indstillinger. Dette inkluderer låsning af baggrunds-, margin- og bevægelsesindstillinger. Det giver dig mulighed for at låse skabelonen, så brugerne af slidet bruger det som du ønsker det. Når en indstilling er sat ved en global skabelon, er det ikke muligt at ændre indstillingen, når den benyttes til en underorganisationsskabelon. Skabelonslåse indstillingerne findes nederst i slideindstillinger panelet:   
![Skabelonlåse](/docs/docs_images/da/template_locks_da.png)

Tilgængelige låse-indstillinger:   
**Baggrund:**   
- **Lås baggrundsfarve:** Låser det indstillede baggrundsfarve.
- **Lås baggrundsbillede:** Låser det indstillede baggrundsbillede.   

**Margener:**   
- **Gennemtving margener:** Tvinger brugerne af skabelonen til at have margener aktiveret *(**Bemærk**: Det er stadig muligt at ændre størrelsen på margenerne, hvis næste indstilling ikke er slået til)*.
- **Lås margenindstillinger:** Låser de indstillede margener *(**Bemærk**: Det er stadig muligt at deaktivere margener, hvis forrige indstilling ikke er slået til)*.

**Bevægelse:**   
- **Tilladte bevægelsestilstande (Fri, Pixel-snap og Gitter):** De bevægelsestilstande, der er tilladt i skabelonen. Hvis der eksempelvis er benyttet Gitter til layoutet og dette ikke må brydes, så skal Fri og Pixel-snap slåes fra som tilladte bevægelsestilstande.
- **Lås pixel-snap-trin:** Låser den indstillede pixel-snap indstilling *(**Bemærk**: Hvis andre bevægelsestilstande er tilladte, er det muligt for brugerne af skabelonen at undgå pixel-snap indstillingerne ved at benytte en anden bevægelsestilstand)*.
- **Lås gitterindstillinger:** Låser gitter indstillingerne *(**Bemærk**: Hvis andre bevægelsestilstande er tilladte, er det muligt for brugerne af skabelonen at undgå pixel-snap indstillingerne ved at benytte en anden bevægelsestilstand)*.

### Kategorier og tags ved skabeloner
Du kan tilknytte en kategori og én eller flere tags til **Globale- og underorganisations skabeloner**, ligesom ved indhold. Det gør det nemmere at identificere og finde en skabelon.

- **Ved oprettelse:** opret-skabelon vinduet indeholder en **Kategori**-dropdown og en **Tags**-vælger.
- **Bagefter:** i Administrer Skabeloner-oversigten viser hver skabelons række dens kategori og tags. Klik på **redigerings-ikonet (blyant)** ved siden af Kategori- eller Tags-cellen for at ændre dem.

![Kategorier og tags, skabeloner](/docs/docs_images/da/edit_templates_da.png)  

### Sletning og redigering af skabeloner
En skabelon kan slettes ved klik på slet-ikonet ved skabelonen *(skraldespand ikon)* i oversigten, hvorefter du bekræfter sletningen. Dette fjerner skabelonen fra organisationen eller underorganisationen, men fjerner **ikke** det allerede eksisterende indhold, der er baseret på skabelonen. Ved redigering af en skabelon slår ændringerne af samme grund heller ikke igennem på det allerede eksisterende indhold, der benytter skabelonen.  

For at redigere en skabelon åbner du den fra oversigten, som beskrevet under [Skabelonoversigten og editoren](#53-skabelonoversigten-og-editoren).

### Find og sortér skabeloner
Hvis du har mange skabeloner, kan du hurtigt finde den, du har brug for, fra oversigtstabellen. Brug søgefeltet øverst til at søge efter navn, kategori, størrelsesforhold eller tags. Du kan også sortere tabellen ved at klikke på en kolonneoverskrift — eksempelvis **Navn**, **Kategori** eller **Størrelsesforhold** — og klikke igen for at vende rækkefølgen. For globale- og underorganisations skabeloner har sidepanelet desuden en **Filtrér efter Kategorier** sektion: sæt flueben ved én eller flere kategorier for kun at vise de matchende skabeloner.