import { subtreeIds, treeOptions } from './tree-options';

const node = (id: string, parentId: string | null, name: string, sortOrder = 100) => ({
  id,
  parentId,
  name,
  sortOrder,
});

describe('treeOptions', () => {
  const nodes = [
    node('c', 'a', 'Ragasztók'),
    node('a', null, 'Burkolás'),
    node('b', null, 'Ácsmunka', 50),
    node('d', 'missing', 'Árva'),
    node('e', 'c', 'Flexibilis'),
  ];

  it('lists depth-first by sort order, then name', () => {
    expect(treeOptions(nodes).map((o) => [o.node.id, o.depth, o.path])).toEqual([
      ['b', 0, 'Ácsmunka'],
      ['d', 0, 'Árva'],
      ['a', 0, 'Burkolás'],
      ['c', 1, 'Burkolás › Ragasztók'],
      ['e', 2, 'Burkolás › Ragasztók › Flexibilis'],
    ]);
  });

  it('collects a subtree', () => {
    expect([...subtreeIds(nodes, 'a')].sort()).toEqual(['a', 'c', 'e']);
  });
});
