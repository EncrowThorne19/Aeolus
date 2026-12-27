// Which rows of a list have moved. React keeps a row by its key. If one row
// goes to the top, it takes every row above its old place out of the page and
// puts them below. A browser then loses the row that it holds in place while
// others change, and the list jumps. With a new key for the row that moved,
// that one is drawn anew and the others stay where they are.

/**
 * The indexes of a longest sequence that rises.
 * @param {number[]} values
 * @returns {Set<number>}
 */
function rising(values) {
  /** @type {number[]} The index that ends the best sequence of each length. */
  const ends = [];
  /** @type {number[]} */
  const before = [];
  values.forEach((value, i) => {
    let [low, high] = [0, ends.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (values[ends[middle]] < value) low = middle + 1;
      else high = middle;
    }
    before[i] = low ? ends[low - 1] : -1;
    ends[low] = i;
  });
  const found = new Set();
  for (let i = ends.at(-1) ?? -1; i >= 0; i = before[i]) found.add(i);
  return found;
}

/**
 * Names the rows of one list from one drawing to the next. Pass the IDs in
 * their order. The same order again changes nothing.
 */
export function moves() {
  /** @type {string[]} */
  let last = [];
  /** @type {Map<string, number>} */
  const count = new Map();
  /** @param {string[]} ids @returns {string[]} */
  return (ids) => {
    const at = new Map(last.map((id, i) => [id, i]));
    const known = ids.filter((id) => at.has(id));
    const stay = rising(known.map((id) => at.get(id) ?? 0));
    known.forEach((id, i) => {
      if (!stay.has(i)) count.set(id, (count.get(id) ?? 0) + 1);
    });
    const now = new Set(ids);
    for (const id of last) if (!now.has(id)) count.delete(id);
    last = ids;
    return ids.map((id) => (count.has(id) ? id + "#" + count.get(id) : id));
  };
}

/**
 * The same for groups that move with their rows. `sections` are the keys of the
 * groups and `rows` that of each row by its ID, which no two groups share.
 */
export function groupMoves() {
  const order = moves();
  /** @type {Map<string, ReturnType<typeof moves>>} */
  let inside = new Map();
  /** @param {{ key: string, data: { key: string }[] }[]} groups */
  return (groups) => {
    /** @type {Map<string, string>} */
    const rows = new Map();
    inside = new Map(
      groups.map(({ key, data }) => {
        const own = inside.get(key) ?? moves();
        const ids = data.map((row) => row.key);
        const keys = own(ids);
        ids.forEach((id, i) => rows.set(id, keys[i]));
        return [key, own];
      }),
    );
    return { sections: order(groups.map(({ key }) => key)), rows };
  };
}
