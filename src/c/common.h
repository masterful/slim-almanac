#pragma once
#include <pebble.h>

// Companion packets use little-endian UTC minutes.
static inline int utc_minute(const uint8_t *p) {
  return p[0] | p[1] << 8 | p[2] << 16 | (p[3] & 127) << 24;
}

// Settings arrive as signed or unsigned integers of varying widths.
static inline int setting(const Tuple *t, int fallback) {
  if (!t || (t->type != TUPLE_UINT && t->type != TUPLE_INT)) return fallback;
  switch (t->length) {
    case 1: return t->value->uint8;
    case 2: return t->value->uint16;
    case 4: return t->value->int32;
    default: return fallback;
  }
}

static inline int MIN(int a, int b) { return a < b ? a : b; }
static inline int MAX(int a, int b) { return a > b ? a : b; }
