# Publishing Putt Hippo on the App Store

This runbook covers the store channels: the iPhone (and iPad) app, and the
Mac app on the Mac App Store. Both are listed under **Games**. Game Center
isn't used. Duel Hippo's `STORE-PUBLISHING.md` is the fuller original; this
one keeps what differs for Putt Hippo.

You need a paid Apple Developer Program membership (team `2C564TQ2FY`) and a
Mac with Xcode. None of this is required for the DMG, Windows, Linux or web
releases, which `make release` ships as before.

## How the pieces fit

| Store | Built by | Uploaded by | Submitted by |
| --- | --- | --- | --- |
| iPhone and iPad | `make ios-archive` (Capacitor, Xcode) | the Release workflow on a tag, or `make ios-upload` | `make ios-submit`, or the web console |
| Mac App Store | `make mas` (Electron, `build.mas`), by hand | `make mas-upload`, or Transporter | the web console |

There is **one App Store Connect record**, bundle ID `com.putthippo.app`, with
two platforms, iOS and macOS ("universal purchase"). If the record has only
iOS so far, open it and add macOS from the **+** next to the platform list in
the sidebar.

The Mac App Store app runs the same code as the DMG. Electron sets
`process.mas` in a store build, and that one flag switches off:

- the auto-updater (`app/updater.js`), because the App Store does the updating
- Help ▸ Check for Updates… (`app/main.js`) and the Updates row in Settings
  (`web/scripts/updates.js`)
- the sponsor link in About (`web/scripts/about.js`). Guideline 3.1.1 bars links
  to payment outside the app, and the iPhone app leaves it off for the same
  reason.

Every store build bakes in the match server: `NET_URL`, or `STORE_NET_URL`
(the deployed server) when `NET_URL` is empty, so a store build never ships
without multi-player and the daily board.

The App Store Connect API key is the herd's,
`~/.appstoreconnect/private_keys/AuthKey_X3M2YK7357.p8` (`ASC_KEY_ID`,
`ASC_ISSUER_ID` in the Makefile). `release.env` or the environment can name
another.

## App information (shared by both platforms)

- **Category:** primary **Games**, subcategory **Sports** (and **Puzzle** if
  you like). The Mac build's `LSApplicationCategoryType` is
  `public.app-category.sports-games`.
- **Age rating:** there's no violence. Players see each other's three-letter
  initials on the daily board, and names and putts in a room, so answer the
  user-generated content questions with that in mind. Rooms have quick chat,
  but only preset lines built into the app: no typed text, no voice. There's
  no web browsing.
- **Privacy Policy URL:** `https://hippoherd.com/putthippo/privacy.html`.
- **App Privacy**, answered from that page:
  - **Identifiers ▸ User ID.** The random player id, used for App
    Functionality. Not linked to identity, not used for tracking.
  - **User Content ▸ Gameplay Content.** The initials and strokes the daily
    board keeps, used for App Functionality. Not linked to identity, not used
    for tracking.
  - Nothing else: no accounts, ads, analytics or tracking.

Export compliance is already answered: both builds carry
`ITSAppUsesNonExemptEncryption = false`. The game uses only HTTPS and WSS,
which are exempt.

## The Mac app

### Certificates and profiles

The Mac App Store needs **Apple Distribution** (signs the `.app`), **Mac
Installer Distribution** (signs the `.pkg`; the keychain calls it *3rd Party
Mac Developer Installer: Jason Figge (2C564TQ2FY)*) and, for `make mas-dev`,
**Apple Development**. The DMG's Developer ID certificate can't stand in for
them. Check:

```sh
security find-identity -v | grep -E "Apple Distribution|3rd Party Mac Developer Installer|Apple Development"
```

Two provisioning profiles for `com.putthippo.app`, from developer.apple.com ▸
Profiles:

- **Mac App Store Connect** (Distribution), with the Apple Distribution
  certificate: save it as **`src/packaging/embedded.provisionprofile`**.
- **macOS App Development**, with the Apple Development certificate and this
  Mac (registered under Devices by its Provisioning UDID): save it as
  **`src/packaging/development.provisionprofile`**.

Both are git-ignored (`*.provisionprofile`). Without them, `make mas` and
`make mas-dev` print a message and do nothing. A profile names the certificate
it authorises, so regenerate both whenever a certificate is re-issued: the
build would still succeed, then fail App Store validation (or, for mas-dev, be
killed at launch).

### Test the sandbox first

```sh
make mas-dev
open "dist/mas-dev-arm64/Putt Hippo.app"     # the folder's name follows this Mac's arch
```

The sandbox is the one real difference from the DMG, and this build is the
only place to see what it refuses. Check:

- Today's course plays, with sound, and fullscreen works.
- The daily board loads. This proves the `network.client` entitlement.
- A room with a browser on hippoherd.com joins and plays a hole.
- Quit and relaunch: initials, settings and days played are still there.
- About shows no sponsor link; Settings has no Updates row; the Help menu has
  no Check for Updates….

### Build, check and upload

```sh
make mas
```

This writes `dist/mas-universal/Putt-Hippo-<version>-universal.pkg`, signed,
with build number `BUILD_NUMBER` (yyDDDHHMM, as the iPhone build uses). Check
it before uploading:

```sh
APP="dist/mas-universal/Putt Hippo.app"
codesign -dvvv "$APP" 2>&1 | grep -E "Authority=Apple Distribution|TeamIdentifier=2C564TQ2FY"
codesign -d --entitlements - --xml "$APP"
lipo -archs "$APP/Contents/MacOS/Putt Hippo"  # x86_64 arm64
pkgutil --check-signature dist/mas-universal/*.pkg
```

The entitlements are ours (`app-sandbox`, `cs.allow-jit`, `network.client`)
plus what signing adds from the profile: the application and team
identifiers and an `application-groups` entry, which Electron needs under the
sandbox. `pkgutil` may call the installer certificate "issued by Apple
(Development)"; that's a quirk of Mac Installer Distribution, not a wrong
certificate.

Then upload:

```sh
make mas-upload
```

or drag the `.pkg` into Apple's **Transporter** app.

### Store listing and submit

On the **macOS** version page (the same version number as `src/package.json`):

1. **Screenshots** at 16:10, for example 2880×1800 or 1440×900, from the
   running app with ⇧⌘5.
2. **Description, keywords and the reviewer note**, as the iOS page's, with
   the Mac's controls in the note.
3. Once processing is done, choose the build under **Build**, then **Add for
   Review** ▸ **Submit**.

## Every later release

1. `make release VERSION=x.y.z`: desktop, web, and the iPhone build to
   TestFlight.
2. `make mas`, then `make mas-upload`.
3. Create version `x.y.z` on the macOS page (and the iOS page, or let
   `make ios-submit` make it) and submit when you want it reviewed.

A store version's number must match `src/package.json`. Build numbers take
care of themselves. Only once an app is live does it get a badge on
hippoherd.com's Putt Hippo page (CLAUDE.md).

## Things to know

- **GPL and the App Store.** The App Store's terms are widely held to conflict
  with the GPL's. As the sole copyright holder you can publish your own work
  there anyway. Outside contributions would need their authors' permission
  for store distribution.
- **Progress doesn't carry over to the Mac App Store app.** The sandboxed app
  keeps its data in its own container, so initials, settings and days played
  from the DMG don't move across. The two can be installed side by side.
- **Review guideline 4.2 (minimum functionality)** sometimes catches apps built
  on web views. Putt Hippo is a full game that plays offline (a day's course is
  laid out on the device), so it should pass.
- **CI.** The Mac App Store build is made by hand, as Duel Hippo's is. To
  automate it, model Chip Hippo's `store-mas` job (`../chiphippo`, its
  `release.yml`); the Makefile already keeps `CSC_LINK` when
  `MAS_PROVISIONING_PROFILE_BASE64` is set.
