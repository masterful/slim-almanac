#include "ring.h"

static uint8_t channel(int a, int b, int fraction, int threshold) {
  // Anchors are already expressed in Pebble channel units, fraction in 1/5120.
  int value = a * 5120 + (b - a) * fraction;
  return (value + 160 + threshold * 320) / 5120;
}

static uint8_t color(int x, int y, int hour, const int8_t *temps) {
  static const uint8_t bayer[4][4] = {{0,8,2,10},{12,4,14,6},{3,11,1,9},{15,7,13,5}};
  static const int anchors[][3] = {{0,0,2},{1,2,3},{3,3,0},{2,0,0}};
  int angle = atan2_lookup(2*x - 259, 259 - 2*y);
  int slot = (angle * 12 * 256 / TRIG_MAX_ANGLE + (12 - hour % 12) * 256) % 3072;
  int i = slot / 256;
  int temp = (temps[i] + 20) * 256 + (temps[i+1] - temps[i]) * (slot % 256);
  temp = MIN(60 * 256, MAX(0, temp));
  int band = MIN(2, temp / 5120), fraction = temp - band * 5120;
  int result = 3;
  for (int j = 0; j < 3; j++) {
    result = result * 4 + channel(anchors[band][j], anchors[band+1][j], fraction, bayer[y%4][x%4]);
  }
  return result;
}

void ring_draw(GBitmap *fb, int hour, const int8_t temps[13]) {
  // Store only the two runs outside r126 in each circular framebuffer row.
  static uint8_t cache[4096];
  static uint16_t start[260];
  static int last_hour = -1;
  static int8_t last_temps[13];
  bool rebuild = last_hour != hour || memcmp(last_temps, temps, sizeof(last_temps));
  int pos = 0;
  for (int y = 0; y < 260; y++) {
    GBitmapDataRowInfo row = gbitmap_get_data_row_info(fb, y);
    if (rebuild) {
      int x = 130, dy = 2*y - 259;
      while (x <= row.max_x && (2*x-259)*(2*x-259) + dy*dy < 252*252) x++;
      start[y] = x;
    }
    for (int side = 0; side < 2; side++) {
      int lo = side ? start[y] : row.min_x;
      int hi = side ? row.max_x : 259 - start[y];
      if (hi < lo) continue;
      if (pos + hi - lo + 1 > (int)sizeof(cache)) {
        APP_LOG(APP_LOG_LEVEL_ERROR, "overflow %d %d %d %d", y, lo, hi, pos);
        return;
      }
      if (rebuild) {
        for (int x = lo; x <= hi; x++) cache[pos + x - lo] = color(x, y, hour, temps);
      }
      memcpy(row.data + lo, cache + pos, hi - lo + 1);
      pos += hi - lo + 1;
    }
  }
  last_hour = hour;
  memcpy(last_temps, temps, sizeof(last_temps));
}
