"""DDF (Danish Digital Library) event API URLs and supported libraries per kommune.

A library's ``name`` is matched against each event's ``branches`` and its
``branch_id`` is the id the opening hours API uses. A library without a
``branch_id`` is a branch that has events but no opening hours, so it is only
offered for event slides.
"""

DDF_EVENT_API_URLS = {
    "events_path": "/events",
    "opening_hours_path": "/opening_hours",
    "kommuner": {
        "Brøndby": {
            "base_url": "https://www.brondby-bibliotekerne.dk/api/v1",
            "libraries": [
                {"name": "Biblioteket i Kilden", "branch_id": 10},
                {"name": "Biblioteket i Brønden", "branch_id": 12},
                {"name": "Brøndbyvester Bibliotek", "branch_id": 11},
            ],
        },
        "København": {
            "base_url": "https://bibliotek.kk.dk/api/v1",
            "libraries": [
                {"name": "Hovedbiblioteket", "branch_id": 230},
                {"name": "BIBLIOTEKET Rentemestervej", "branch_id": 209},
                {"name": "Bibliotekshuset", "branch_id": 228},
                {"name": "Ørestad Bibliotek", "branch_id": 246},
                {"name": "Blågårdens Bibliotek", "branch_id": 229},
                {"name": "Brønshøj Bibliotek", "branch_id": 47},
                {"name": "Christianshavns Bibliotek", "branch_id": 231},
                {"name": "Husum Bibliotek", "branch_id": 232},
                {"name": "Islands Brygge Bibliotek", "branch_id": 233},
                {"name": "Kildevæld Kulturcenter", "branch_id": 234},
                {"name": "Kulturstationen Vanløse", "branch_id": 235},
                {"name": "Nørrebro Bibliotek", "branch_id": 236},
                {"name": "Solvang Bibliotek", "branch_id": 238},
                {"name": "Sundby Bibliotek", "branch_id": 239},
                {"name": "Sydhavnens Bibliotek", "branch_id": 240},
                {"name": "Tingbjerg Bibliotek\\Kulturhus", "branch_id": 241},
                {"name": "Valby Bibliotek", "branch_id": 242},
                {"name": "Vesterbro Bibliotek og Kulturhus", "branch_id": 243},
                {"name": "Vigerslev Bibliotek", "branch_id": 244},
                {"name": "Øbro Jagtvej Bibliotek", "branch_id": 245},
                {"name": "Østerbro Bibliotek", "branch_id": 247},
            ],
        },
        "Lyngby-Taarbaek": {
            "base_url": "https://www.lyngbybib.dk/api/v1",
            "libraries": [
                {"name": "Stadsbiblioteket", "branch_id": 17},
                {"name": "Lundtofte Bibliotek", "branch_id": 20},
                {"name": "Taarbæk Bibliotek", "branch_id": 19},
                {"name": "Virum Bibliotek", "branch_id": 18},
            ],
        },
        "Aalborg": {
            "base_url": "https://www.aalborgbibliotekerne.dk/api/v1",
            "libraries": [
                {"name": "Hals Bibliotek", "branch_id": 111},
                {"name": "Haraldslund", "branch_id": 115},
                {"name": "Hasseris Bibliotek", "branch_id": 117},
                {"name": "HistorieAalborg", "branch_id": 119},
                {"name": "Hovedbiblioteket i Aalborg", "branch_id": 170},
                {"name": "Nibe Bibliotek", "branch_id": 121},
                {"name": "Nørresundby Bibliotek", "branch_id": 192},
                {"name": "Storvorde Bibliotek", "branch_id": 125},
                {"name": "Svenstrup Bibliotek", "branch_id": 127},
                {"name": "Trekanten - Bibliotek og Kulturhus", "branch_id": 129},
                {"name": "Vejgaard Bibliotek", "branch_id": 135},
                {"name": "Vodskov Bibliotek", "branch_id": 137},
                {
                    "name": "Biblioteksvogne, servicepunkter og bogbilen",
                    "branch_id": 546,
                },
            ],
        },
        "Fredericia": {
            "base_url": "https://fredericiabib.dk/api/v1",
            "libraries": [
                {"name": "Fredericia Bibliotek", "branch_id": 10},
                {"name": "Taulov Bibliotek", "branch_id": 13},
                {"name": "Bredstrup-Pjedsted Hallen", "branch_id": 38},
                {"name": "Brugsen Egeskov", "branch_id": 37},
                {"name": "Erritsø Idrætscenter", "branch_id": 36},
            ],
        },
        "Holbæk": {
            "base_url": "https://bibliotek.holbaek.dk/api/v1",
            "libraries": [
                {"name": "Holbæk Bibliotek", "branch_id": 78},
                {"name": "Jyderup Bibliotek", "branch_id": 75},
                {"name": "Svinninge Bibliotek", "branch_id": 76},
                {"name": "Tølløse Bibliotek", "branch_id": 77},
            ],
        },
        "Ishøj": {
            "base_url": "https://www.ishojbib.dk/api/v1",
            "libraries": [{"name": "Kulturium Ishøj Bibliotek", "branch_id": 28}],
        },
        "Gribskov": {
            "base_url": "https://www.gribskovbib.dk/api/v1",
            "libraries": [
                {"name": "Helsinge Bibliotek", "branch_id": 10},
                {"name": "Gilleleje Bibliotek", "branch_id": 11},
                {"name": "BLIK - Græsted Bibliotek", "branch_id": 12},
                {
                    "name": "Tisvilde minibibliotek på Skt. Helene Skole",
                    "branch_id": 168,
                },
            ],
        },
        "Aabenraa": {
            "base_url": "https://www.aabenraabib.dk/api/v1",
            "libraries": [
                {"name": "Aabenraa Bibliotek", "branch_id": 12},
                {"name": "Bov Bibliotek", "branch_id": 13},
                {"name": "Rødekro Bibliotek", "branch_id": 14},
                {"name": "Tinglev Bibliotek", "branch_id": 15},
                {"name": "Damms Gård", "branch_id": 16},
                {"name": "Aktivitetshuset i Padborg", "branch_id": 151},
                {"name": "Arena Bogcafé", "branch_id": 160},
                {"name": "Nygadehuset", "branch_id": 219},
            ],
        },
        "Aarhus": {
            "base_url": "https://www.aakb.dk/api/v1",
            "libraries": [
                {"name": "Hovedbiblioteket", "branch_id": 18},
                {"name": "Bavnehøj Bibliotek", "branch_id": 19},
                {"name": "Beder-Malling Bibliotek", "branch_id": 20},
                {"name": "Gellerup Bibliotek", "branch_id": 21},
                {"name": "Harlev Bibliotek", "branch_id": 22},
                {"name": "Hasle Bibliotek", "branch_id": 23},
                {"name": "Hjortshøj Kombi-bibliotek", "branch_id": 24},
                {"name": "Højbjerg Bibliotek", "branch_id": 25},
                {"name": "Lystrup Bibliotek", "branch_id": 26},
                {"name": "Risskov Bibliotek", "branch_id": 28},
                {"name": "Sabro Bibliotek", "branch_id": 29},
                {"name": "Skødstrup Kombi-bibliotek", "branch_id": 30},
                {"name": "Solbjerg Bibliotek", "branch_id": 31},
                {"name": "Tilst Bibliotek", "branch_id": 32},
                {"name": "Tranbjerg Bibliotek", "branch_id": 33},
                {"name": "Trige Kombi-bibliotek", "branch_id": 34},
                {"name": "Viby Bibliotek", "branch_id": 35},
                {"name": "Åby Bibliotek", "branch_id": 36},
            ],
        },
        "Albertslund": {
            "base_url": "https://albertslundbibliotek.dk/api/v1",
            "libraries": [{"name": "Albertslund Bibliotek", "branch_id": 63}],
        },
        "Allerød": {
            "base_url": "https://www.bibliotek.alleroed.dk/api/v1",
            "libraries": [
                {"name": "Lynge Bibliotek", "branch_id": 12},
                {"name": "Allerød Bibliotek", "branch_id": 13},
            ],
        },
        "Assens": {
            "base_url": "https://www.assensbib.dk/api/v1",
            "libraries": [
                {"name": "Assens Bibliotek", "branch_id": 17},
                {"name": "Glamsbjerg Bibliotek", "branch_id": 18},
                {"name": "Haarby Bibliotek", "branch_id": 19},
                {"name": "Tommerup Bibliotek", "branch_id": 20},
                {"name": "Vissenbjerg Bibliotek", "branch_id": 21},
                {"name": "Aarup Bibliotek", "branch_id": 22},
            ],
        },
        "Ballerup": {
            "base_url": "https://bib.ballerup.dk/api/v1",
            "libraries": [
                {"name": "Ballerup Bibliotek", "branch_id": 18},
                {"name": "Kulturhus Måløv", "branch_id": 19},
                {"name": "Skovlunde Kulturhus", "branch_id": 20},
                {"name": "Posthuset", "branch_id": 21},
            ],
        },
        "Billund": {
            "base_url": "https://billundbib.dk/api/v1",
            "libraries": [
                {"name": "Magion Biblioteket", "branch_id": 8},
                {"name": "Billund Bibliotek", "branch_id": 9},
                {"name": "Sdr. Omme Bibliotek", "branch_id": 10},
                {"name": "Vorbasse Bibliotek", "branch_id": 11},
            ],
        },
        "Bornholm": {
            "base_url": "https://bibliotek.brk.dk/api/v1",
            "libraries": [
                {"name": "Rønne Bibliotek", "branch_id": 10},
                {"name": "Allinge Bibliotek", "branch_id": 22},
                {"name": "Christiansø Bibliotek", "branch_id": 23},
                {"name": "Hasle Bibliotek", "branch_id": 24},
                {"name": "Nexø Bibliotek", "branch_id": 25},
                {"name": "Svaneke Bibliotek", "branch_id": 26},
                {"name": "Aakirkeby Bibliotek", "branch_id": 27},
                {"name": "Gudhjem Bibliotek", "branch_id": 104},
            ],
        },
        "Brønderslev": {
            "base_url": "https://www.bronderslevbib.dk/api/v1",
            "libraries": [
                {"name": "Brønderslev Bibliotek", "branch_id": 15},
                {"name": "Dronninglund Bibliotek", "branch_id": 16},
                {"name": "Hjallerup Bibliotek", "branch_id": 17},
                {"name": "Det Mobile Bibliotek", "branch_id": 18},
            ],
        },
        "Dragør": {
            "base_url": "https://www.drabib.dk/api/v1",
            "libraries": [{"name": "Dragør Bibliotek", "branch_id": 10}],
        },
        "Egedal": {
            "base_url": "https://egedalbibliotekerne.dk/api/v1",
            "libraries": [
                {"name": "Smørum Bibliotek", "branch_id": 21},
                {"name": "Ølstykke Bibliotek", "branch_id": 22},
                {"name": "Ganløse Bibliotek", "branch_id": 24},
                {"name": "Stenløse Bibliotek", "branch_id": 45},
            ],
        },
        "Esbjerg": {
            "base_url": "https://www.esbjergbibliotek.dk/api/v1",
            "libraries": [
                {"name": "Hovedbiblioteket", "branch_id": 21},
                {"name": "Bramming Bibliotek", "branch_id": 22},
                {"name": "Kvaglund Bibliotek", "branch_id": 23},
                {"name": "Fanø Bibliotek", "branch_id": 24},
                {"name": "Ribe Bibliotek", "branch_id": 25},
                {"name": "Sædding Bibliotek", "branch_id": 26},
                {"name": "Tjæreborg Bibliotek", "branch_id": 28},
                {"name": "Biblioteks-spots", "branch_id": 36},
            ],
        },
        "Faaborg-Midtfyn": {
            "base_url": "https://fmbib.dk/api/v1",
            "libraries": [
                {"name": "Broby Bibliotek", "branch_id": 18},
                {"name": "Faaborg Bibliotek", "branch_id": 19},
                {"name": "Ringe Bibliotek", "branch_id": 20},
                {"name": "Årslev Bibliotek", "branch_id": 21},
            ],
        },
        "Favrskov": {
            "base_url": "https://favrskovbib.dk/api/v1",
            "libraries": [
                {"name": "Hadsten Bibliotek", "branch_id": 47},
                {"name": "Hinnerup Bibliotek", "branch_id": 48},
                {"name": "Hammel Bibliotek", "branch_id": 49},
                {"name": "Ulstrup Bibliotek", "branch_id": 50},
            ],
        },
        "Faxe": {
            "base_url": "https://www.faxebibliotek.dk/api/v1",
            "libraries": [
                {"name": "Haslev Bibliotek", "branch_id": 12},
                {"name": "Faxe Bibliotek", "branch_id": 14},
            ],
        },
        "Fredensborg": {
            "base_url": "https://www.fredensborgbibliotekerne.dk/api/v1",
            "libraries": [
                {"name": "Humlebæk Bibliotek", "branch_id": 12},
                {"name": "Nivå Mini-Bibliotek", "branch_id": 13},
                {"name": "Fredensborg Bibliotek", "branch_id": 92},
                {"name": "Kokkedal", "branch_id": 95},
            ],
        },
        "Frederiksberg": {
            "base_url": "https://fkb.dk/api/v1",
            "libraries": [
                {"name": "Frederiksberg Hovedbibliotek", "branch_id": 11},
                {"name": "Biblioteket Danasvej", "branch_id": 12},
                {"name": "Biblioteket Godthåbsvej", "branch_id": 13},
                {"name": "Medborgercentret Nordens Plads", "branch_id": 14},
            ],
        },
        "Frederikshavn": {
            "base_url": "https://bibl.frederikshavn.dk/api/v1",
            "libraries": [
                {"name": "Frederikshavn Bibliotek", "branch_id": 10},
                {"name": "Sæby Bibliotek", "branch_id": 11},
                {"name": "Skagen Bibliotek", "branch_id": 12},
                {"name": "Ålbæk Bibliotek", "branch_id": 13},
                {"name": "Østervrå Bibliotek", "branch_id": 14},
                {"name": "Elling afhentningssted", "branch_id": 113},
                {"name": "Hørby afhentningssted", "branch_id": 116},
                {"name": "Præstbro afhentningssted", "branch_id": 117},
            ],
        },
        "Frederikssund": {
            "base_url": "https://www.bibliotekerne.frederikssund.dk/api/v1",
            "libraries": [
                {"name": "Frederikssund Bibliotek", "branch_id": 14},
                {"name": "Skibby Bibliotek", "branch_id": 19},
                {"name": "Slangerup Bibliotek", "branch_id": 20},
                {"name": "Jægerspris Bibliotek", "branch_id": 21},
                {"name": "Frederikssund Lokalhistoriske Arkiver", "branch_id": 22},
                {"name": "Kulturpavillonen i Vinge", "branch_id": 378},
            ],
        },
        "Furesø": {
            "base_url": "https://furbib.dk/api/v1",
            "libraries": [
                {"name": "Farum Bibliotek", "branch_id": 30},
                {"name": "Værløse Bibliotek", "branch_id": 35},
                {"name": "Hareskov Bibliotek", "branch_id": 36},
            ],
        },
        "Gentofte": {
            "base_url": "https://genbib.dk/api/v1",
            "libraries": [
                {"name": "Gentofte Hovedbibliotek", "branch_id": 9},
                {"name": "Dyssegård Bibliotek", "branch_id": 29},
                {"name": "Gentoftegade Bibliotek", "branch_id": 30},
                {"name": "Jægersborg Bibliotek", "branch_id": 31},
                {"name": "Ordrup Bibliotek", "branch_id": 32},
                {"name": "Vangede Bibliotek", "branch_id": 33},
            ],
        },
        "Gladsaxe": {
            "base_url": "https://gladbib.dk/api/v1",
            "libraries": [
                {"name": "Gladsaxe Hovedbibliotek", "branch_id": 10},
                {"name": "Bibliografen Bagsværd", "branch_id": 16},
                {"name": "BIBLIOTEK+", "branch_id": 20},
                {"name": "Mørkhøj Bibliotek", "branch_id": 21},
                {"name": "Værebro Bibliotek", "branch_id": 22},
                {"name": "Telefonfabrikken - Gladsaxe Kulturhus", "branch_id": 24},
            ],
        },
        "Glostrup": {
            "base_url": "https://www.glostrupbib.dk/api/v1",
            "libraries": [{"name": "Glostrup Bibliotek", "branch_id": 32}],
        },
        "Greve": {
            "base_url": "https://www.grevebibliotek.dk/api/v1",
            "libraries": [
                {"name": "Greve Bibliotek", "branch_id": 11},
                {"name": "Tune Bibliotek", "branch_id": 12},
            ],
        },
        "Guldborgsund": {
            "base_url": "https://guldbib.dk/api/v1",
            "libraries": [
                {"name": "Hovedbibliotek", "branch_id": 20},
                {"name": "Sakskøbing Bibliotek", "branch_id": 21},
                {"name": "Nørre Alslev Bibliotek", "branch_id": 22},
                {"name": "Nysted Bibliotek", "branch_id": 23},
                {"name": "Stubbekøbing Bibliotek", "branch_id": 24},
                {"name": "Væggerløse Bibliotek", "branch_id": 25},
                {"name": "Borgerservice", "branch_id": 72},
                {"name": "Servicepunkt Gedser"},
            ],
        },
        "Haderslev": {
            "base_url": "https://haderslevbibliotekerne.dk/api/v1",
            "libraries": [
                {"name": "Haderslev Bibliotek", "branch_id": 10},
                {"name": "Vojens Bibliotek", "branch_id": 11},
                {"name": "Gram Bibliotek", "branch_id": 12},
            ],
        },
        "Halsnæs": {
            "base_url": "https://bibliotekerne.halsnaes.dk/api/v1",
            "libraries": [
                {"name": "Frederiksværk Bibliotek", "branch_id": 10},
                {"name": "Hundested Bibliotek", "branch_id": 70},
            ],
        },
        "Hedensted": {
            "base_url": "https://hedenstedbib.dk/api/v1",
            "libraries": [
                {"name": "Hedensted Bibliotek", "branch_id": 14},
                {"name": "Tørring Bibliotek", "branch_id": 16},
                {"name": "Juelsminde Bibliotek", "branch_id": 18},
                {"name": "Hornsyld Bogstation", "branch_id": 764},
            ],
        },
        "Helsingør": {
            "base_url": "https://helsbib.dk/api/v1",
            "libraries": [
                {"name": "Espergærde Bibliotek", "branch_id": 10},
                {"name": "Hornbæk Bibliotek", "branch_id": 11},
                {"name": "Biblioteket Kulturværftet", "branch_id": 12},
                {"name": "Bølgens Biblioteksservice", "branch_id": 18},
            ],
        },
        "Herlev": {
            "base_url": "https://www.herlevbibliotek.dk/api/v1",
            "libraries": [
                {"name": "Hovedbiblioteket", "branch_id": 9},
                {"name": "Biblioteket Kilden", "branch_id": 10},
                {"name": "Herlev Kommunes Lokalarkiv", "branch_id": 63},
            ],
        },
        "Herning": {
            "base_url": "https://www.herningbib.dk/api/v1",
            "libraries": [
                {"name": "Biblioteket i Herning", "branch_id": 24},
                {"name": "Biblioteket i Aulum", "branch_id": 377},
                {"name": "Hammerum-Gjellerup Bibliotek", "branch_id": 381},
                {"name": "Biblioteket i Kibæk", "branch_id": 382},
                {"name": "Biblioteket i Sunds", "branch_id": 383},
                {"name": "Biblioteket i Vildbjerg", "branch_id": 384},
            ],
        },
        "Hillerød": {
            "base_url": "https://hilbib.dk/api/v1",
            "libraries": [
                {"name": "Hillerød Bibliotek", "branch_id": 11},
                {"name": "Skævinge Bibliotek", "branch_id": 12},
            ],
        },
        "Hjørring": {
            "base_url": "https://hjbib.dk/api/v1",
            "libraries": [
                {"name": "Hjørring Bibliotek", "branch_id": 10},
                {"name": "Hirtshals Bibliotek", "branch_id": 11},
                {"name": "Løkken Bibliotek", "branch_id": 12},
                {"name": "Sindal Bibliotek", "branch_id": 14},
                {"name": "Vrå Bibliotek", "branch_id": 15},
            ],
        },
        "Holstebro": {
            "base_url": "https://www.holstebrobibliotek.dk/api/v1",
            "libraries": [
                {"name": "Holstebro Bibliotek", "branch_id": 15},
                {"name": "Vinderup Bibliotek", "branch_id": 103},
                {"name": "Ulfborg Bibliotek", "branch_id": 104},
            ],
        },
        "Horsens": {
            "base_url": "https://horsensbibliotek.dk/api/v1",
            "libraries": [
                {"name": "Brædstrup Bibliotek", "branch_id": 12},
                {"name": "Endelave Bibliotek", "branch_id": 13},
                {"name": "Gedved Bibliotek", "branch_id": 14},
                {"name": "Hovedgård Bibliotek", "branch_id": 15},
                {"name": "Søvind Bibliotek", "branch_id": 16},
                {"name": "Østbirk Bibliotek", "branch_id": 17},
                {"name": "Horsens Bibliotek", "branch_id": 1015},
                {"name": "Betteteket", "branch_id": 1176},
            ],
        },
        "Hvidovre": {
            "base_url": "https://www.hvidovrebib.dk/api/v1",
            "libraries": [
                {"name": "Hvidovre Hovedbibliotek", "branch_id": 16},
                {"name": "Avedøre Bibliotek og Kulturhus", "branch_id": 17},
            ],
        },
        "Høje-Taastrup": {
            "base_url": "https://bibliotek.htk.dk/api/v1",
            "libraries": [
                {"name": "Taastrup Bibliotek", "branch_id": 10},
                {"name": "Hedehusene Bibliotek", "branch_id": 11},
            ],
        },
        "Hørsholm": {
            "base_url": "https://biblioteket.horsholm.dk/api/v1",
            "libraries": [{"name": "Hørsholm Bibliotek", "branch_id": 11}],
        },
        "Ikast-Brande": {
            "base_url": "https://www.ikast-brandebibliotek.dk/api/v1",
            "libraries": [
                {"name": "Ikast Bibliotek", "branch_id": 17},
                {"name": "Brande Bibliotek", "branch_id": 18},
                {"name": "Nørre Snede Bibliotek", "branch_id": 19},
                {"name": "Engesvang Bibliotek", "branch_id": 20},
                {"name": "Ejstrupholm Bibliotek", "branch_id": 21},
                {"name": "Bording Bibliotek", "branch_id": 22},
            ],
        },
        "Kalundborg": {
            "base_url": "https://www.kalundborgbib.dk/api/v1",
            "libraries": [
                {"name": "Kalundborg Bibliotek og Borgerservice", "branch_id": 10},
                {"name": "Høng Bibliotek", "branch_id": 13},
                {"name": "Gørlev Bibliotek", "branch_id": 14},
                {"name": "Ubby Bibliotek", "branch_id": 15},
                {"name": "Eskebjerg Bibliotek", "branch_id": 16},
                {"name": "Svebølle Kvik Bibliotek", "branch_id": 31},
                {"name": "Sejerø Bibliotek", "branch_id": 32},
                {"name": "Biblioteksinfo Snertinge"},
            ],
        },
        "Kerteminde": {
            "base_url": "https://kertemindebibliotekerne.dk/api/v1",
            "libraries": [
                {"name": "Munkebo Bibliotek", "branch_id": 18},
                {"name": "Langeskov Bibliotek", "branch_id": 19},
                {"name": "Kerteminde Bibliotek", "branch_id": 20},
            ],
        },
        "Kolding": {
            "base_url": "https://koldingbib.dk/api/v1",
            "libraries": [
                {"name": "Kolding Bibliotek", "branch_id": 20},
                {"name": "Christiansfeld Bibliotek", "branch_id": 21},
                {"name": "Lunderskov Bibliotek", "branch_id": 23},
                {"name": "Vamdrup Bibliotek, Vores Hus", "branch_id": 26},
                {"name": "Almind Biblioteksstation", "branch_id": 1242},
                {"name": "Hejls Biblioteksstation", "branch_id": 1243},
                {"name": "Jordrup Biblioteksstation", "branch_id": 1245},
                {"name": "Sdr. Bjert Biblioteksstation", "branch_id": 1246},
                {"name": "Vester Nebel Biblioteksstation", "branch_id": 1247},
            ],
        },
        "Køge": {
            "base_url": "https://www.koegebib.dk/api/v1",
            "libraries": [
                {"name": "Køge Bibliotek", "branch_id": 22},
                {"name": "Borup Bibliotek", "branch_id": 24},
                {"name": "Herfølge Bibliotek", "branch_id": 25},
                {"name": "Køge Nord Minibibliotek", "branch_id": 26},
                {"name": "Bjæverskov Bibliotekspunkt", "branch_id": 27},
                {"name": "Ejby Minibibliotek", "branch_id": 28},
            ],
        },
        "Langeland": {
            "base_url": "https://langelandbibliotek.dk/api/v1",
            "libraries": [
                {"name": "Langeland Bibliotek", "branch_id": 15},
                {"name": "Bogbilen syd - Bagenkop", "branch_id": 16},
                {"name": "Bogbilen nord - Hou/Lohals", "branch_id": 17},
                {"name": "Bogbilen syd - Humble", "branch_id": 18},
                {"name": "Bogbilen nord - Snøde", "branch_id": 19},
                {"name": "Bogbilen - Strynø", "branch_id": 20},
                {"name": "Gårdhaven", "branch_id": 260},
            ],
        },
        "Lejre": {
            "base_url": "https://lejrebib.dk/api/v1",
            "libraries": [
                {"name": "Kirke Hyllinge Bibliotek", "branch_id": 11},
                {"name": "Hvalsø Bibliotek", "branch_id": 12},
                {"name": "Biblioteket på Lejre Station", "branch_id": 13},
                {"name": "Osted Kombibibliotek", "branch_id": 14},
                {"name": "Gevninge Kulturhus Bibliotek og Beboerhus", "branch_id": 15},
                {"name": "Arkiv", "branch_id": 35},
            ],
        },
        "Lolland": {
            "base_url": "https://lollandbib.dk/api/v1",
            "libraries": [
                {"name": "Nakskov Bibliotek", "branch_id": 11},
                {"name": "Maribo Bibliotek", "branch_id": 12},
                {"name": "Rødbyhavn Bibliotek", "branch_id": 13},
                {"name": "Dannemare Bibliotekspunkt", "branch_id": 710},
                {"name": "Fejø Bibliotekspunkt", "branch_id": 711},
                {"name": "Femø Bibliotekspunkt", "branch_id": 712},
                {"name": "Holeby Bibliotekspunkt", "branch_id": 713},
                {"name": "Horslunde Bibliotekspunkt", "branch_id": 714},
                {"name": "Stokkemarke Bibliotekspunkt", "branch_id": 715},
                {"name": "Søllested Bibliotekspunkt", "branch_id": 716},
            ],
        },
        "Læsø": {
            "base_url": "https://biblioteket.laesoe.dk/api/v1",
            "libraries": [
                {"name": "Læsø Bibliotek", "branch_id": 11},
                {"name": "Østerby Afhentningssted", "branch_id": 13},
            ],
        },
        "Mariagerfjord": {
            "base_url": "https://mfbib.dk/api/v1",
            "libraries": [
                {"name": "Hobro Bibliotek (Hovedbibliotek)", "branch_id": 10},
                {"name": "Arden Bibliotek", "branch_id": 11},
                {"name": "Hadsund Bibliotek", "branch_id": 12},
                {"name": "Mariager Bibliotek", "branch_id": 13},
            ],
        },
        "Middelfart": {
            "base_url": "https://www.middelfartbibliotek.dk/api/v1",
            "libraries": [
                {"name": "Ejby Bibliotek", "branch_id": 11},
                {"name": "Nørre Aaby Bibliotek", "branch_id": 12},
                {"name": "Strib Bibliotek", "branch_id": 13},
                {"name": "Biblioteket på KulturØen", "branch_id": 14},
            ],
        },
        "Morsø": {
            "base_url": "https://www.bibliotekmorsoe.dk/api/v1",
            "libraries": [{"name": "Morsø Folkebibliotek", "branch_id": 21}],
        },
        "Norddjurs": {
            "base_url": "https://norddjursbib.dk/api/v1",
            "libraries": [
                {"name": "Ørsted Bibliotek", "branch_id": 12},
                {"name": "Ørum Bibliotek", "branch_id": 37},
                {"name": "Grenaa Bibliotek", "branch_id": 38},
                {"name": "Auning Bibliotek", "branch_id": 40},
                {"name": "Gjerrild Bibliotekspunkt", "branch_id": 355},
            ],
        },
        "Nordfyn": {
            "base_url": "https://www.nordfynsbib.dk/api/v1",
            "libraries": [
                {"name": "Bogense Bibliotek", "branch_id": 35},
                {"name": "Otterup Bibliotek", "branch_id": 36},
                {"name": "Søndersø Bibliotek", "branch_id": 37},
            ],
        },
        "Nyborg": {
            "base_url": "https://www.nyborgbibliotek.dk/api/v1",
            "libraries": [
                {"name": "Ørbæk Bibliotek", "branch_id": 72},
                {"name": "Nyborg Bibliotek", "branch_id": 73},
                {"name": "Ullerslev Bibliotek", "branch_id": 116},
            ],
        },
        "Næstved": {
            "base_url": "https://www.naesbib.dk/api/v1",
            "libraries": [
                {"name": "Næstved Bibliotek", "branch_id": 15},
                {"name": "Fensmark Bibliotek", "branch_id": 16},
                {"name": "Fuglebjerg Bibliotek", "branch_id": 17},
                {"name": "Glumsø Bibliotek", "branch_id": 18},
                {"name": "Korskilde Bibliotek", "branch_id": 19},
                {"name": "Karrebæksminde Bogautomat", "branch_id": 21},
            ],
        },
        "Odder": {
            "base_url": "https://www.bibliotek.odder.dk/api/v1",
            "libraries": [
                {"name": "Odder Bibliotek", "branch_id": 40},
                {"name": "Tunø Servicepunkt", "branch_id": 861},
            ],
        },
        "Odense": {
            "base_url": "https://www.odensebib.dk/api/v1",
            "libraries": [
                {"name": "Dalum Bibliotek", "branch_id": 11},
                {"name": "Hovedbiblioteket", "branch_id": 36},
                {"name": "Bolbro Bibliotek", "branch_id": 37},
                {"name": "Holluf Pile Bibliotek", "branch_id": 38},
                {"name": "Højby Bibliotek", "branch_id": 39},
                {"name": "Korup Bibliotek", "branch_id": 40},
                {
                    "name": "Lokalhistorisk Bibliotek (i Historiens Hus)",
                    "branch_id": 41,
                },
                {"name": "Musikbiblioteket", "branch_id": 42},
                {"name": "Tarup Bibliotek", "branch_id": 43},
                {"name": "Vollsmose Bibliotek", "branch_id": 44},
                {"name": "Little Library Munke Mose", "branch_id": 45},
                {"name": "Little Library ved Skovsøen", "branch_id": 46},
            ],
        },
        "Odsherred": {
            "base_url": "https://odsbib.dk/api/v1",
            "libraries": [
                {"name": "Nykøbing Bibliotek", "branch_id": 11},
                {"name": "Asnæs Bibliotek", "branch_id": 12},
                {"name": "Vig Bibliotek", "branch_id": 13},
                {"name": "Hørve Bibliotek", "branch_id": 14},
                {"name": "Rørvig Bibliotek", "branch_id": 15},
                {"name": "Odden Bibliotek", "branch_id": 16},
                {"name": "Egebjerg Bibliotek", "branch_id": 17},
                {"name": "Odsherred Lokalarkiv", "branch_id": 18},
                {"name": "Pakhusgalleriet", "branch_id": 21},
                {"name": "Aksen - Asnæs"},
                {"name": "Pakhuset Nykøbing Sj."},
            ],
        },
        "Randers": {
            "base_url": "https://www.randersbib.dk/api/v1",
            "libraries": [
                {"name": "1. Hovedbiblioteket", "branch_id": 32},
                {"name": "4. Langå Bibliotek", "branch_id": 37},
                {"name": "3. Kristrup Bibliotek", "branch_id": 52},
                {"name": "2. Dronningborg Bibliotek", "branch_id": 53},
                {"name": "5. Bogbussen", "branch_id": 139},
            ],
        },
        "Rebild": {
            "base_url": "https://www.rebildbib.dk/api/v1",
            "libraries": [
                {"name": "Støvring Bibliotek", "branch_id": 10},
                {"name": "Skørping Bibliotek", "branch_id": 24},
                {"name": "Terndrup Bibliotek", "branch_id": 26},
                {"name": "Nørager Bibliotek", "branch_id": 27},
            ],
        },
        "Ringkøbing-Skjern": {
            "base_url": "https://riskbib.dk/api/v1",
            "libraries": [
                {"name": "Ringkøbing Bibliotek", "branch_id": 11},
                {"name": "Skjern Bibliotek", "branch_id": 12},
                {"name": "Videbæk Bibliotek", "branch_id": 13},
                {"name": "Hvide Sande Bibliotek", "branch_id": 14},
                {"name": "Tarm Bibliotek", "branch_id": 15},
            ],
        },
        "Ringsted": {
            "base_url": "https://ringstedbib.dk/api/v1",
            "libraries": [
                {"name": "Ringsted Bibliotek", "branch_id": 13},
                {"name": "Borgerservice", "branch_id": 49},
                {"name": "Mobibben", "branch_id": 50},
            ],
        },
        "Roskilde": {
            "base_url": "https://www.roskildebib.dk/api/v1",
            "libraries": [
                {"name": "Roskilde Bibliotek", "branch_id": 15},
                {"name": "Jyllinge Bibliotek", "branch_id": 16},
                {"name": "Viby Bibliotek, Cosmos", "branch_id": 17},
                {"name": "Bogbussen", "branch_id": 18},
                {"name": "Kreativt hus for børn", "branch_id": 19},
                {"name": "Gundsømagle Bibliotek", "branch_id": 20},
                {"name": "Ågerup Bibliotek", "branch_id": 21},
                {"name": "Gadstrup Bibliotek", "branch_id": 22},
                {"name": "Roskilde Lokalhistoriske Arkiv", "branch_id": 23},
                {"name": "Gundsøegnens Lokalhistoriske Arkiv", "branch_id": 24},
                {"name": "Ramsøegnens Lokalhistoriske Arkiv", "branch_id": 25},
            ],
        },
        "Rudersdal": {
            "base_url": "https://rudbib.dk/api/v1",
            "libraries": [
                {"name": "Birkerød Bibliotek", "branch_id": 13},
                {"name": "Holte Bibliotek", "branch_id": 21},
                {"name": "Nærum Bibliotek", "branch_id": 22},
                {"name": "Vedbæk Bibliotekstilbud", "branch_id": 23},
            ],
        },
        "Rødovre": {
            "base_url": "https://www.rdb.dk/api/v1",
            "libraries": [
                {"name": "Rødovre Bibliotek", "branch_id": 12},
                {"name": "Islev Bibliotek og Medborgerhus", "branch_id": 13},
                {"name": "Tremilen", "branch_id": 29},
            ],
        },
        "Samsø": {
            "base_url": "https://bibliotek.samsoe.dk/api/v1",
            "libraries": [
                {"name": "Samsø Bibliotek", "branch_id": 9},
                {"name": "Nordby Bibliotek", "branch_id": 17},
            ],
        },
        "Silkeborg": {
            "base_url": "https://silkeborgbib.dk/api/v1",
            "libraries": [
                {"name": "Silkeborg Bibliotek", "branch_id": 11},
                {"name": "Kjellerup Bibliotek", "branch_id": 12},
                {"name": "Toftebjerg-Them Bibliotek & Medborgerhus", "branch_id": 13},
                {"name": "Gjern Bibliotek", "branch_id": 14},
                {"name": "Silkeborg Arkiv", "branch_id": 27},
                {"name": "Silkeborg Medborgerhus", "branch_id": 28},
            ],
        },
        "Skanderborg": {
            "base_url": "https://www.bibliotek.skanderborg.dk/api/v1",
            "libraries": [
                {"name": "Skanderborg Bibliotek", "branch_id": 11},
                {"name": "Ry Bibliotek", "branch_id": 13},
                {"name": "Hørning Bibliotek", "branch_id": 14},
                {"name": "Rådhusloftet", "branch_id": 25},
                {"name": "Galten Bibliotek", "branch_id": 29},
                {"name": "Hørning Idrætscenter", "branch_id": 443},
            ],
        },
        "Skive": {
            "base_url": "https://www.skivebibliotek.dk/api/v1",
            "libraries": [{"name": "Hovedbiblioteket", "branch_id": 17}],
        },
        "Solrød": {
            "base_url": "https://solbib.dk/api/v1",
            "libraries": [
                {"name": "Solrød Bibliotek og Kulturhus", "branch_id": 35},
                {"name": "Havdrup Bibliotekspunkt", "branch_id": 37},
                {"name": "Mikrobiblioteket i Solrød Idrætscenter", "branch_id": 38},
                {"name": "Havdrup Mikrobibliotek", "branch_id": 334},
            ],
        },
        "Sorø": {
            "base_url": "https://www.soroebib.dk/api/v1",
            "libraries": [
                {"name": "Sorø Bibliotek", "branch_id": 11},
                {"name": "Dianalund Bibliotek", "branch_id": 12},
                {"name": "Ruds Vedby Bibliotekspunkt", "branch_id": 27},
                {"name": "Stenlille Bibliotekshylde", "branch_id": 28},
                {"name": "Sorø Bykontor", "branch_id": 118},
            ],
        },
        "Stevns": {
            "base_url": "https://www.stevnsbib.dk/api/v1",
            "libraries": [
                {"name": "Strøby Egede Bibliotek", "branch_id": 11},
                {"name": "Store Heddinge Bibliotek", "branch_id": 12},
                {"name": "Hårlev Bibliotek", "branch_id": 13},
            ],
        },
        "Struer": {
            "base_url": "https://www.struerbibliotek.dk/api/v1",
            "libraries": [
                {"name": "Struer Bibliotek", "branch_id": 8},
                {"name": "Thyholm Bibliotek", "branch_id": 39},
                {"name": "Langhøj Bibliotekspunkt", "branch_id": 670},
            ],
        },
        "Svendborg": {
            "base_url": "https://svendborgbibliotek.dk/api/v1",
            "libraries": [
                {"name": "Svendborg Bibliotek", "branch_id": 11},
                {"name": "Gudme Bibliotek", "branch_id": 12},
                {"name": "Lundby Bibliotek", "branch_id": 13},
                {"name": "Skårup Bibliotek", "branch_id": 14},
                {"name": "Stenstrup Bibliotek", "branch_id": 15},
                {"name": "Thurø Bibliotek", "branch_id": 16},
                {"name": "Vester Skerninge Bibliotek", "branch_id": 17},
            ],
        },
        "Syddjurs": {
            "base_url": "https://syddjursbibliotek.dk/api/v1",
            "libraries": [
                {"name": "Biblioteket i Hornslet", "branch_id": 10},
                {"name": "Biblioteket i Rønde", "branch_id": 11},
                {"name": "Kolind+", "branch_id": 12},
                {"name": "BMA, Maltfabrikken i Ebeltoft", "branch_id": 13},
                {"name": "Byens Hus i Mørke", "branch_id": 15},
                {"name": "Min Købmand Pindstrup", "branch_id": 16},
                {"name": "Marienhoffskolen", "branch_id": 17},
                {"name": "Rosmus Skole", "branch_id": 18},
                {"name": "Ådalshallen", "branch_id": 19},
                {"name": "Molsværket", "branch_id": 20},
                {"name": "Min Købmand Ådalen", "branch_id": 21},
                {"name": "Min Købmand Nimtofte", "branch_id": 22},
                {"name": "Hyllested Kirke", "branch_id": 162},
                {"name": "Brugsen Helgenæs", "branch_id": 163},
                {"name": "Brugsen Tved", "branch_id": 164},
                {"name": "Kooperativet i Feldballe", "branch_id": 165},
                {"name": "Træning og Sundhed i Tirstrup", "branch_id": 166},
                {"name": "Brugsen Thorsager", "branch_id": 167},
            ],
        },
        "Sydslesvig": {
            "base_url": "https://www.dcbib.dk/api/v1",
            "libraries": [
                {"name": "Flensborg Bibliotek", "branch_id": 9},
                {"name": "Slesvig Bibliotek", "branch_id": 13},
                {"name": "Husum Bibliotek", "branch_id": 14},
                {"name": "Fællesbiblioteket Egernførde", "branch_id": 15},
                {"name": "Bogbusafdelingen", "branch_id": 21},
            ],
        },
        "Sønderborg": {
            "base_url": "https://biblioteket.sonderborg.dk/api/v1",
            "libraries": [
                {"name": "Biblioteket Augustenborg", "branch_id": 10},
                {"name": "Biblioteket Broager", "branch_id": 25},
                {"name": "Biblioteket Gråsten", "branch_id": 26},
                {"name": "Biblioteket Hørup", "branch_id": 27},
                {"name": "Biblioteket Nordborg", "branch_id": 28},
                {"name": "Biblioteket Vester Sottrup", "branch_id": 29},
                {"name": "Biblioteket Sønderborg", "branch_id": 30},
                {"name": "Afhentning Fynshav", "branch_id": 31},
                {"name": "Afhentning Guderup", "branch_id": 32},
            ],
        },
        "Thisted": {
            "base_url": "https://bib.kulturrummet.dk/api/v1",
            "libraries": [
                {"name": "Biblioteket i Thisted", "branch_id": 14},
                {"name": "Biblioteket i Hurup", "branch_id": 82},
                {"name": "Biblioteket i Hanstholm", "branch_id": 83},
                {"name": "Bogbussen", "branch_id": 84},
            ],
        },
        "Tårnby": {
            "base_url": "https://taarnbybib.dk/api/v1",
            "libraries": [
                {"name": "Vestamager Bibliotek", "branch_id": 10},
                {"name": "Tårnby Hovedbibliotek", "branch_id": 29},
            ],
        },
        "Tórshavn": {
            "base_url": "https://www.bbs.fo/api/v1",
            "libraries": [{"name": "Býarbókasavnið", "branch_id": 11}],
        },
        "Vallensbæk": {
            "base_url": "https://kulturogborgerhus.vallensbaek.dk/api/v1",
            "libraries": [{"name": "Vallensbæk Kultur- & Borgerhus", "branch_id": 10}],
        },
        "Varde": {
            "base_url": "https://www.vardebib.dk/api/v1",
            "libraries": [
                {"name": "Varde Bibliotek", "branch_id": 9},
                {"name": "Ølgod Bibliotek", "branch_id": 10},
                {"name": "Nr. Nebel Bibliotek", "branch_id": 11},
                {"name": "Oksbøl Bibliotek", "branch_id": 12},
                {"name": "Agerbæk Bibliotek", "branch_id": 13},
                {"name": "Alslev - Brugsen", "branch_id": 965},
                {"name": "Ansager - Brugsen", "branch_id": 966},
                {"name": "Billum - Rema 1000", "branch_id": 975},
                {"name": "Horne - Brugsen", "branch_id": 976},
                {"name": "Janderup - Brugsen", "branch_id": 978},
                {"name": "Kvong - Multihuset", "branch_id": 979},
                {"name": "Lunde - Min Købmand", "branch_id": 980},
                {"name": "Nordenskov - Brugsen", "branch_id": 981},
                {"name": "Næsbjerg - Brugsen", "branch_id": 982},
                {"name": "Outrup - Brugsen", "branch_id": 983},
                {"name": "Sig - Brugsen", "branch_id": 984},
                {"name": "Skovlund - Min Købmand", "branch_id": 985},
                {"name": "Starup-Tofterup - Brugsen", "branch_id": 986},
                {"name": "Tistrup - Brugsen", "branch_id": 987},
                {"name": "Årre - Brugsen", "branch_id": 988},
            ],
        },
        "Vejen": {
            "base_url": "https://vejbib.dk/api/v1",
            "libraries": [
                {"name": "Vejen Bibliotek", "branch_id": 12},
                {"name": "Brørup Bibliotek", "branch_id": 15},
                {"name": "Holsted Bibliotek", "branch_id": 16},
                {"name": "Rødding Bibliotek", "branch_id": 17},
            ],
        },
        "Vejle": {
            "base_url": "https://vejlebib.dk/api/v1",
            "libraries": [
                {"name": "ENGEN - Kulturhus & Bibliotek", "branch_id": 17},
                {"name": "Børkop Bibliotek", "branch_id": 30},
                {"name": "Egtved Bibliotek", "branch_id": 71},
                {"name": "Give Bibliotek", "branch_id": 72},
                {"name": "Jelling Bibliotek", "branch_id": 73},
                {"name": "Nørremarken Bibliotek", "branch_id": 74},
                {"name": "Biblioteksbussen", "branch_id": 75},
            ],
        },
        "Vesthimmerland": {
            "base_url": "https://www.vhbib.dk/api/v1",
            "libraries": [
                {"name": "Farsø Bibliotek", "branch_id": 10},
                {"name": "Løgstør Bibliotek", "branch_id": 11},
                {"name": "Aalestrup Bibliotek", "branch_id": 12},
                {"name": "Aars Bibliotek", "branch_id": 13},
            ],
        },
        "Viborg": {
            "base_url": "https://viborgbib.dk/api/v1",
            "libraries": [
                {"name": "Hovedbiblioteket", "branch_id": 16},
                {"name": "Bjerringbro Bibliotek", "branch_id": 17},
                {"name": "Frederiks Bibliotek", "branch_id": 18},
                {"name": "Houlkær Bibliotek", "branch_id": 19},
                {"name": "Karup Bibliotek", "branch_id": 20},
                {"name": "Møldrup Bibliotek", "branch_id": 21},
                {"name": "Rødkærsbro Bibliotek", "branch_id": 22},
                {"name": "Skals Bibliotek", "branch_id": 23},
                {"name": "Stoholm Bibliotek", "branch_id": 24},
                {"name": "Makerspace Viborg", "branch_id": 26},
                {"name": "Ørum Bibliotek", "branch_id": 113},
            ],
        },
        "Vordingborg": {
            "base_url": "https://www.vordingborgbibliotekerne.dk/api/v1",
            "libraries": [
                {"name": "Vordingborg Bibliotek", "branch_id": 16},
                {
                    "name": "Støberihallerne - Præstø Bibliotek og Borgerservice",
                    "branch_id": 17,
                },
                {"name": "Møn Bibliotek & Borgerservice", "branch_id": 18},
                {"name": "Lundby Bibliotek", "branch_id": 19},
                {"name": "Bogø Bibliotekspunkt", "branch_id": 733},
            ],
        },
        "Ærø": {
            "base_url": "https://www.arrebib.dk/api/v1",
            "libraries": [
                {"name": "Marstal bibliotek", "branch_id": 11},
                {"name": "Ærøskøbing bibliotek", "branch_id": 12},
            ],
        },
    },
}
