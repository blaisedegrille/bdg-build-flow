export interface TreeNode {
  id: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
}

export interface TreeOption<T extends TreeNode> {
  node: T;
  depth: number;
  /** "Parent › Child" */
  path: string;
}

/**
 * Depth-first order of a category tree, for selects and indented lists. Orphans (a parent
 * that is missing) are shown at the top level; a parent loop cannot occur (the API refuses it).
 */
export function treeOptions<T extends TreeNode>(
  nodes: readonly T[],
  label = (n: T) => n.name,
): TreeOption<T>[] {
  const ids = new Set(nodes.map((n) => n.id));
  const children = new Map<string | null, T[]>();
  for (const n of nodes) {
    const parent = n.parentId && ids.has(n.parentId) ? n.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), n]);
  }
  const out: TreeOption<T>[] = [];
  const walk = (parent: string | null, depth: number, prefix: string): void => {
    const list = [...(children.get(parent) ?? [])].sort(
      (a, b) => a.sortOrder - b.sortOrder || label(a).localeCompare(label(b), 'hu'),
    );
    for (const node of list) {
      const path = prefix ? `${prefix} › ${label(node)}` : label(node);
      out.push({ node, depth, path });
      walk(node.id, depth + 1, path);
    }
  };
  walk(null, 0, '');
  return out;
}

/** The node and every node below it, e.g. to stop a category moving under itself. */
export function subtreeIds(nodes: readonly TreeNode[], rootId: string): Set<string> {
  const result = new Set([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of nodes) {
      if (n.parentId && result.has(n.parentId) && !result.has(n.id)) {
        result.add(n.id);
        grew = true;
      }
    }
  }
  return result;
}
