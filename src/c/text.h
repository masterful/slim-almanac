#pragma once
#include "common.h"

typedef enum { TEMP, WEATHER, COUNTDOWN, WEEKDAY, DATE, CLOCK, UTC } Font;
void text_init(void);
void label(GBitmap *fb, Font font, const char *text, GPoint center, int angle,
           GColor ink, GColor paper, bool pill);
