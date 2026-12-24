#pragma once
#include "common.h"

typedef struct {
  const char *name;
  char clock[6], weekday[3], date[3], probability[6], countdown[10];
  int local, offset;
  enum { NONE, RAIN, SNOW, STORM } kind;
  int8_t temps[13];
  int event_count, events[12][2], mark_count, marks[8];
  bool missing_temps, stale;
} Face;

extern Face live;
void live_init(void);
void live_receive(DictionaryIterator *iter);
bool live_update(void); // returns true for the light theme
