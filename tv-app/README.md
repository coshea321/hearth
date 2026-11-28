# Hearth TV app (Fire TV)

A small Android app that opens Hearth full-screen on a Fire TV Stick, starting on the
**TV wall**: clock, weather, calendar, Grocery, To-do and the watchlist. The remote's
arrows move between items and OK ticks one off, exactly like a tap on the phone.

It is only a window onto the website. Every Hearth update reaches the TV by itself,
just as it reaches the phones; this app almost never needs changing.

## Install (once, about 10 minutes)

1. **Check the Fire TV can install apps.** Settings → My Fire TV. If there is a
   *Developer options* entry, you're fine. If not: Settings → My Fire TV → About,
   then press OK on the device name **7 times** until it says you're a developer.
   *(Newer models running Amazon's "Vega OS" cannot install Android apps at all.
   On those, open Hearth in the Silk browser instead and choose
   Settings → Wall screen → TV.)*
2. **Install "Downloader"** (free, by AFTVnews) from the Fire TV app store.
3. **Allow it to install apps:** Settings → My Fire TV → Developer options →
   *Install unknown apps* → **Downloader: On**.
4. Open Downloader and type this address:
   `https://github.com/coshea321/hearth/releases/download/hearth-tv/hearth-tv.apk`
   then **Install**. After it installs, choose **Done** and delete the downloaded
   file when Downloader offers.
5. Open **Hearth** from Your Apps (to pin it to the home row: press ☰ on it → Move).
6. **First open:** the Cloudflare login page appears. Type your email, then the code
   that's emailed to you. It remembers you for a month at a time. Then join the
   household with the room code as you would on a new phone, and the TV wall appears.

## Using it

- **Arrows** move the blue outline, **OK** ticks an item (OK again within 10 minutes
  undoes it).
- **Full app** (top left) opens the normal Hearth. The remote works there too, but
  some parts of the full app can't be reached by remote. **Back** brings you
  straight back to the TV wall, and after 3 minutes untouched it comes back by itself.
- **Back on the wall** sends Hearth to the background (it keeps running).
- The screen stays on while Hearth is open. Press Home on the remote to leave it.
- To stop it opening on the wall: Full app → ⚙️ Settings → *Wall screen on this
  device* → Off.

## Updating the app

Rarely needed (Hearth updates itself through the website). When `tv-app/` changes, a
new download is published at the same address. Because each build is signed by
GitHub's build machine, **uninstall the old one first** (Settings → Applications →
Manage installed applications → Hearth → Uninstall), then repeat step 4. You'll log
in and join the household again.

## How it's built

`tv-app/` is a plain Android project (one Java file, no libraries). The workflow
`.github/workflows/hearth-tv-app.yml` builds it on GitHub and publishes the APK to
the `hearth-tv` release. The app adds `HearthTV/1` to its user agent; Hearth reads
that to start on the TV wall (`hearthIsTvApp` in `src/js/20b-wall.js`) and to switch
on remote-control navigation everywhere.
