#include "live.h"
#include "calendars.h"

Face live;

enum { KEY_THEME = 1, KEY_ENABLED, KEY_FORECAST };
enum { AUTO, LIGHT, DARK };
static int theme;
static bool enabled;
static int last_request;

// Version 1 from pkjs/forecast.js: version, UTC minute (LE32), daylight,
// 40 offset temperatures, kind, probability, countdown (LE16), solar marks.
typedef struct {
  uint8_t version, fetched[4], light, temps[40], kind, probability, duration[2], marks[32];
} Forecast;
static Forecast forecast;

static bool valid_forecast(const Forecast *f) {
  return f->version == 1 && f->light <= 1 && f->kind <= STORM && f->probability <= 100;
}

static int read16(const uint8_t *p) { return p[0] | p[1] << 8; }

void live_init(void) {
  theme = persist_read_int(KEY_THEME);
  if (theme < AUTO || theme > DARK) theme = AUTO;
  enabled = persist_read_bool(KEY_ENABLED);
  if (!enabled) return;
  int size = persist_read_data(KEY_FORECAST, &forecast, sizeof(forecast));
  if (size != (int)sizeof(forecast) || !valid_forecast(&forecast)) forecast = (Forecast){0};
}

void live_receive(DictionaryIterator *iter) {
  calendars_receive(iter);
  int mode = setting(dict_find(iter, MESSAGE_KEY_Theme), theme);
  int use = setting(dict_find(iter, MESSAGE_KEY_Enabled), enabled);
  Tuple *packet = dict_find(iter, MESSAGE_KEY_Forecast);
  if (mode >= AUTO && mode <= DARK && theme != mode) {
    theme = mode;
    persist_write_int(KEY_THEME, theme);
  }
  if ((use == 0 || use == 1) && enabled != use) {
    enabled = use;
    last_request = 0;
    persist_write_bool(KEY_ENABLED, enabled);
    if (!enabled) {
      memset(&forecast, 0, sizeof(forecast));
      persist_delete(KEY_FORECAST);
    }
  }
  if (!enabled || !packet || packet->type != TUPLE_BYTE_ARRAY || packet->length < 50 ||
      packet->length > sizeof(forecast) || packet->length % 2) return;
  Forecast next = {0};
  memcpy(&next, packet->value->data, packet->length);
  if (!valid_forecast(&next)) return;
  forecast = next;
  persist_write_data(KEY_FORECAST, &forecast, sizeof(forecast));
}

static void request_updates(int now, bool weather) {
  if (last_request && now >= last_request && now - last_request < 15) weather = false;
  bool calendar = calendars_due(now);
  if (!weather && !calendar) return;
  DictionaryIterator *out;
  if (app_message_outbox_begin(&out) != APP_MSG_OK) return;
  dict_write_uint8(out, MESSAGE_KEY_Refresh, (weather ? 1 : 0) | (calendar ? 2 : 0));
  if (app_message_outbox_send() != APP_MSG_OK) return;
  if (weather) last_request = now;
  if (calendar) calendars_requested(now);
}

static void temperatures(int now, int fetched) {
  // Interpolate UTC samples at the local whole hour, including half-hour zones.
  int start = now - live.local % 60;
  int index = start / 60 - fetched / 60 + 1;
  int fraction = start % 60;
  if (index < 0 || index + 12 + !!fraction >= (int)sizeof(forecast.temps)) return;
  for (int i = 0; i < 13; i++) {
    int a = forecast.temps[index+i], b = forecast.temps[index+i+!!fraction];
    if (!a || !b) return;
    live.temps[i] = (a*(60-fraction) + b*fraction + 30) / 60 - 128;
  }
  live.missing_temps = false;
}

static void precipitation(int age) {
  int left = (int16_t)read16(forecast.duration) - age;
  if (forecast.kind == NONE) {
    if (left <= 0) return;
    strcpy(live.probability, "Dry");
  } else {
    if (left <= -60) return;
    left = MAX(left, 0);
    live.kind = forecast.kind;
    snprintf(live.probability, sizeof(live.probability), "%d%%", forecast.probability);
  }
  int unit = left >= 1440 ? 1440 : left >= 60 ? 60 : 1;
  snprintf(live.countdown, sizeof(live.countdown), "%d %s", left / unit,
           unit == 1440 ? "day" : unit == 60 ? "hr" : "m");
}

static bool update_solar(int fetched, int age) {
  bool light = forecast.light;
  for (unsigned i = 0; i < sizeof(forecast.marks); i += 2) {
    int mark = read16(forecast.marks + i), delta = mark & 0x7fff;
    if (!delta) break;
    if (delta <= age && (mark & 0x8000)) light = !light;
    if (delta < age || delta >= age + 720 || live.mark_count == ARRAY_LENGTH(live.marks)) continue;
    time_t when = (fetched + delta) * 60;
    struct tm local = *localtime(&when);
    live.marks[live.mark_count++] = 60 * local.tm_hour + local.tm_min;
  }
  return light;
}

bool live_update(void) {
  static const char *days[] = {"Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"};
  time_t stamp = time(NULL);
  struct tm local = *localtime(&stamp), utc = *gmtime(&stamp);
  int now = stamp / 60, fetched = utc_minute(forecast.fetched), age = now - fetched;
  live = (Face){.probability = "--", .countdown = "--", .missing_temps = true};
  live.local = local.tm_hour * 60 + local.tm_min;
  live.offset = live.local - (utc.tm_hour * 60 + utc.tm_min);
  strcpy(live.weekday, days[local.tm_wday]);
  bool use_24h = clock_is_24h_style();
  strftime(live.clock, sizeof(live.clock), use_24h ? "%H:%M" : "%I:%M", &local);
  if (!use_24h && live.clock[0] == '0') memmove(live.clock, live.clock + 1, sizeof(live.clock) - 1);
  strftime(live.date, sizeof(live.date), "%d", &local);
  bool light = false;
  request_updates(now, enabled && (!forecast.version || now / 60 != fetched / 60 || age < 0));
  if (enabled && forecast.version && age >= 0 && age < 2880) {
    light = update_solar(fetched, age);
    temperatures(now, fetched);
    precipitation(age);
    live.stale = age >= 120;
  }
  return theme == AUTO ? light : theme == LIGHT;
}
