// The Pebble SDK's webpack predates package exports and cannot parse the ESM build.
var ICAL = require('../../node_modules/ical.js/dist/ical.es5.min.cjs');
var MINUTES = 960; // twelve visible hours plus four hours of offline headroom

function minute(time) {
  var value = time.toJSDate().getTime() / 60000;
  if (!isFinite(value)) throw new Error('Invalid calendar date');
  return value;
}

function status(component, key) {
  return String(component.getFirstPropertyValue(key) || '').toUpperCase();
}

function busyMinutes(text, base) {
  if (text.length > 8 * 1024 * 1024 || !/END:VCALENDAR\s*$/i.test(text)) {
    throw new Error('Incomplete or oversized calendar');
  }
  var calendar = new ICAL.Component(ICAL.parse(text));
  if (calendar.name !== 'vcalendar') throw new Error('Expected VCALENDAR');
  var bits = new Uint8Array(MINUTES / 8);
  // Clip before rounding so an instantaneous event never claims a minute.
  function add(start, end) {
    if (end <= start || end <= base || start >= base + MINUTES) return;
    var first = Math.max(0, Math.floor(start - base));
    var last = Math.min(MINUTES, Math.ceil(end - base));
    for (var i = first; i < last; i++) bits[i >> 3] |= 1 << (i & 7);
  }

  calendar.getAllSubcomponents('vfreebusy').forEach(function(component) {
    component.getAllProperties('freebusy').forEach(function(prop) {
      if (String(prop.getParameter('fbtype')).toUpperCase() === 'FREE') return;
      prop.getValues().forEach(function(period) { add(minute(period.start), minute(period.getEnd())); });
    });
  });

  // Detached instances replace their original slot, including cancelled instances
  // and events moved into this window from a later recurrence.
  var replaced = Object.create(null);
  var events = calendar.getAllSubcomponents('vevent').map(function(component) {
    var event = new ICAL.Event(component, {exceptions: []});
    // EXDATE and RDATE can each occur several times with different zones.
    component.getAllProperties().forEach(function(prop) {
      var zone = prop.getParameter('tzid');
      if (zone && zone !== 'UTC' && !calendar.getTimeZoneByID(zone)) {
        throw new Error('Missing VTIMEZONE');
      }
    });
    if (event.isRecurrenceException()) {
      replaced[event.uid + ':' + minute(event.recurrenceId)] = true;
    }
    return event;
  });

  events.forEach(function(event) {
    if (status(event.component, 'status') === 'CANCELLED' ||
        status(event.component, 'transp') === 'TRANSPARENT') return;
    if (!event.isRecurring()) {
      add(minute(event.startDate), minute(event.endDate));
      return;
    }
    var iterator = event.iterator(), duration = event.duration, occurrence, count = 0;
    while ((occurrence = iterator.next())) {
      var start = minute(occurrence);
      if (start >= base + MINUTES) break;
      if (++count > 20000) throw new Error('Recurrence expansion limit');
      if (replaced[event.uid + ':' + start]) continue;
      var end = occurrence.clone();
      end.addDuration(duration);
      add(start, minute(end));
    }
  });
  return Array.prototype.slice.call(bits);
}

module.exports = {busyMinutes: busyMinutes};
