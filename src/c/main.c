#include <pebble.h>
#include "ring.h"
#include "text.h"
#include "live.h"
#include "calendars.h"

static const Face fixtures[] = {
#include "fixtures.h"
};
static const Face *data = &live;
static Window *window;
static GColor bg, fg, secondary, busy[6], orange;

static void select_theme(bool light) {
  bg = light ? GColorWhite : GColorBlack;
  fg = light ? GColorBlack : GColorWhite;
  secondary = light ? GColorFromHEX(0x555555) : GColorFromHEX(0xAAAAAA);
  // Calendar palette order matches feeds.js. Index zero is unoccupied.
  busy[1] = light ? GColorFromHEX(0x00AA55) : GColorFromHEX(0x55FFAA);
  busy[2] = light ? GColorFromHEX(0x0055FF) : GColorFromHEX(0x55AAFF);
  busy[3] = light ? GColorFromHEX(0xAA00FF) : GColorFromHEX(0xAA55FF);
  busy[4] = light ? GColorFromHEX(0xFF0055) : GColorFromHEX(0xFF55AA);
  busy[5] = light ? GColorFromHEX(0xAA5500) : GColorFromHEX(0xFFFF55);
  orange = light ? GColorFromHEX(0xFF5500) : GColorFromHEX(0xFFAA00);
}

static int bearing(int minutes) {
  return minutes * TRIG_MAX_ANGLE / 720;
}

static GPoint rotate(int x, int y, int angle) {
  int s = sin_lookup(angle), c = cos_lookup(angle);
  return GPoint(130 + ((x*c - y*s + 32768) >> 16), 130 + ((x*s + y*c + 32768) >> 16));
}

static void line(GContext *ctx, GColor color, int width, GPoint a, GPoint b) {
  graphics_context_set_stroke_color(ctx, color);
  graphics_context_set_stroke_width(ctx, width);
  graphics_draw_line(ctx, a, b);
}

static void radial(GContext *ctx, GColor color, int width, int angle, int inner, int outer) {
  line(ctx, color, width, rotate(0, -inner, angle), rotate(0, -outer, angle));
}

// Native lines round even widths down. Rasterize flat-ended dial marks in half pixels.
static void strip(GBitmap *fb, int angle, int inner, int outer, int width, GColor color) {
  int c = cos_lookup(angle), s = sin_lookup(angle);
  GPoint a = rotate(0, -inner, angle), b = rotate(0, -outer, angle);
  for (int y = MIN(a.y,b.y) - width; y <= MAX(a.y,b.y) + width; y++) {
    GBitmapDataRowInfo row = gbitmap_get_data_row_info(fb, y);
    for (int x = MAX(row.min_x, MIN(a.x,b.x) - width); x <= MIN(row.max_x, MAX(a.x,b.x) + width); x++) {
      int dx = 2*x - 259, dy = 2*y - 259;
      int along = dx*s - dy*c, across = dx*c + dy*s;
      if (along >= 2*inner*TRIG_MAX_RATIO && along < 2*outer*TRIG_MAX_RATIO &&
          across >= -width*TRIG_MAX_RATIO && across < width*TRIG_MAX_RATIO) row.data[x] = color.argb;
    }
  }
}

static void calendar(GContext *ctx) {
  // Union clipped events at minute resolution. Include yesterday's overnight tail.
  static uint8_t occupied[720];
  memset(occupied, 0, sizeof(occupied));
  if (data == &live && calendars_fill(occupied, time(NULL) / 60)) {
    graphics_context_set_fill_color(ctx, orange);
    graphics_fill_circle(ctx, GPoint(49, 130), 2);
  }
  for (int i = 0; i < data->event_count; i++) {
    int start = data->events[i][0], end = data->events[i][1];
    int duration = (end - start + 1440) % 1440;
    int from = (start - data->local + 1440) % 1440;
    for (int t = from - 1440; t <= from; t += 1440) {
      for (int j = MAX(0, t); j < MIN(720, t + duration); j++) occupied[j] = 1;
    }
  }
  for (int i = 0; i < 720;) {
    if (!occupied[i]) { i++; continue; }
    int start = i;
    graphics_context_set_fill_color(ctx, busy[occupied[start]]);
    while (i < 720 && occupied[i] == occupied[start]) i++;
    int a = bearing((data->local + start) % 720);
    graphics_fill_radial(ctx, GRect(25,25,210,210), GOvalScaleModeFitCircle, 5, a, a + bearing(i-start));
  }
}

static void temperature(GBitmap *fb, int slot, int minutes, bool current) {
  char buf[8];
  snprintf(buf, sizeof(buf), "%d\xb0", data->temps[slot]);
  int a = bearing(minutes % 720);
  bool flip = a > TRIG_MAX_ANGLE/4 && a < 3*TRIG_MAX_ANGLE/4;
  label(fb, TEMP, buf, rotate(0, -120, a), a + (flip ? TRIG_MAX_ANGLE/2 : 0),
        current ? bg : fg, current ? fg : bg, current);
}

static void temperatures(GBitmap *fb) {
  int hour = data->local / 60;
  ring_draw(fb, hour, data->temps);
  for (int sign = -1; sign <= 1; sign += 2) {
    int best = 0;
    for (int i = 1; i < 12; i++) {
      if (sign * data->temps[i] > sign * data->temps[best]) best = i;
    }
    if (!best) continue;
    int end = best;
    while (end < 11 && data->temps[end+1] == data->temps[best]) end++;
    temperature(fb, best, hour*60 + (best+end)*30, false);
  }
  temperature(fb, 0, hour*60, true);
}

static void icon(GContext *ctx) {
  if (data->kind == NONE) return;
  GColor blue = GColorFromHEX(0x0055AA);
  if (data->kind == SNOW) {
    for (int i = 0; i < 6; i++) {
      int a = bearing(i*120);
      GPoint tip = rotate(0,-11,a), fork = rotate(0,-6,a);
      line(ctx, blue, 1, GPoint(150,70), GPoint(tip.x+20,tip.y-60));
      for (int j = -4; j <= 4; j += 8) {
        GPoint p = rotate(j,-9,a);
        line(ctx, blue, 1, GPoint(fork.x+20,fork.y-60), GPoint(p.x+20,p.y-60));
      }
    }
    return;
  }
  graphics_context_set_fill_color(ctx, secondary);
  graphics_fill_circle(ctx, GPoint(150,65), 6);
  graphics_fill_rect(ctx, GRect(139,64,23,10), 5, GCornersAll);
  if (data->kind == RAIN) {
    for (int x = 144; x <= 158; x += 7) line(ctx, blue, 1, GPoint(x,77), GPoint(x-1,81));
  } else {
    line(ctx, GColorYellow, 3, GPoint(152,70), GPoint(148,75));
    line(ctx, GColorYellow, 3, GPoint(148,75), GPoint(153,75));
    line(ctx, GColorYellow, 3, GPoint(153,75), GPoint(147,83));
  }
}

static void sword(GContext *ctx, int a, bool hour) {
  int stem = hour ? 15 : 17, w = hour ? 8 : 5, shoulder = hour ? 50 : 77;
  GPoint points[] = {rotate(0,0,a), rotate(0,-stem,a), rotate(-w,-stem-6,a),
    rotate(-w,-shoulder,a), rotate(0,hour ? -65 : -92,a), rotate(w,-shoulder,a),
    rotate(w,-stem-6,a), rotate(0,-stem,a)};
  for (int width = 5; width >= 3; width -= 2) {
    for (int i = 1; i < 8; i++) line(ctx, width == 5 ? bg : fg, width, points[i-1], points[i]);
  }
}

static void draw_status(GContext *ctx, BatteryChargeState battery) {
  if (!battery.is_charging && battery.charge_percent < 10) {
    graphics_context_set_fill_color(ctx, orange);
    graphics_fill_rect(ctx, GRect(57,124,20,12), 2, GCornersAll);
    graphics_fill_rect(ctx, GRect(78,127,2,6), 0, GCornerNone);
    graphics_context_set_fill_color(ctx, bg);
    graphics_fill_rect(ctx, GRect(59,126,16,8), 0, GCornerNone);
    line(ctx, orange, 1, GPoint(61,127), GPoint(61,132));
  }
  if (!connection_service_peek_pebble_app_connection()) {
    const GPoint rune[] = {{59,158}, {69,148}, {64,143}, {64,163}, {69,158}, {59,148}};
    for (size_t i = 1; i < ARRAY_LENGTH(rune); i++) line(ctx, fg, 1, rune[i-1], rune[i]);
    line(ctx, orange, 1, GPoint(73,150), GPoint(79,156));
    line(ctx, orange, 1, GPoint(73,156), GPoint(79,150));
  }
}

static void draw(Layer *layer, GContext *ctx) {
  graphics_context_set_fill_color(ctx, bg);
  graphics_fill_rect(ctx, layer_get_bounds(layer), 0, GCornerNone);
  calendar(ctx);
  icon(ctx);
  BatteryChargeState battery = battery_state_service_peek();
  if (data == &live) draw_status(ctx, battery);
  int utc = (data->local - data->offset + 1440) % 1440;
  int a = bearing(utc % 720);
  GBitmap *fb = graphics_capture_frame_buffer(ctx);
  if (fb) {
    for (int i = 0; i < 60; i++) {
      bool hour = i % 5 == 0;
      strip(fb, bearing(i*12), hour ? 110 : 118, 124, hour ? 5 : 2, hour ? fg : secondary);
    }
    if (!data->missing_temps) temperatures(fb);
    label(fb, WEATHER, data->probability, GPoint(data->kind == NONE ? 130 : 118,70), 0, fg,bg,false);
    label(fb, COUNTDOWN, data->countdown, GPoint(130,93), 0, secondary,bg,false);
    label(fb, WEEKDAY, data->weekday, GPoint(163,130), 0, fg,bg,false);
    label(fb, DATE, data->date, GPoint(196,130), 0, bg,fg,true);
    label(fb, CLOCK, data->clock, GPoint(130,176), 0, fg,bg,false);
    if (data == &live && battery.is_charging) {
      char percent[5];
      snprintf(percent, sizeof(percent), "%u%%", battery.charge_percent);
      label(fb, WEATHER, percent, GPoint(77,130), 0, fg,bg,false);
    }
    strip(fb, a, 0, 70, 4, orange);
    char digits[4];
    snprintf(digits, sizeof(digits), "%02d", utc / 60);
    label(fb, UTC, digits, rotate(0,-83,a), 0, orange,bg,false);
    graphics_release_frame_buffer(ctx, fb);
  }
  if (data->stale) {
    graphics_context_set_fill_color(ctx, orange);
    graphics_fill_circle(ctx, GPoint(97,93), 2);
  }
  for (int i = 0; i < data->mark_count; i++) {
    int t = data->marks[i];
    if ((t - data->local + 1440) % 1440 >= 720) continue;
    radial(ctx, bg, 5, bearing(t % 720), 112, 130);
    radial(ctx, orange, 3, bearing(t % 720), 112, 130);
  }
  sword(ctx, bearing(data->local % 720), true);
  sword(ctx, bearing(data->local % 60 * 12), false);
  GColor colors[] = {fg, orange, bg};
  for (int i = 0; i < 3; i++) {
    graphics_context_set_fill_color(ctx, colors[i]);
    graphics_fill_circle(ctx, GPoint(130,130), 8 - 3*i);
  }
}

static void select_fixture(const Tuple *fixture) {
  if (!fixture || fixture->type != TUPLE_CSTRING || !fixture->length) return;
  const char *name = fixture->value->cstring;
  if (name[fixture->length - 1] != '\0') return;
  if (!strcmp(name, "live")) data = &live;
  for (size_t i = 0; i < ARRAY_LENGTH(fixtures); i++) {
    if (!strcmp(name, fixtures[i].name)) data = &fixtures[i];
  }
}

static void tick(struct tm *time, TimeUnits changed) {
  if (data != &live) return;
  select_theme(live_update());
  layer_mark_dirty(window_get_root_layer(window));
}

static void received(DictionaryIterator *iter, void *context) {
  select_fixture(dict_find(iter, MESSAGE_KEY_Fixture));
  live_receive(iter);
  if (data == &live) {
    select_theme(live_update());
  } else {
    int preview = setting(dict_find(iter, MESSAGE_KEY_Light), -1);
    if (preview == 0 || preview == 1) select_theme(preview);
  }
  layer_mark_dirty(window_get_root_layer(window));
}

static void battery_changed(BatteryChargeState state) {
  if (data == &live) layer_mark_dirty(window_get_root_layer(window));
}

static void connection_changed(bool connected) {
  if (data == &live) layer_mark_dirty(window_get_root_layer(window));
}

int main(void) {
  text_init();
  live_init();
  app_message_register_inbox_received(received);
  app_message_open(256, 64);
  select_theme(live_update());
  window = window_create();
  layer_set_update_proc(window_get_root_layer(window), draw);
  window_stack_push(window, false);
  tick_timer_service_subscribe(MINUTE_UNIT, tick);
  battery_state_service_subscribe(battery_changed);
  connection_service_subscribe((ConnectionHandlers){.pebble_app_connection_handler = connection_changed});
  app_event_loop();
  connection_service_unsubscribe();
  battery_state_service_unsubscribe();
  tick_timer_service_unsubscribe();
  window_destroy(window);
}
