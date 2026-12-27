# OpenVault CS2

**Alpha · [Windows x64](https://github.com/balimka/openvault-cs2/releases) · [MIT](../LICENSE) · [English](../README.md)**

Самостоятелно приложение за преглед на CS2 инвентар, складове и история на стойността им. Интерфейсът е на английски. Проектът използва собствен профил и база данни. Няма нужда от инсталация на CaseMove.

![Демо портфолио в OpenVault](overview.png)

## Първо стартиране

1. От версия 0.1.0-alpha.2 пусни еднократно `OpenVault-CS2-Setup-<версия>-x64.exe`. Инсталаторът няма цифров подпис. При първата ZIP версия разархивирай цялата папка и отвори `OpenVault CS2.exe`.
2. **Demo mode** показва примерни складове и графики. Тези данни се пазят само в паметта и не се смесват с реалната история. В демото прехвърлянията са изключени.
3. Преди връзка затвори CS2 и излез от други приложения за управление на инвентара, включително от иконата им в трея. Избери **Connect Steam → Get Steam QR code**. Сканирай кода в Steam Mobile и потвърди само своята заявка. OpenVault не изисква Steam парола.
4. Ако искаш автоматичен вход, избери **Remember me on this PC** преди заявката за код. В готовия Windows пакет включи **Settings → Start with Windows** за стартиране в трея след вход в Windows. По подразбиране е изключено. След преместване на папката обнови настройката от новото място.
5. **X** скрива прозореца в системния трей. Клик върху иконата го връща. За пълно затваряне избери **Quit** от менюто с десен бутон. **Settings → Sign out** изтрива запомнения вход и запазва историческите данни.

## Обновяване

При преминаване от ZIP изключи **Start with Windows** в старото приложение, ако е включено. Избери **Quit** от трея, инсталирай новата версия и включи отново настройката. Двете версии използват един и същ локален профил. Занапред пускай инсталираното приложение от менюто Start.

OpenVault проверява GitHub малко след стартиране и на всеки 4 часа, дори в трея и без вход в Steam. В **Settings → App updates** можеш да провериш ръчно и да видиш промените. Алфа версиите получават и предварителни издания. Стабилните версии получават само стабилни издания.

Избери **Download update**, а после **Restart & install**. Приложението проверява SHA-512 спрямо публикуваната в GitHub стойност. Рестартът за обновяване е блокиран при активно прехвърляне на предмети. При обикновено излизане няма автоматична инсталация.

## Преглед и прехвърляне

- **Overview** показва сумата на складовете. Свободните предмети в **Inventory** се оценяват отделно.
- Лентата над **Settings** брои проверените цени по уникални пазарни имена. Сивият кръг показва чакаща цена, а зеленият показва текущата заявка. Последната цена остава видима при обновяване. При ограничение от Steam виждаш часа за следващия опит.
- **Storage units** търси по име на склад, ID на склад или предмет в него. Избери ред, за да видиш съдържанието и времето на последната цена.
- **Price history** сравнява стойностите за 24 часа, 7 и 30 дни. Избери склад от списъка или посочи точка от графиката за детайли. Промените включват и добавените или извадените предмети. Реалната история започва с първата пълна оценка. Когато няма достатъчно данни, сравнението остава празно.
- **Move in** и **Move out** преместват по един предмет. Провери точния Asset ID и посоката преди потвърждение. При еднакви предмети можеш да филтрираш по Asset ID. При изтекло време за потвърждение провери инвентара и склада преди нов опит. Изчакай прехвърлянето да завърши, преди да пускаш CS2 или да излизаш.

## Данни и ограничения

- При сигнал от Steam за активна игра на същия акаунт OpenVault освобождава връзката с CS2, спира четенията и цените и изчаква. След освобождаване на сесията започва повторно свързване след 5 секунди. При фатална грешка или изтекъл вход може да се наложи повторно влизане.
- OpenVault използва най-ниската налична оферта в EUR от Steam Community Market. Това е ориентировъчна стойност преди такси. Първото зареждане може да отнеме време. Има поне 4 секунди между заявките, с допълнителни паузи при ограничения от Steam.
- Валидните цени се обновяват през около 15 минути. При повече от 225 различни пазарни имена прозорецът за оценка се увеличава до максимум 2 часа според дължината на опашката. Липсващи котировки, неизвестни имена и непълен склад могат да оставят стойността и общата сума празни. Записва се промяна на стойността или ново наблюдение след 15 минути при налични цени.
- На Windows профилът обикновено е в `%APPDATA%\OpenVault CS2`. Историята е в `openvault.sqlite`. Файлът съдържа локални данни по акаунти и не бива да се публикува. При запомнен вход Electron safeStorage защитава входа в `steam-login.bin`. Няма импорт на лични данни от други приложения.
- При връзка се използват Steam, Steam Community Market, публичният каталог [ByMykel/CSGO-API](https://github.com/ByMykel/CSGO-API) и Steam CDN за изображения. Каталогът се кешира локално за шест часа. Локалната база и историята не се изпращат към облачна услуга на OpenVault.

## Development

Use Node.js 24 and npm on Windows. The source ships with its own artwork, including the vault mark and six crate finishes.

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run build
npm.cmd run smoke
npm.cmd run pack:win
npm.cmd run smoke -- out/win-unpacked/resources/app.asar
npm.cmd run smoke:update
```

- `npm.cmd run dev` starts the Vite UI with sample data. Steam and desktop integration require Electron.
- `npm.cmd start` builds and launches the desktop client.
- `npm.cmd run icon` regenerates the Windows icon from `public/vault.svg`.
- Tests use fixtures and temporary databases. The smoke harness opens a hidden window using an isolated profile, captures sample screens in `screens/` and checks the bridge and offline runtime. It does not sign in, register startup or transfer real items.

## License

Original OpenVault code and artwork are released under MIT. Dependencies, public catalog content and Steam-hosted assets retain their respective licenses and ownership. Frontend license notices are generated in `dist/THIRD_PARTY_NOTICES.txt`. This community project is independent of Valve and Steam.
