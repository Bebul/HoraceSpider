# Horace & the Spiders pro JavaScript

Horace má pět dávek séra. Nejprve přeskakuje pavouky a skalní stupně na horské cestě, potom překoná propast na vláknech zavěšených pavouků. V doupěti musí prošlapat síť, počkat na pavouka, který ji přijde opravit, a shodit ho. Po vyčištění doupěte dostane sérum a vydá se znovu do hor. Každá z těchto scén má vlastní model prostředí, pohyb i podmínku dokončení.

## Práce v tomto checkoutu

- Pracuj v sandboxu. Používej `git -c safe.directory=C:/dev/HoraceSpider …`. Projekt je v JavaScriptu. Pokud bude při další práci skutečně zapotřebí sbt, řiď se tehdy platným projektovým postupem pro lokální sandbox.
- Vstupem je `ZX/HSPIDER.Z80` o délce 14 643 bajtů, SHA-256 `dc61254d516e6b66c342c0d67f759d075411bbf14b87f8d044c191ac4a290ced`. Originál zachovej. Čísla s prefixem `$` jsou hexadecimální adresy nebo hodnoty, rozměry a počty bez prefixu jsou desítkové.
- Při změnách porovnávej chování se skutečnými instrukcemi v [adresovaném výpisu](analysis/horace.skool). [Mapa kódu a dat pro SkoolKit](analysis/horace.ctl) nese názvy rutin. Výpis zahrnuje každý bajt RAM včetně displeje, pracovních proměnných a zásobníku. Kontrolní sestavení pomocí SkoolKit 10.0 dává přesných 49 152 bajtů se SHA-256 `15cff3176548a77ba9d930ac16f34e3d4f1b8682e11790c3610c170f27b9027e`.
- Pro návaznost na `C:/dev/FredLoader` zachovej ostré pixely, tmavý zelenošedý podklad, zlaté ovládací prvky a volitelnou vrstvu CRT přes obraz. CRT je prezentační efekt. Referenční pixely, kolize a grafický atlas musí jít získat bez řádkování.
- Otevři `index.html` přímo z disku. Na animovaném titulku stiskni klávesu nebo zvol **Začít hru**. Tři scény tvoří opakující se okruh. Po vyčerpání séra se aktualizuje rekord a vrátí se titulek. Rekord přežije další hry během otevření stránky. Vedle hry jsou původní obrazovky a atlas.

## Jak hrát

**Horská cesta.** Chůzi ovládají ← a → nebo I a P. ↑, Q nebo mezerník zahájí skok. Při současném skoku a pohybu vpravo Horace překoná pět sloupců. Před pavoukem začni skákat s předstihem, aby byl Horace vysoko už ve chvíli, kdy se jejich buňky překryjí. Dotykové **Skok vpřed** spojí oba vstupy.

**Propast.** Na okraji levého břehu počkej na vlákno přicházející zprava a skoč. Po zachycení se Horace rozhoupe. Jakmile visí klidně a další vlákno je na dosah, znovu skoč. Nad pravým břehem stiskni ↓, Z nebo dotykové **Sesednout**. Když pavouk vytáhne Horace až nahoru, spotřebuje se jedno sérum a další pokus začíná na levém břehu se zachovaným skóre.

**Pavoučí doupě.** Horace pokračuje ve směru chůze i po uvolnění klávesy. Na žebříku změň směr pomocí ↑ nebo ↓. Stoupni si na dvojici bílých buněk uvnitř pásu sítě a dupej klávesou V, B, N, M nebo dotykovým **Dupnout**. V síti vznikne díra. Jakmile v ní pavouk uvázne, dostaň se přímo nad něj a dokonči čtyři dupnutí, než se vyprostí. Pád pavouka přidá 100 bodů. Po posledním pádu musí doběhnout animace. Dokončení všech vln při jedné návštěvě přidá sérum a hra pokračuje v horách. Vyšší obtížnost přináší delší horskou cestu, kratší vlákna a až čtyři vlny v doupěti.

Esc pozastaví hru i zvuk. Přechod do atlasu nebo do jiného okna také zastaví herní čas. G a H stisknuté současně vrátí hráče přes vyhodnocení rekordu na titulek. Vypnutí zvuku zachová časování všech akcí. CRT řádkování se dá přepnout při hře i při prohlížení původních obrazovek.

## Hrát ve dvou

Na titulku zvol **Hrát ve dvou → Vytvořit pozvánku**. Pošli parťákovi odkaz nebo osmiznakový kód. Při spuštění z disku každý otevře vlastní kopii `index.html` a použijete kód. Až oba zvolíte **Jsem připraven**, začne lov. Každý začíná se třemi séry. Jeden může vydupat díru před koutem, kde se druhý schová. První příchozí pavouk v díře uvázne, další po něm nepřejde. Na uvázlého pavouka může dupat kterýkoli hráč. Každé dokončené dupnutí se počítá. Čtvrté pavouka shodí a při dopadu se hráči, který je dokončil, připíše 100 bodů. Každé další doupě má o dva pavouky více a všem doplní jednu dávku séra až do tří. Esc, skrytí stránky nebo přechod do atlasu pozastaví oba hráče.

Oba prohlížeče simulují doupě 48 × 32 buněk po 50 ms a přes WebRTC si předávají vstupy. Zakladatel poskytne společný seed a referenční čas. PeerJS se načítá z přibaleného souboru při založení místnosti nebo při vstupu do ní. Výchozí signalizaci zajišťuje PeerJS Cloud. Vlastní signalizaci a TURN lze nastavit před vytvořením místnosti na obou stránkách prostřednictvím `window.HoracePeerOptions`. Příklad pro lokální PeerServer:

```js
window.HoracePeerOptions = {
  host: 'localhost', port: 9000, path: '/signal', secure: false,
  config: { iceServers: [] }
};
```

Při nasazení může stránka naplnit `config.iceServers` vlastními STUN a TURN servery včetně dočasných přístupových údajů. Po krátkém výpadku ponechte obě stránky otevřené. Po obnovení kanálu oba znovu potvrdí připravenost.

`npm.cmd test` ověří také pravidla kooperace a přepočet opožděných vstupů. Po `npm.cmd ci` spustí `node tools/check-coop.cjs` dva prohlížečové klienty, dočasný místní PeerServer a průchod první úrovní. Cestu k Chromiu určuje `CHROME_PATH`.

## JavaScriptová hra

Hratelná verze začíná přímo ve stavu registrů a paměti ze snapshotu. Předem přeložené instrukce počítají všechny tři scény, kolize, opravy sítě, čas kreslení, zvuk, rekord i obtížnost dalších okruhů. Každé načtení instrukce aktualizuje registr R, takže se náhoda odvíjí i od načasování kláves. Displej s atributy zůstává součástí herního stavu. [Sestavení programu](tools/build-game.py) · [Překladač do JavaScriptu](tools/compile-z80.py) · [Vygenerovaný program](assets/program.js)

Webová vrstva obsluhuje klávesnicovou matici, dotyková tlačítka a přechody jednobitového reproduktoru na portu FE. Běh dělí na prezentační úseky přibližně po 20 ms při 3,5 MHz. Jedna původní herní aktualizace může trvat několik takových úseků. Původní klávesy používají své řádky matice, šipky a dotyková tlačítka se převedou na odpovídající akci. [Propojení hry](src/game.js) · [Registry a operace](src/z80.js) · [Ovládání a zvuk](src/play.js)

Sestavená stránka funguje bez instalace a bez serveru. Pro obnovení programu spusť `python tools/build-game.py` s Pythonem a SkoolKitem 10.0. Vstupy jsou kontrolovaný `ZX/HSPIDER.Z80`, adresovaný výpis a tiskové a zvukové rutiny ROM 48K z instalace SkoolKitu. Pro obnovu výpisu použij `sna2skool.py -H -c analysis/horace.ctl ZX/HSPIDER.Z80` a pro zpětné sestavení `skool2bin.py analysis/horace.skool vystup.bin`.

## Ověření průchodem originálu

`npm.cmd test` spouští přeloženou hru od uloženého PC a porovnává ji s během nezměněného snapshotu ve SkoolKitu. Kontroly zahrnují 6912 bajtů displeje včetně atributů, pozice a pózy postav, stav pavouků, skóre, sérum a počet taktů mezi aktualizacemi. U doupěte navíc sledují fáze dupání, pád a animaci pavouka, pořadí zvukových rutin i vykreslení zpráv o úmrtí a odměně. Regresní sada obsahuje také samostatné ruční implementace hor a propasti z dřívějších commitů. [Test přeložené hry](test/game.test.js) · [Dřívější model hor](src/hills.js) · [Dřívější model propasti](src/chasm.js)

| Trasa | Kontrolní body dané části | Výsledek |
|---|---:|---|
| Čtyři průchody horami | 166 | Skoky, přistání, kolize, další pokus, vyčerpání séra a vstup do propasti |
| Čistý přechod propasti | 73 | Doupě, 600 bodů a 5 sér |
| Vytažení pavoukem v propasti a nový pokus | 135 | Doupě, 800 bodů a 4 séra |
| Čistý průchod doupětem | 415 | Druhý okruh, 1000 bodů a 6 sér |
| Smrt v doupěti, návrat, dokončení téže vlny | 305 | Druhý okruh, 1000 bodů a 5 sér |

Tyto trasy mění pouze vstup z klávesnice. Obnovují se příkazy `python tools/hills.py`, `python tools/chasm.py` a `python tools/lair.py`. Samostatná zkouška zachycuje animaci titulku, přesné časy hran reproduktoru, ztrátu posledního séra a uchování rekordu. Pro kontrolu všech obtížností nastavuje dokončovací příznaky na hranicích scén a vln a během šesti návštěv porovná původní a přeložený dispečer, generování dalších obrazovek, zkracování vláken, počet pavouků, dobu uváznutí a sérum. Obnova používá `python tools/campaign.py` s nativním modulem CSimulator ze SkoolKitu. [Reference doupěte](tools/lair.py) · [Reference titulku a obtížnosti](tools/campaign.py)

`node tools/check-browser.cjs` s Playwrightem a Chromiem projde klávesami a dotykem celý první okruh přes skutečné webové ovládání. Porovnává herní obrazovky s měřením na Z80. Zkouší také zvuk, pauzu, novou hru, atlas a CRT. Cestu k prohlížeči určuje `CHROME_PATH`. Test samotného překladače lze spustit příkazem `python test/z80-compiler.py`.

## Snapshot a životní cyklus programu

Jde o stránkovaný snapshot Z80 v2 v režimu 48K. Po základní hlavičce následuje 23 bajtů rozšíření. Stránky 8, 4 a 5 patří po řadě do oken od `$4000`, `$8000` a `$C000`. Každá se rozbalí na 16 KiB, značka ED ED nese počet a opakovaný bajt. ROM není součástí RAM. PC je `$6E05`, SP `$7FF8`. Hra je zachycená přímo ve zvukové smyčce titulku. Na zásobníku leží i návraty `$6FD5` a `$6020`. Správný start ze souboru proto pokračuje v titulku. `$6000` vede přes zbytek loaderu na `$F350`, kde je v tomto obrazu nula. Vlastní inicializace pracovního prostoru začíná na `$6003`, vypne přerušení a nasadí zásobník od `$8000`.

| Rozsah | Obsah a význam pro port |
|---|---|
| `$4000–57FF`, `$5800–5AFF` | Bitmapa 256 × 192 a 32 × 24 barevných atributů. Obě oblasti jsou současně součástí herního stavu. |
| `$5B00–5C00` | Pózy na vlákně, skály, srpek, masky pixelů, tabulka náhody, tóny, pracovní pás sítě a vstupní pozice pavouků. Hra využívá i tiskový buffer Spectra. |
| `$5CD0–5EC5` | Výchozí hodnoty hor, tóny skoku, spodní pás a žebřík, tabulky směrových snímků, obrázky Horace a smrti. |
| `$5EC7–5FFF` | Časování, kreslicí parametry, poloha před krokem, pozadí pavouků, dočasná dlaždice, stav vláken a krajiny. Význam některých adres se mění se scénou. |
| `$6003–654B`, `$69A8–7FC0` | Řízení hry, vykreslení, vstup, zvuk, pohyb a AI. Mezi oběma úseky jsou vzory, texty a aktivní data. |
| `$654C–68B9` | Odkazy na díly sítě, grafika pavouků, efekty, titulek a texty s řídicími kódy pro ROM. |
| `$68BA–69A7` | Skóre, vzor aktéra, pohyblivé stupně, počitadla scény, Horace, osm slotů pavouků a podklad hráče. |
| `$7FC1–7FFF`, `$8000–FFFF` | Útržek podobný rutině pro síť, loader a zásobník. Horní RAM je většinou nulová a na konci obsahuje také znakovou kresbu. V herních rutinách použití této kresby nedokládáme. |

`$601D` zavolá titulek. `$6F7E` připraví pavučinu, na ni vykreslí tři řádky názvu, postupně změní INK nad bílým PAPER a otáčí text autorství po jednom znaku. `$6FD5` čte všech pět sloupců klávesnice najednou, libovolný stisk spustí hru. `$69DB` nastaví skóre na nulu, pět sér, první obtížnost a počáteční dobu uváznutí. Dispečer volá hory `$604F`, propast `$6375`, doupě `$64A2`. Příznak `$68EB` ukončí rozehrané pořadí, následuje porovnání rekordu a návrat na titulek. Každá scéna nejprve nastaví vlastní hodnoty a přes `$69A8` obnoví společný stav.

## Jak jsou uložena prostředí

**Horská cesta.** Povrch a vzdálené hory vznikají za běhu. `$60B7` začne s pozemím na `$50A0`, 32krát připraví a vytiskne osmipixelový díl. `$632A` vynuluje osm pracovních bajtů na `$5FB2`, mění výšku po jednom pixelu podle vzorků náhody a vloží osmičku bodů s maskami od bitu 7 k bitu 0. `$6268` posouvá bajty v osmi scanlinech doleva a vymaže pravý okraj. Silueta hor má vlastní dvojici souřadnic na `$5FEB`. `$6129` volí konce úseček, `$62CA` je kreslí chybovým akumulátorem a maskami `$5B58`. `$627F` roluje šest znakových řádků oblohy přes carry, po jednom pixelu. Má vlastní dělič a zohledňuje stav skoku.

Pět tříbajtových záznamů od `$68D1` drží příznak a adresu hrany skalního stupně. `$61F3` starou kresbu přepíše, posune hranu o sloupec, vrátí terén a vlevo záznam vyřadí. `$6161` přes odpočet `$5FF5` přidává stupně podle počitadla `$5FF4`. Jakmile při dalším termínu dosáhlo hodnoty obtížnosti `$5ED9`, nastaví `$68E7`. Dokončení hor tak závisí na postupu rolující scény. Běžící Horace začíná na `$5087`. Vodorovný krok je jedna osmipixelová buňka, běžný skok používá fáze v `$68F8`, bit 7 značí skok s postupem vpravo. `$7A41` přičítá vodorovný krok, posouvá nahoru či dolů o řádek a testuje, zda jedna ze dvou hráčových buněk dosáhla evidované hrany. Animace a načasování přistání jsou oddělené.

**Propast.** `$6402` vysází strop ze střídajících se buněk, osm buněk počátečního břehu na adrese z tabulky `$5B70`, sestupující hranu a pevný pravý břeh u `$50DC`. Pro první obtížnost začíná břeh na `$5000`. U této scény je `$5FF2=1`. Čtyři dvojice na `$5FC9` obsahují sloupec vlákna s bitem 7 pro směr a délku v buňkách. Pavouk nahoře určuje vodorovnou polohu, vlákno se kreslí po pásech 16 × 8. `$7332` starý pás vyčistí, `$738C` vygeneruje vedle sebe dva osmibajtové sloupce s tenkým nepravidelným vláknem. Délka se při zachycení nejprve rozkmitá a později ji pavouk zkracuje.

`$79B7` dovolí první zachycení ze sloupce 6, jestliže se cílové vlákno pohybuje požadovaným směrem a rozdíl sloupců je 2 až 8 včetně. `$5FBE` je odkaz na právě zvolené vlákno, `$5FC0` index dalšího. `$5FBC` řídí let při přeskoku a `$5FBD` rozlišuje zachycení, rozkmit a následnou jízdu. `$7B66` umístí Horace do sloupce vedle vlákna a dohání jeho konec svislým krokem. Nulová délka spouští smrt. Na konci, od sloupce 28, příkaz dolů uvolní hráče. `$7B2C` střídá dva obrázky sestupu, porovnává adresu s `$50BB` a ohlásí přechod do doupěte. V této scéně má běžná chůze vlastní omezení sloupců modulo osm.

**Pavoučí doupě.** Vodorovné pásy, žebříky, prázdné místo, rozšlapaná síť a pavouci jsou zapsáni přímo do displeje. `$6EA5` vygeneruje pět pater počínaje znakovým řádkem 3. V každém je osm skupin po čtyřech buňkách, další patro začíná o čtyři řádky níž. Krajní buňky skupiny pocházejí z `$5BCD/$5BE5`. Prostřední dvě (`$5BD5`, 16 bajtů) dostanou jeden ze čtyř vzorů. Atributy čtveřice jsou `07 38 38 07`. Pod pátým patrem je základna na řádku 23 z opakovaného dílu `$5CE6`. `$6F37` provede na každém patře tři náhodné pokusy o umístění žebříku 2 × 3 buňky na jeden ze sedmi spojů. Volby se mohou překrýt. Pro průběžnou simulaci uchovávej jak vzor bitmapy, tak atributy. Samotná tabulka průchodnosti by ztratila rozpracované opravy sítě.

## Pohyb, animace a kolize v doupěti

- Horace má aktivaci na `$6906`, směr na `$6907`, adresu levé buňky spodního řádku na `$6908` a ukazatel kresby na `$690A`. Devět výchozích bajtů přichází z `$5BC4`, v doupěti začíná na `$50C0`. `$7E17` si pamatuje poslední vodorovný směr, bez nové směrové klávesy pokračuje v nastaveném směru. Nájezd na svislý spoj vyžaduje součet čtyř atributů `$1C`. Změna o `±$20` s opravou banky obrazovky odpovídá jednomu znakovému řádku. `$7D21` hlídá obrazové hranice. Při pádu se na odpovídajícím patře obnoví ovládání přes `$7D83`.
- `$7E6C` povolí dupání nad prostřední dvojicí článků (součet atributů `$70`) nebo nad uvázlým červeným pavoukem (součet 4). Nad nejnižší hranicí je dupání omezeno testem adresy proti `$50C0`. `$7EA7` uloží výchozí pozici, střídá `$5E66/$5E46`, na třetí fázi posune kresbu o řádek výš. Na čtvrté `$7DB2` obnoví podklad a původní pozici.
- Rozbití a oprava se poznávají podle třetího scanlinu levé buňky pod postavou. Tabulka na `$654C` má pět ukazatelů. Pořadí je `$6556 → $6566 → $6576 → $6586 → $6596`, podpisy `CE → F3 → 3F → BF → FF`. Dupnutí posune vzor vpravo, oprava jej vrací. Poslední díl má samé jedničky a při atributu `$38` vytvoří černou díru. Dvě sousední hodnoty `FF` pod Horacem spustí pád i bez stisku klávesy (`$7CA1`).
- Záznamy pavouků začínají na `$690F` s krokem 12. Offsety `+0` aktivní, `+1` odpočet (v horách také hranice pohybu), `+2` stav/svislý režim (v horách také hranice), `+3` směr, `+4,+5` adresa na obrazovce, `+6` fáze střídání snímků. Šablona na `$68C5` má 12 bajtů. V pracovních registrech hry se čtyři bajty od `+2` kopírují do `$68F2–F5`. Jeden podklad má 36 bajtů, 32 pro pixely a čtyři atributy. Základ podkladů pavouků je `$5EDA`. Každá scéna používá jiný počet slotů. Hory procházejí šest, propast čtyři a doupě osm. `$68EA` je počet zbývající pro aktuální scénu/vlnu, tedy může být vyšší než právě aktivní populace.
- V horách `$7039` odkládá spawn, `$70B3` odvozuje rozsahy pohybu od posouvajících se hran a `$710D` provede až dva dílčí kroky. Odchod levým okrajem vyřadí slot. V propasti pavouci začínají na `$405E` s délkou vlákna podle `$5ED4`, při pokusu dosáhnout sloupce 9 nebo 30 obracejí směr (`$72AA`).
- V doupěti `$7462` doplní nejvýše jeden volný slot za průchod. `$6E1F` vybírá jednu z deseti adres na `$5BED`. `$74B5` zohlední odpočet, obtížnost a náhodu. `$76E1` rozlišuje stav 1 (vodorovně, směr 1 vpravo nebo 3 vlevo), 0 (nahoru) a další svislé stavy. Testuje červený ink v cílových buňkách a okraje. `$7789` sčítá atributy sousedních 2 × 2 buněk, `$77B5` mění režim či směr u žebříku.
- Nad poškozeným článkem pavouk postupně opravuje síť přes `$768B`. Podpis `FF` ho přesune do pasti, stav 4. Odpočet dostane z `$68F0`, zpočátku 50. `$762A` řeší uvolnění a opravu. Čtyři navazující dokončená dupnutí do chyceného pavouka spotřebují čítač `$68FC`. `$6D78` vyhledá aktivní slot ve stavu 4 podle polohy vůči Horacovi a změní jej na 8. Při přerušení série se čítač na $7DA9 vynuluje. Po uvolnění pavouka následuje pád ve stavu 9. Při dopadu podle řádkové masky `$60` se slot uvolní, sníží se `$68EA`, přibudou body a efekt na `$696F/$6970` doběhne přes čtyři kresby a vymazání.
- První dvě scény volají Horace až po pohybu pavouků a aktualizaci panelu. `$7851` hledá v hráčově ploše 2 × 2 INK 2 nebo 5, ale v propasti tento test přeskočí. V doupěti `$6DBC` porovnává **celý atribut** s barvou protistrany. Při kroku pavouka hledá 4 (Horace), při kroku Horace 2 (pavouk). Při dupání je test hráče proti červené zkrácen na jeden řádek. Stav 4 vynechá kontrolu útoku pavouka. Pořadí obnovy pozadí při smrti závisí i na tom, která strana kontakt našla (`$7F07`).

## Grafika a původní barvy

ULA ukládá bajt v bodě (x,y) na `$4000 + ((y & 192) << 5) + ((y & 7) << 8) + ((y & 56) << 2) + (x >> 3)`. Bit 7 je vlevo. Atribut na `$5800 + 32*(y >> 3) + (x >> 3)` vybírá INK z bitů 0–2, PAPER 3–5, BRIGHT 6 a FLASH 7. Nejde číst 6144 bajtů v lineárním pořadí scanlinů.

Rutina `$6B1C` dostane cíl v HL, zdroj v DE, výšku na `$5ECB`, šířku na `$5ECC` v buňkách a atribut na `$5ECD`. Uvnitř buňky čte osm bajtů shora dolů. Buňky jdou zleva doprava, ale **řádky buněk jdou odspodu nahoru**. Kopíruje celé obdélníky včetně nul. Starý podklad obnovuje `$6C8C`, nový snímá `$6CE3`. Podklad Horace je na `$6972`. Průhlednost v prohlížeči grafiky vyjadřuje nulové bity vzoru. V herní simulaci je nutné zachovat přepis nul i změnu atributů.

| Grafika | Zdroj | Interpretace |
|---|---|---|
| Horace, směry nahoru / vpravo / dolů / vlevo | Tabulky `$5D36` a `$5DBE`, po čtyřech 16bitových ukazatelích | Dvě fáze na směr, 16 × 16 px. `$7ECE` mění fázi s děličem 2. |
| Držení vlákna a sestup | `$5B00/$5B20`, znovu využité směrové snímky, `$5E46/$5E66` | `$7BCE` vybírá podle osmidílné fáze. Poslední pár používá také dupání. |
| Zasažený Horace | `$5D5E/$5E86/$5EA6` | Střídání běžné a zasažené pózy, pak konečná kresba. |
| Pavouci | `$65A6/$65C6/$65E6/$6606` | Dvě chodecké fáze, uváznutí a svislá póza. |
| Dopad pavouka | tabulka `$6626` | Po nastavení čítače na 5 se vykreslí `$662E/$664E/$666E/$668E` a nakonec prázdný díl `$669E`. Poslední snímek přesahuje do nulové oblasti. |
| Terén a síť | `$5B40/$5B50/$5B60`, `$5BCD`, `$5CE6/$5D06`, `$6556–65A5` | Hrana skály, srpek, svah, pás 32 × 8, základna 32 × 8, žebřík 16 × 24 a pět stavů sítě 16 × 8. |
| Titulek | `$66BE/$670E/$675E` | Každý pás má 5 × 16 zdrojových bajtů. Jeden bajt představuje dva sousední čtverce 8 × 8, po čtyřech bitech na čtverec. Každý bit řídí blok 4 × 4 px. `$6FDF` ho rozvine na 256 × 40. |

Hory používají azurový podklad, modrého Horace (atribut $29), žlutý srpek a červené pavouky (`$5CD0` a kopie do `$5FF2–FE`). Propast má žlutý podklad, modrého Horace a červené pavouky (`$63D7`). Doupě má černý podklad, zeleného Horace, červené pavouky a bílou síť (`$6514`). Při budoucí výměně výtvarných podkladů ponech původní hodnoty, ze kterých se odvozují kolize a stav sítě.

## Sérum, skóre a stupňování obtížnosti

`$6902` je zásoba séra. `$6C0E` ji při smrti jednou sníží. Při výsledku nula nastaví příznak ukončení a zprávu 1, jinak zprávu 2. `$6E36` vytiskne text z `$6829/$684F/$6872`, vyčká třicet průchodů zpožděním a řádek smaže. V prvních dvou scénách fáze smrti dospěje na 8 a scéna se postaví znovu. Doupě přes `$7F07` obnoví podklady hráče i pavouků, odstraní běžící efekt a uvolní sloty pro opětovné nasazení. Rozložení pater a zbývající počet pavouků přitom zůstávají součástí rozehrané vlny.

`$68BA–BF` je šest ASCII číslic, z nichž posledních pět se zobrazuje. `$6A4A` přičítá čekající přírůstek z `$5ECA` do číslice stovek, `$6A8A` normalizuje přenos a výpůjčku. Jedno zvýšení o 1 tedy přidá 100 bodů. Příklady jsou vytvoření stupně v horách (`$61DB`), nasazení horského pavouka (`$707B`), akce na vlákně (`$7A34`) a shoz pavouka v doupěti (`$75A5`). Číslice rekordu jsou na `$68C0–C4`, porovnávají se od nejvyšší při ukončení hry. Panel vypisuje ROM přes `$203C`, popisky jsou na `$67AE`.

Doupě počká, až zároveň doběhnou `$68EA` i grafický efekt `$696F`. `$6900` počítá dokončené vlny v aktuální návštěvě, `$68FF` udává jejich cílový počet (od 1 do 4). Dokončení přidá jedno sérum a zprávu 3. Před další vlnou roste počet pavouků do 8 a doba v pasti se zkracuje zpočátku po pěti krocích, dokud není pod 15. Při vstupu do doupěte je počet `2 × $68FF`, pro první návštěvu upravený na 3. Po celé trojici scén `$6032` navyšuje horskou obtížnost až na 5 a zkracuje výchozí vlákno od 10 po dvou. Titulek resetuje novou hru, rekord přežije.

## Klávesnice, náhoda a zvuk

| Akce | Původní klávesy | Výsledek `$6B6E` |
|---|---|---|
| Nahoru / skok | Q, 4, 9 | bit 0 masky C, směr B = 0 |
| Dolů / sesednout | Z, 3, 8 | bit 1, směr 2 |
| Vpravo | P, 2, 7 | bit 2, směr 1 |
| Vlevo | I, 1, 6 | bit 3, směr 3 |
| Dupat v doupěti | V, B, N, M | samostatné čtení řádků na `$7E6C` |

Bez směru vrací B=4. Při souběhu tlačítek zachová C všechny bity a v B vyhraje poslední z testovaných směrů. Kombinaci skoku s postupem vpravo tedy modeluj i přes masku C. S aktivuje čekání na klávesu v krajních řádcích matice (`$6BDD`). G a H současně nastaví `$68EB` a ukončí hru. Čtení vstupů jde přes port `$FE`, aktivní bit je nula.

`$6D3A` posouvá index `$5ED7` v tabulce od `$5B78`. Při dosažení 64 ho nastaví podle dolních šesti bitů obnovovacího registru R. `$6D56/$6D67` spojují dva či tři vzorky, z dalšího vzorku přenášejí nejprve bit 0 a pak bit 1. Prvních 63 bajtů obsahuje hodnoty 0–3. Index 63 však sáhne do prvního tónu smrti na $5BB7 a přečte $21. Při výchozím indexu 62 a registrech snapshotu vracejí tři samostatně spuštěné rutiny $21, $84 a $14. První složený výsledek tedy může přesáhnout čtyři bity. Pořadí volání rozhoduje o terénu, ozdobném vlákně, umístění žebříků, spawnu i rozhodování pavouků. Pro opakovatelný port zaznamenej také hodnoty při přetočení indexu.

Zvuk vytváří jednobitový reproduktor. `$6DF1` střídá na portu `$FE` hodnoty `$5FFE & $1F` a `$5FFE & 7`. Tím mění bit 4 a zachovává tři bity barvy okraje. B/C ovlivňují periodu a průběh, D počet opakování. Titulek používá BC=`$0310`, D=10, kontakt/přenos na vlákně BC=`$0310`, D=8, periodický krátký zvuk pohybu BC=2, DE=`$0080`, dokončení dupnutí BC=`$0410`, D=0. `$7B14` pro první tři fáze skoku čte trojice od `$5CDD`. Smrt má od fáze 6 trojice od `$5BB7`. Společná obsluha `$6C74` předává první bajt jako nízký bajt DE a další dva jako HL do ROM BEEPER `$03B5`, pak znovu vypíná přerušení. Smyčky zvuku i `$6C82` spotřebovávají čas celé hry. Jedna iterace logiky nemá pevnou délku 20 ms.

## Referenční obrazovky

[Referenční program](tools/reference.py) pokračuje z uloženého PC s dobovou ROM ze SkoolKitu. Přijme start na titulku a poté uvolní klávesy. Pro propast a doupě přesměruje PC přímo na příslušný CALL dispečeru se stavem čerstvě inicializované hry. Snímá skutečný výstup rutin, takže lze stejné obrazy znovu získat bez ručního hraní.

| Snímek | Místo odběru | Poloha Horace | Aktivní pavouci |
|---|---|---|---|
| Hory | 6. průchod přes `$6075` | `$5087` | 1 |
| Propast | 8. průchod přes `$6398` | `$48E0` | 1 |
| Doupě | 10. průchod přes `$64BF` | `$50CA` | 3 |

Tyto tři odběry zachycují vzhled samostatných scén. Pro ověření hry po jednotlivých krocích používej také výše uvedené průchody od titulku přes doupě až do dalšího okruhu.

### Nezávislé ověření proti Z80

Reviewer znovu sestavil výpis, porovnal každý bajt RAM a zopakoval tři odběry displeje. Z prvního průchodu přes `$6075` držel jeden krok Q a pak klávesu uvolnil. Počáteční adresa `$5087` postupně přešla přes `$5067, $5047, $5027, $5047, $5067, $5087`. Při současném Q+P byla posloupnost `$5068, $5049, $504A, $506B, $508C`. V izolované zkoušce čtyř dokončení dupnutí stál Horace na `$4861`, uvázlý pavouk na `$48A1`. Čítač klesl 4 → 3 → 2 → 1 → 0 a teprve poslední volání `$7DB2` změnilo stav pavouka ze 4 na 8.

Reviewer změřil izolovanou rutinu `$6DF1` od vstupu přes RET, bez přerušení a bez zdržení při přístupu ULA do RAM. Při `$5FFE=31` dal titulkový efekt 320 zápisů OUT za 299 218 T-stavů, efekt z `$7A38` 256 za 239 794, krátký puls 4 za 6 986 a dokončení dupnutí 32 za 60 338. Efekt z `$7A38` se ozve také před odečtením séra. Krátký puls závisí na odpočtu `$6904`; v horách zazní i při stání. V prvních dvou scénách vyžaduje `$5FC0=0`, v doupěti `$68F8=0` a nenulové `$68F7`.

### Použití atlasu

[Čitelný atlas s adresami](analysis/atlas.png) je určený pro identifikaci kresby. [Čistá pixelová maska](assets/sprites.png) a [souřadnice snímků](assets/atlas.js) slouží rendereru. U každého snímku jsou počátek a rozměry v pixelech, zdrojová adresa a původní atribut pro každý sloupec. U generovaného povrchu a vlákna se adresa opakuje, protože hra do stejného bufferu zapisuje nové vzorky. Obnovu provede `python tools/atlas.py` se SkoolKitem 10.0, Pillow a fontem Arial. Jiný TrueType font s češtinou lze vybrat pomocí `--font`. Web i `npm.cmd test` lze používat bez instalace balíčků.
