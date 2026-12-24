# slim almanac · Pebble Round 2

Native `gabbro` watch face. Local time, date and UTC run on the watch. Weather, automatic themes and up to four Google Calendar iCal feeds use the optional phone companion.

## CloudPebble

In [CloudPebble](https://cloudpebble.repebble.com/), import the project ZIP or the `main` branch of `masterful/slim-almanac` once published. The project root contains `package.json`. Build as a native C watch face for Pebble Round 2 (`gabbro`), with PebbleKit JS entry point `src/pkjs/index.js`. The manifest declares `ical.js` and the raw glyph resource. No custom build steps, credentials or local design files are required.

## Local build

With npm and Pebble SDK 4.44 or newer active:

```sh
npm ci
pebble build
pebble install --emulator gabbro
pebble send-app-message --emulator gabbro --string 10000=freeze --int 10001=1
```

The last command selects a frozen preview. `10000` selects a fixture by name; `10001` sets preview dark (`0`) or light (`1`). Send `--string 10000=live` or relaunch for live time.

## Phone settings

In the Pebble app, open the face's settings and select **Auto**, **Light** or **Dark**. Manual overrides persist. To enable solar times and weather, turn on **Weather and solar times**, save and allow location access. Without this opt-in the companion makes no location or forecast requests. Auto defaults to dark without solar data.

- Location is rounded to 0.01° and sent to [Open-Meteo](https://open-meteo.com/) over HTTPS on startup, on settings changes and hourly, with retries after missed updates. No API key is needed for personal non-commercial use. The watch receives temperatures, precipitation and solar times, not coordinates.
- Sunrise and sunset switch Auto; the other two orange boundaries are civil dawn and dusk. Times are estimated from solar elevation on the phone. Two days of boundaries are cached.
- An orange dot by the countdown means the cache is at least two hours old. Missing or expired precipitation shows `--`, not `Dry`. Temperatures disappear when the cache no longer covers all 13 samples. Disabling weather clears the watch forecast. Local and UTC time keep running offline.

### Calendars

1. In Google Calendar on the web, choose **Settings → [calendar] → Integrate calendar → Secret address in iCal format**. Workspace administrators may disable this. Never make a work calendar public to bypass a restriction.
2. In the face settings, tap **+ Add calendar**, enter a label and paste the address. Choose Green, Blue, Purple, Pink or Amber. Repeat for up to four calendars. Only Google Calendar HTTPS `basic.ics` subscription URLs are accepted.
3. Use **Up** and **Down** to set priority, then **Save**. The first busy calendar wins each minute. Lower-priority colours resume after the overlap. Leave an existing link blank to keep it, or use **Remove** and save.

Treat the links like passwords. They grant read access to the underlying feeds and are kept in the companion's local storage, not a secure vault. The companion fetches full feeds directly from Google and parses them locally using [ical.js 2.2.1](https://github.com/kewisch/ical.js/tree/v2.2.1) (MPL-2.0). Only opaque IDs, priority, colour, status and minute-level availability reach the watch. No calendar credentials belong in the repository or chat.

Feeds refresh at launch, on settings changes and every 30 minutes while connected, independently of weather. An orange dot near 9 o'clock means at least one feed is missing, failed or stale. The watch retains the last good busy times in memory for up to four hours. Transparent and cancelled events are ignored. Feeds over 8 MiB or with unresolved time zones are treated as unavailable.

## Resources

The preview snapshots are compiled from `src/c/fixtures.h`. The 2-bit glyphs in `resources/data/glyphs.bin` are derived from Liberation Sans ([license](resources/Liberation-LICENSE.txt)).
