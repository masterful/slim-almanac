#pragma once
#include "common.h"

void calendars_receive(DictionaryIterator *iter);
bool calendars_due(int now);
void calendars_requested(int now);
// 0 means free, 1..5 are palette entries. Returns true for incomplete data.
bool calendars_fill(uint8_t minutes[720], int now);
