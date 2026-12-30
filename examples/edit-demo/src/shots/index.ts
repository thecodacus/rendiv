import { shotsFrom } from '@rendiv/core';

/** Every file in this folder that exports a length is a shot, named after the file. */
export const shots = shotsFrom(import.meta.glob('./*.tsx', { eager: true }));
