// The map editor's undo and redo (page.js). A step is a list of tile changes [index, old, new], with
// `labels` ([before, after]) when it changes the game labels. A step may carry its own status text:
// `undone` (said when it is undone) and `redone` (said when it is done again), so the status line
// never keeps describing a change that has just been taken back (website#323).

/**
 * The undo history. apply(step, "undo" | "redo") puts the step's old or new state in place; after(step)
 * redraws; say(text) sets the status line. Returns { undoStack, redoStack, push, undo, redo }.
 */
export function history({ apply, after = () => {}, say = () => {} }) {
  const undoStack = [], redoStack = [];
  const move = (from, to, dir) => {
    const s = from.pop();
    if (!s) return null;
    apply(s, dir);
    to.push(s);
    const note = dir === "undo" ? s.undone : s.redone;
    if (note) say(note);
    after(s);
    return s;
  };
  return {
    undoStack, redoStack,
    /** Adds a step (an empty one is ignored) and clears what could be redone; true when added. */
    push(step) {
      if (!step || (!step.length && !step.labels)) return false;
      undoStack.push(step); redoStack.length = 0;
      return true;
    },
    undo: () => move(undoStack, redoStack, "undo"),
    redo: () => move(redoStack, undoStack, "redo"),
  };
}

/** Tile changes of a step undone (each tile back to its old value, last first) or done again, on `grid`. */
export function applyTiles(grid, step, dir) {
  if (dir === "undo") for (let k = step.length - 1; k >= 0; k--) grid[step[k][0]] = step[k][1];
  else for (const [i, , t] of step) grid[i] = t;
}
