import type { ComponentType } from 'react';
import type { EditShot, EditShots } from './types/edit';

/**
 * Makes the shots of an edit from the files of a folder:
 *
 *     export const shots = shotsFrom(import.meta.glob('./*.tsx', { eager: true }));
 *
 * A file is a shot when it exports `durationInFrames`, and is named after the file. Next to it, it exports one
 * component and, if it has any, its `defaultProps`. Other files in the folder are left out.
 */
export function shotsFrom(modules: Record<string, unknown>): EditShots {
  const shots: EditShots = {};
  for (const [path, module] of Object.entries(modules)) {
    const { durationInFrames, defaultProps, ...rest } = module as Record<string, unknown>;
    if (durationInFrames === undefined) continue;
    const name = path.split('/').pop()!.replace(/\.\w+$/, '');
    if (Object.hasOwn(shots, name)) throw new Error(`Two shots are named "${name}". The second one is ${path}.`);
    const components = Object.entries(rest).filter(([key, value]) => (key === 'default' || /^[A-Z]/.test(key)) && isComponent(value));
    // `DayCounter.take2.tsx` is a take of DayCounter and still exports DayCounter.
    const own = components.length === 1 ? components[0] : components.find(([key]) => key === name.split('.')[0] || key === 'default');
    if (!own) throw new Error(`${path} exports durationInFrames, but ${components.length ? 'several components and none is named like the file' : 'no component'}.`);
    shots[name] = {
      component: own[1] as ComponentType,
      durationInFrames: durationInFrames as EditShot['durationInFrames'],
      ...(defaultProps === undefined ? {} : { defaultProps: defaultProps as Record<string, unknown> }),
    };
  }
  return shots;
}

/** A function, or what `memo`, `forwardRef` and `lazy` return. */
const isComponent = (value: unknown): boolean =>
  typeof value === 'function' || (typeof value === 'object' && value !== null && '$$typeof' in value);
