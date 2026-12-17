# Otthoni emlékeztetők (ipad-assistant)

Fali kijelző az otthoni iPadre és családi oldal a telefonokra.

- **Fali kijelző** (`#display`): pontos idő, a nap programjai, teljes képernyős emlékeztetők nagy *Kész* gombbal.
- **Családi oldal** (`#family`): emlékeztetők (időpont, napok, ismétlési időköz, határ, fontosság), programok, riasztások, családtagok.
- Ha egy emlékeztetőre a határig nem jön válasz, a családtagok telefonja push értesítést kap.

## Felépítés

| Fájl | Mire való |
| --- | --- |
| `index.html`, `style.css`, `app.js` | Az oldal (statikus, GitHub Pages szolgálja ki) |
| `config.js` | A Supabase projekt címe és nyilvános (publishable) kulcsa |
| `sw.js`, `manifest.webmanifest`, `icon-*.png` | Főképernyőre telepítés és push értesítés |
| `supabase/migrations/` | Az adatbázis táblái és hozzáférési szabályai |
| `supabase/functions/notify/` | Edge function, amely a push értesítéseket küldi |

Az adatokhoz csak a `members` táblában szereplő e-mail címekkel lehet hozzáférni.
Az első bejelentkező automatikusan családtag lesz; utána a Családi oldalon lehet újakat felvenni.
