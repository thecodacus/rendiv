import type { EditShots } from '@rendiv/core';
import { DayCounter, dayCounterLength } from './DayCounter';
import { MoonTitle } from './MoonTitle';
import { Note } from './Note';
import { Orbit } from './Orbit';
import { SameSide } from './SameSide';
import { Sunrise } from './Sunrise';

/** The shots an edit can use, by name. */
export const shots: EditShots = {
  MoonTitle: { component: MoonTitle, durationInFrames: 73 },
  Sunrise: { component: Sunrise, durationInFrames: 57 },
  DayCounter: { component: DayCounter, durationInFrames: dayCounterLength },
  Orbit: { component: Orbit, durationInFrames: 123 },
  SameSide: { component: SameSide, durationInFrames: 63 },
  Note: { component: Note, durationInFrames: 45 },
};
