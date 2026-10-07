// Before compaction, remind the agent to refresh STATE.md. Nothing is written here: a stamp line per compaction
// grew STATE.md and dirtied the tree.
console.log(
  'Before compacting: update docs/STATE.md with current plan, open questions and next step.',
);
