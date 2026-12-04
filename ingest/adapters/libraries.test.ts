import { describe, it, expect } from 'vitest';
import { parseEventTime } from './libraries';

// The calendar's en dash, built here so no source file carries the character.
const DASH = String.fromCharCode(0x2013);

describe('parseEventTime (Wave 4, R2)', () => {
  it('reads the start of a range written with an en dash and no spaces', () => {
    expect(parseEventTime(`10:00am${DASH}12:00pm`)).toEqual({ h: 10, m: 0 });
    expect(parseEventTime(`5:30pm${DASH}6:30pm`)).toEqual({ h: 17, m: 30 });
    expect(parseEventTime(`12:00pm${DASH}4:00pm`)).toEqual({ h: 12, m: 0 });
  });
  it('still reads the older "to" and hyphen forms', () => {
    expect(parseEventTime('9:00am to 10:30am')).toEqual({ h: 9, m: 0 });
    expect(parseEventTime('9:00am - 10:30am')).toEqual({ h: 9, m: 0 });
    expect(parseEventTime('3:15pm')).toEqual({ h: 15, m: 15 });
  });
  it('returns null with no clock time', () => {
    expect(parseEventTime('All day')).toBeNull();
  });
});
