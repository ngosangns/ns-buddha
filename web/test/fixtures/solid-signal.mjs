// Stand-in for solid-js's createSignal in Node tests of plain logic modules.
export function createSignal(initial) {
  let value = initial;
  const get = () => value;
  const set = (next) => {
    value = typeof next === "function" ? next(value) : next;
    return value;
  };
  return [get, set];
}
