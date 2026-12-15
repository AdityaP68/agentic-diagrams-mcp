// The named colours of the authored diagram kinds and of side panels (their swatches live with the painters).
// Pure and worker-safe; imports nothing.
export const NAMED_COLOURS = [
  'blue',
  'yellow',
  'green',
  'red',
  'orange',
  'purple',
  'teal',
  'grey',
] as const;
export type NamedColour = (typeof NAMED_COLOURS)[number];
