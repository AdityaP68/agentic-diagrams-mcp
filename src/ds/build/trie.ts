// Trie from a word list. Pure.
import { CAPS, limit, type Built } from '../common.ts';
import type { TrieModel } from '../model.ts';

export function buildTrie(p: { words: string[] }): Built<TrieModel> {
  const nodes: { ch: string; kids: Map<string, number>; end: boolean }[] = [
    { ch: '', kids: new Map(), end: false },
  ];
  const words = new Set<string>();
  p.words.forEach((w, wi) => {
    words.add(w);
    let cur = 0;
    for (const ch of w) {
      let next = nodes[cur]!.kids.get(ch);
      if (next === undefined) {
        if (nodes.length >= CAPS.trieNodes)
          throw limit(
            'trie nodes',
            nodes.length + 1,
            CAPS.trieNodes,
            `reduce or shorten the words (params.words[${wi}] would add more nodes)`,
          );
        next = nodes.length;
        nodes.push({ ch, kids: new Map(), end: false });
        nodes[cur]!.kids.set(ch, next);
      }
      cur = next;
    }
    nodes[cur]!.end = true;
  });
  return {
    model: {
      kind: 'trie',
      nodes: nodes.map((n) => ({
        ch: n.ch,
        children: [...n.kids.entries()]
          .sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))
          .map((e) => e[1]),
        end: n.end,
      })),
    },
    summary: { words: words.size, nodes: nodes.length },
    warnings: [],
  };
}
