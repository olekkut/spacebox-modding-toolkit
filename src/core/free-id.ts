/**
 * `first`, or `first_2`, `first_3`, ... — the first one `taken` says is free. Used by New and Duplicate buttons so a
 * second copy never takes (and overwrites) the id of the first.
 */
export function freeId(first: string, taken: (id: string) => boolean): string {
  if (!taken(first)) return first;
  for (let n = 2; ; n++) {
    const id = `${first}_${n}`;
    if (!taken(id)) return id;
  }
}
