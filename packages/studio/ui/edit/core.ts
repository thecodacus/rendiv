import * as core from '@rendiv/core';

// The Studio runs on the @rendiv/core of the project, which can be older than the Studio. A named import of something it
// does not have would stop the whole page, so what only an <Edit> needs comes from here. A project with an <Edit> has it.
export const { loadWords, placeWords, TRANSITION_FRAMES } = core;
