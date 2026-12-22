# StreamBIM dokumentkoppling

En statisk widget som matchar PDF-filnamn mot strängvärden i en IFC-parameter, exempelvis `BIP.Element_mark`. Bilagan skapas på **parametervärdet**, inte på ett enskilt objekt. Ett valt lager begränsar vilka värden som hittas; en värdekoppling kan sedan visas på alla objekt med samma parameter och värde i projektet.

**Widgetadress:** https://jannelangharet.github.io/streambim-document-linker/

## Installera i StreamBIM

Lägg till widgetadressen som en projektwidget enligt er StreamBIM-konfiguration. Om externa widgetadresser kräver godkännande måste StreamBIM-administratören/StreamBIM aktivera denna HTTPS-adress. Öppna sedan widgeten inne i projektet. Publicering av webbsidan aktiverar inte automatiskt widgeten i ett StreamBIM-projekt.

Widgeten använder officiella [StreamBIM Widget API](https://github.com/streambim/streambim-widget-api) 3.0.0, `connectToParent(window.parent)` och `API.makeApiRequest`. Den använder den inloggade användarens behörigheter utan egna lösenord, API-nycklar eller kopierade token. Om anslutningen inte fungerar visas ett anslutningsfel. Exempeldata startas endast uttryckligen via demoknappen.

1. Öppna rätt projekt och byggnad i StreamBIM och öppna widgeten.
2. Välj lager, property set och parameter i ordning. Listorna läses från valt lager i aktuell byggnad. Kodfältet föreslår värden som finns på den valda parametern. Fältet **Kod att matcha** avgränsar till ett exakt parametervärde, exempelvis `TD201`, som matchas mot `TD201.pdf` i alla dokumentmappar. Lämna tomt för alla värden i valt lager.
3. Testkör. Ett exakt PDF-filnamn utan filändelse matchas mot parametervärdet; skiftläge och yttre blanksteg ignoreras. Inre blanksteg och inledande nollor behålls. Stödet för skiftläge använder JavaScripts svenska gemenkonvertering, inte full Unicode casefold.
4. Granska och välj rader. Bara entydiga, ännu inte kopplade PDF:er kan väljas. Borttagna kopplingar återskapas inte automatiskt.
5. Godkänn, skapa och hämta verifieringsrapporten. Kör testkörningen igen för nya dokument.

## Modellval

Gränssnittet har mörkt tema och beroende val: lager → property set → parameter → kod. Ändras ett val nollställs valen efter det samt tidigare granskningsplan. Knappen Uppdatera läser om modellvalen. Ett tomt kodfält omfattar alla värden.

Property set och parametrar hämtas från exportens fullständiga fältunion för lagrets sökresultat, inte bara från ett exempelobjekt. En export med en rad läser fältlistan; kodlistan läser därefter endast GUID, lager och den valda parametern. Modellvalen ändrar inga bilagor.

## Säkerhet och avgränsning

- Projekt-ID kommer från värden, kontrolleras inför varje anrop och måste stämma med granskningsplanen.
- Testkörningen läser byggnader, IFC-sökresultat, dokument och bilagor. `POST ifc-searches` skapar en sökfråga; den skapar inga bilagor eller redigerar projektinnehåll.
- Endast befintliga PDF-dokument kopplas. Inga uppladdningar, borttagningar eller modelländringar.
- Vid godkännande kontrolleras dokument-ID, namn, sökväg, revision och entydighet igen. Befintliga och borttagna kopplingar kontrolleras inför varje skrivning.
- Skrivningar sker sekventiellt utan automatisk omkörning. Vid förlorat svar läses bilagorna tillbaka. Okänt resultat stoppar resterande skrivningar.
- Efteråt kontrolleras varje skapad bilagas dokument-ID och parametervärdets ID igen. Samtidiga körningar av flera användare kan ändå skapa en kapplöpning om servern inte har unikhetskontroll; kör en användare åt gången.
- Sökningen avgränsas till exakt lager i den byggnad som är öppen i StreamBIM. Objekt utan parametern räknas som tomma värden. Första versionen stöder textparametrar.
- Inga projektuppgifter sparas i webbläsarlagring, skickas till GitHub eller någon egen server. Exporter lagras endast när användaren hämtar dem. Statisk hosting ser vanliga sidförfrågningar, inte StreamBIM API-svaren.
- Planen finns i minnet och försvinner vid omladdning. Lämna inte widgeten under en skrivkörning: redan skickade anrop kan slutföras och kräver en ny testkörning för status.
- En ny testkörning krävs efter varje genomförande eller ändrade inställningar.

REST-anrop går via projektets värd på `/project-{id}/api/v1`. Parametervärdets ID är base64url av UTF-8-strängen `ifcelement~{grupp}~{parameter}~str~{värde}`. Detta och bilage-API:t bör betraktas som integrationsdetaljer som behöver verifieras i den aktuella StreamBIM-miljön. Den tidigare fristående kopplingsprocessen har använt detta format; den publicerade widgetens riktiga värdanslutning måste separat testas efter projektaktivering. Demot och automatiska tester verifierar klientlogiken, inte projektbehörigheter.

## Utveckling och publicering

Node.js 20 eller senare. Inga paket behöver installeras.

```sh
npm test
npm start
```

Öppna http://127.0.0.1:4175 och välj exempeldata. GitHub Pages publicerar direkt från `main` och `/ (root)`. `.nojekyll` undviker extra byggsteg. Ingen byggnyckel eller hemlighet behövs. Officiell SDK och dess MIT-licens ligger i `streambim-widget-api.min.js` respektive `STREAMBIM-SDK-LICENSE`.

Koden innehåller inga riktiga projektdata. Exempeldatat är syntetiskt.
