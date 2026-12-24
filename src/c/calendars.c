#include "calendars.h"

// Rolling UTC minute bitmaps are kept in RAM only. Feed URLs, labels and event
// metadata are never part of either AppMessage payload.
typedef struct {
  uint8_t id, color;
  bool failed;
  int base;
  uint8_t bits[120];
} Source;

static Source sources[4];
static int count, requested;

static void configure(const uint8_t *bytes, int length) {
  if (!length || bytes[0] > 4 || length != 1 + 2 * bytes[0]) return;
  Source ordered[4] = {0};
  for (int i = 0; i < bytes[0]; i++) {
    uint8_t id = bytes[1 + 2*i], color = bytes[2 + 2*i];
    if (!id || color >= 5) return;
    for (int j = 0; j < i; j++) {
      if (ordered[j].id == id) return;
    }
    for (int j = 0; j < count; j++) {
      if (sources[j].id == id) ordered[i] = sources[j];
    }
    ordered[i].id = id;
    ordered[i].color = color + 1;
  }
  memcpy(sources, ordered, sizeof(sources));
  count = bytes[0];
  requested = time(NULL) / 60;
}

void calendars_receive(DictionaryIterator *iter) {
  Tuple *list = dict_find(iter, MESSAGE_KEY_CalendarList);
  if (list && list->type == TUPLE_BYTE_ARRAY) configure(list->value->data, list->length);
  Tuple *packet = dict_find(iter, MESSAGE_KEY_Calendar);
  if (!packet || packet->type != TUPLE_BYTE_ARRAY || packet->length < 2) return;
  const uint8_t *p = packet->value->data;
  for (int i = 0; i < count; i++) {
    Source *s = &sources[i];
    if (s->id != p[0]) continue;
    if (p[1] == 0 && packet->length == 2) {
      s->failed = true;
    } else if (p[1] == 1 && packet->length == 6 + sizeof(s->bits)) {
      s->base = utc_minute(p + 2);
      memcpy(s->bits, p + 6, sizeof(s->bits));
      s->failed = false;
    }
    return;
  }
}

bool calendars_due(int now) {
  return count && (now < requested || now - requested >= 30);
}

void calendars_requested(int now) { requested = now; }

static int offset(int minute) {
  time_t instant = (time_t)minute * 60;
  return localtime(&instant)->tm_gmtoff / 60;
}

bool calendars_fill(uint8_t minutes[720], int now) {
  if (!count) return false;
  // Map elapsed minutes to local dial slots across a DST gap or fold.
  int from = offset(now), to = offset(now + 719), transition = 720;
  if (from != to) {
    int lo = 0;
    while (lo + 1 < transition) {
      int mid = (lo + transition) / 2;
      if (offset(now + mid) == from) lo = mid;
      else transition = mid;
    }
  }
  bool incomplete = false;
  for (int i = 0; i < count; i++) {
    const Source *s = &sources[i];
    int age = now - s->base;
    if (!s->base || s->failed || age < 0 || age >= 60) incomplete = true;
    if (!s->base || age < 0 || age > 240) continue;
    for (int m = 0; m < 720; m++) {
      int bit = age + m;
      int slot = (m + (m >= transition ? to - from : 0) + 720) % 720;
      // Fill only unclaimed minutes: lower priorities resume immediately when
      // an earlier calendar becomes free, regardless of network response order.
      if (!minutes[slot] && (s->bits[bit >> 3] & (1 << (bit & 7)))) minutes[slot] = s->color;
    }
  }
  return incomplete;
}
