#include "text.h"

// Byte-oriented glyphs: font, Latin-1 character, advance, height, packed coverage.
static uint8_t atlas[6144];
static size_t atlas_size;
static uint8_t coverage[30][84];

void text_init(void) {
  atlas_size = resource_load(resource_get_handle(RESOURCE_ID_GLYPHS), atlas, sizeof(atlas));
}

static int typeset(Font font, const char *text, int *height) {
  int width = 0;
  memset(coverage, 0, sizeof(coverage));
  for (; *text; text++) {
    for (size_t pos = 0; pos + 4 <= atlas_size;) {
      const uint8_t *g = atlas + pos;
      pos += 4 + (g[2] * g[3] + 3) / 4;
      if (pos > atlas_size) return width;
      if (g[0] != font || g[1] != (uint8_t)*text) continue;
      if (width + g[2] > (int)sizeof(coverage[0]) || g[3] > ARRAY_LENGTH(coverage)) return width;
      *height = g[3];
      for (int i = 0; i < g[2] * g[3]; i++) {
        coverage[i / g[2]][width + i % g[2]] = (g[4 + i / 4] >> (2 * (i % 4))) & 3;
      }
      width += g[2];
      break;
    }
  }
  return width;
}

static int blend(int a, int b, int alpha) {
  return (a * alpha + b * (3 - alpha) + 1) / 3;
}

void label(GBitmap *fb, Font font, const char *text, GPoint center, int angle,
           GColor ink, GColor paper, bool pill) {
  int h = 0, w = typeset(font, text, &h);
  int half = pill ? MAX(17, (w + 6) / 2) : (w + 1) / 2;
  int height = font == DATE ? 14 : (font == TEMP ? 9 : (h + 1) / 2);
  int pad = font == TEMP ? 5 : 0;
  int extent = half + height + pad;
  int c = cos_lookup(angle), s = sin_lookup(angle);
  GColor palette[4];
  for (int i = 0; i < 4; i++) {
    palette[i] = (GColor){.a = 3, .r = blend(ink.r, paper.r, i),
      .g = blend(ink.g, paper.g, i), .b = blend(ink.b, paper.b, i)};
  }
  // Inverse-map pixel centres, including a knockout behind the tangent labels.
  for (int y = MAX(0, center.y - extent); y <= MIN(259, center.y + extent); y++) {
    GBitmapDataRowInfo row = gbitmap_get_data_row_info(fb, y);
    for (int x = MAX(row.min_x, center.x - extent); x <= MIN(row.max_x, center.x + extent); x++) {
      int dx = 2 * (x - center.x) + 1, dy = 2 * (y - center.y) + 1;
      // Keep four fractional bits when resampling the rotated glyphs.
      int u = (dx * c + dy * s) >> 13, v = (dy * c - dx * s) >> 13;
      int ax = abs(u) >> 3, ay = abs(v) >> 3;
      if (ax > 2 * (half + pad) || ay > 2 * (height + pad)) continue;
      if (pill) {
        int rx = MAX(0, ax - 2 * (half - 5)), ry = MAX(0, ay - 2 * (height - 5));
        if (rx * rx + ry * ry > 100) {
          if (pad) row.data[x] = ink.argb;
          continue;
        }
      }
      int tx = u + 8 * (w - 1), ty = v + 8 * (h - 1);
      int alpha = 0;
      if (angle % (TRIG_MAX_ANGLE / 4) == 0) {
        int i = (tx + 8) >> 4, j = (ty + 8) >> 4;
        if (i >= 0 && i < w && j >= 0 && j < h) alpha = coverage[j][i];
      } else {
        for (int j = ty >> 4; j <= (ty >> 4) + 1; j++) {
          for (int i = tx >> 4; i <= (tx >> 4) + 1; i++) {
            if (i >= 0 && i < w && j >= 0 && j < h) {
              alpha += coverage[j][i] * (16 - abs(tx - 16*i)) * (16 - abs(ty - 16*j));
            }
          }
        }
        alpha = (alpha + 128) >> 8;
      }
      if (alpha || pill || font == TEMP || font == UTC) row.data[x] = palette[alpha].argb;
    }
  }
}
