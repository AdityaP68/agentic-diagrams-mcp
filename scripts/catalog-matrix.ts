// Writes docs/knowledge/diagram-catalog.md from the code (run through prettier by the format hook).
import { writeFileSync } from 'node:fs';
import { renderMatrix } from '../src/catalog-matrix.ts';

writeFileSync('docs/knowledge/diagram-catalog.md', renderMatrix());
console.log('wrote docs/knowledge/diagram-catalog.md');
