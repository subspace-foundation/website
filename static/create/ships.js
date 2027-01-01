// Ship sheets for the pack creator: turn a picture into a [[ship_sheet]] (ship-visual page of the
// extension spec). A sheet holds a ship's 40 rotation frames in 10 columns and 4 rows; frame n is
// at column n mod 10, row n div 10; frame 0 points up and the frames turn clockwise, 9 degrees
// apart. Load a finished sheet, or one picture of the ship pointing up, which is turned into the
// 40 frames here. Clicking the frame that points up makes it frame 0, keeping the clockwise order.
//
// A sheet at the stock ship size (36×36 frames) is drawn with the ship's own radius only as a skin:
// its [[ship_sheet]] names the ships that may wear it (`skin_ships`), and its frames pass the
// spec's pixel rules (skinProblem). A sheet for a bigger hull needs neither; the zone gives it a
// radius.
//
// The functions down to the DOM section are pure, for node tests.

export const COLS = 10, ROWS = 4, FRAMES = 40, STEP_DEGREES = 9;
export const MIN_FRAME = 8, MAX_FRAME = 1024;
/** The game's ships, 0 to 7, as skin_ships numbers them. */
export const SHIPS = Object.freeze(["Warbird", "Javelin", "Spider", "Leviathan", "Terrier", "Weasel", "Lancaster", "Shark"]);
/** A skin sheet's rules (ship-visual, "Skins"): stock-sized frames, each with at least this many
    opaque pixels (alpha 128 or more), whose centre is at most this far from the frame's. */
export const SKIN_FRAME = 36, SKIN_MIN_OPAQUE = 200, SKIN_MAX_OFFSET = 5;

/**
 * Why a sheet (RGBA { width, height, data }) can't be a skin, or null: its frames must be 36×36,
 * and each must hold at least 200 opaque pixels centred within 5 pixels of the frame's centre, so
 * a skin can't hide or disguise the ship.
 */
export function skinProblem({ width, height, data }) {
  if (width !== SKIN_FRAME * COLS || height !== SKIN_FRAME * ROWS)
    return `A skin is the stock ship's size: 360×144, frames of 36×36. This sheet is ${width}×${height}.`;
  for (let f = 0; f < FRAMES; f++) {
    const { x: ox, y: oy } = frameAt(f, SKIN_FRAME, SKIN_FRAME);
    const problem = skinFrameProblem(data, width, ox, oy, `Frame ${f}`);
    if (problem) return problem;
  }
  return null;
}

/**
 * Why the 36×36 frame at (ox, oy) of an RGBA image `width` wide breaks a skin's pixel rules, or
 * null: at least 200 opaque pixels (alpha 128 or more), centred within 5 pixels of the frame's
 * centre. `label` names the frame in the message.
 */
export function skinFrameProblem(data, width, ox, oy, label) {
  let n = 0, sx = 0, sy = 0;
  for (let y = 0; y < SKIN_FRAME; y++)
    for (let x = 0; x < SKIN_FRAME; x++)
      if (data[((oy + y) * width + ox + x) * 4 + 3] >= 128) { n++; sx += x + 0.5; sy += y + 0.5; }
  if (n < SKIN_MIN_OPAQUE) return `${label} has ${n} solid pixels; a skin needs at least ${SKIN_MIN_OPAQUE} in every frame.`;
  const off = Math.hypot(sx / n - SKIN_FRAME / 2, sy / n - SKIN_FRAME / 2);
  if (off > SKIN_MAX_OFFSET) return `${label}'s ship is ${off.toFixed(1)} pixels off centre; a skin's must be within ${SKIN_MAX_OFFSET}.`;
  return null;
}

/** Frame size of an image as a sheet, or { problem } saying why it is not one. */
export function sheetGeometry(width, height) {
  if (width % COLS || height % ROWS)
    return { problem: `A sheet is 10 frames wide and 4 high, so its size must divide by 10 and 4; ${width}×${height} does not.` };
  const frameWidth = width / COLS, frameHeight = height / ROWS;
  if (frameWidth < MIN_FRAME || frameHeight < MIN_FRAME || frameWidth > MAX_FRAME || frameHeight > MAX_FRAME)
    return { problem: `Frames must be ${MIN_FRAME} to ${MAX_FRAME} pixels; this sheet's are ${frameWidth}×${frameHeight}.` };
  return { frameWidth, frameHeight };
}

/** Where frame n sits in a sheet. */
export function frameAt(n, frameWidth, frameHeight) {
  return { x: (n % COLS) * frameWidth, y: Math.floor(n / COLS) * frameHeight };
}

/** The old frame that becomes frame i once frame `front` is made frame 0 (clockwise kept). */
export function rebasedFrom(i, front) {
  return (i + front) % FRAMES;
}

/** Clockwise turn of frame i, in degrees. */
export function frameDegrees(i) {
  return i * STEP_DEGREES;
}

/** The frame size the spec suggests for a ship radius: about twice it, within the limits. */
export function frameForRadius(radius) {
  return Math.min(MAX_FRAME, Math.max(MIN_FRAME, Math.round(radius * 2)));
}

/** The lowest sheet id from 1 not in use. */
export function nextSheetId(sheets) {
  const used = new Set(sheets.map((s) => s.id));
  let id = 1;
  while (used.has(id)) id++;
  return id;
}

// ---------------------------------------------------------------- DOM

const canvasOf = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });

/** A picture as a canvas; one with no transparency has its pure black made clear, as the game does. */
async function pictureFrom(file) {
  const bitmap = await createImageBitmap(file);
  const c = canvasOf(bitmap.width, bitmap.height);
  const g = c.getContext("2d");
  g.drawImage(bitmap, 0, 0);
  bitmap.close();
  const data = g.getImageData(0, 0, c.width, c.height);
  const px = data.data;
  let opaque = true;
  for (let i = 3; i < px.length; i += 4) if (px[i] !== 255) { opaque = false; break; }
  if (opaque) {
    for (let i = 0; i < px.length; i += 4) if (!px[i] && !px[i + 1] && !px[i + 2]) px[i + 3] = 0;
    g.putImageData(data, 0, 0);
  }
  return c;
}

/** 40 frames of `size` pixels from one picture pointing up, each turned 9 degrees further clockwise. */
function sheetFromPicture(pic, size) {
  const sheet = canvasOf(size * COLS, size * ROWS);
  const g = sheet.getContext("2d");
  g.imageSmoothingQuality = "high";
  // Fit the picture's diagonal in the frame, so no corner is cut off as it turns.
  const scale = size / Math.hypot(pic.width, pic.height);
  for (let i = 0; i < FRAMES; i++) {
    const { x, y } = frameAt(i, size, size);
    g.save();
    g.translate(x + size / 2, y + size / 2);
    g.rotate((frameDegrees(i) * Math.PI) / 180);
    g.drawImage(pic, (-pic.width * scale) / 2, (-pic.height * scale) / 2, pic.width * scale, pic.height * scale);
    g.restore();
  }
  return sheet;
}

/** The same sheet with frame `front` as frame 0. */
function rebased(sheet, front, fw, fh) {
  const c = canvasOf(sheet.width, sheet.height);
  const g = c.getContext("2d");
  for (let i = 0; i < FRAMES; i++) {
    const from = frameAt(rebasedFrom(i, front), fw, fh), to = frameAt(i, fw, fh);
    g.drawImage(sheet, from.x, from.y, fw, fh, to.x, to.y, fw, fh);
  }
  return c;
}

async function pngBytes(canvas) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}

export function initShips(creator) {
  const $ = (id) => document.getElementById(id);
  const view = $("sheet-view"), spin = $("sheet-spin");
  let picture = null; // a single picture being turned into a sheet
  let sheet = null, fw = 0, fh = 0;
  let timer = 0, frame = 0;

  const note = (text, bad) => { const n = $("sheet-note"); n.textContent = text; n.className = bad ? "fieldmsg" : "hint"; };

  function draw() {
    view.width = sheet ? sheet.width : 360;
    view.height = sheet ? sheet.height : 144;
    const g = view.getContext("2d");
    g.clearRect(0, 0, view.width, view.height);
    if (sheet) g.drawImage(sheet, 0, 0);
    $("sheet-add").disabled = !sheet;
    $("sheet-size-row").hidden = !picture;
    clearInterval(timer);
    timer = 0;
    const sg = spin.getContext("2d");
    sg.clearRect(0, 0, spin.width, spin.height);
    if (!sheet) return;
    frame = 0;
    const tick = () => {
      const { x, y } = frameAt(frame, fw, fh);
      sg.imageSmoothingEnabled = false;
      sg.clearRect(0, 0, spin.width, spin.height);
      const s = Math.min(spin.width / fw, spin.height / fh);
      sg.drawImage(sheet, x, y, fw, fh, (spin.width - fw * s) / 2, (spin.height - fh * s) / 2, fw * s, fh * s);
      frame = (frame + 1) % FRAMES;
    };
    tick();
    timer = setInterval(tick, 65);
  }

  function fromPicture() {
    const size = Number($("sheet-size").value);
    if (!Number.isInteger(size) || size < MIN_FRAME || size > MAX_FRAME) {
      note(`Frame size must be a whole number from ${MIN_FRAME} to ${MAX_FRAME}.`, true);
      return;
    }
    sheet = sheetFromPicture(picture, size);
    fw = fh = size;
    note(`Turned the picture into 40 frames of ${size}×${size}. It should point up; if it doesn't, click the frame that does.`);
    draw();
  }

  $("sheet-file").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    let pic;
    try {
      pic = await pictureFrom(file);
    } catch {
      note("That file is not a picture the browser can read.", true);
      return;
    }
    const geo = sheetGeometry(pic.width, pic.height);
    const asSheet = !geo.problem && $("sheet-kind").value !== "picture";
    if (asSheet) {
      picture = null;
      sheet = pic;
      fw = geo.frameWidth;
      fh = geo.frameHeight;
      note(`A sheet of 40 frames, ${fw}×${fh} each. Click the frame that points up if it isn't the first.`);
      draw();
    } else {
      if ($("sheet-kind").value === "sheet") {
        note(geo.problem, true);
        return;
      }
      picture = pic;
      fromPicture();
    }
  });
  $("sheet-size").addEventListener("change", () => { if (picture) fromPicture(); });
  $("sheet-radius").addEventListener("input", () => {
    const r = Number($("sheet-radius").value);
    if (r > 0) {
      $("sheet-size").value = frameForRadius(r);
      if (picture) fromPicture();
    }
  });

  view.addEventListener("click", (e) => {
    if (!sheet) return;
    const r = view.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * view.width, y = ((e.clientY - r.top) / r.height) * view.height;
    const n = Math.floor(y / fh) * COLS + Math.floor(x / fw);
    if (n <= 0 || n >= FRAMES) return;
    sheet = rebased(sheet, n, fw, fh);
    note(`Frame ${n} is now frame 0 (pointing up); the rest follow clockwise.`);
    draw();
  });

  function renderList() {
    const list = $("sheet-list");
    list.replaceChildren();
    for (const s of creator.sheets()) {
      const li = document.createElement("li");
      const code = document.createElement("code");
      code.textContent = `id ${s.id}: ${s.asset}${s.skin_ships ? `, a skin for the ${s.skin_ships.map((n) => SHIPS[n]).join(" and ")}` : ""}`;
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "link";
      rm.textContent = "Remove";
      rm.addEventListener("click", () => {
        creator.removeFile(s.asset); // also drops the sheet entry
        renderList();
        $("sheet-id").value = nextSheetId(creator.sheets());
      });
      li.append(code, " ", rm);
      list.append(li);
    }
    $("sheet-none").hidden = creator.sheets().length > 0;
  }

  $("sheet-add").addEventListener("click", async () => {
    const id = Number($("sheet-id").value);
    if (!Number.isInteger(id) || id < 1 || id > 65535) {
      note("Sheet id must be a whole number from 1 to 65535.", true);
      return;
    }
    const skin = $("sheet-skin").value;
    const entry = { id, asset: `assets/ship-${id}.png` };
    if (skin !== "") {
      const problem = skinProblem(sheet.getContext("2d").getImageData(0, 0, sheet.width, sheet.height));
      if (problem) {
        note(`${problem} Choose "Not a skin" for a sheet a zone gives a bigger radius.`, true);
        return;
      }
      entry.skin_ships = [Number(skin)];
    }
    const others = creator.sheets().filter((s) => s.id !== id);
    creator.putFile(entry.asset, await pngBytes(sheet));
    creator.setSheets([...others, entry].sort((a, b) => a.id - b.id));
    renderList();
    $("sheet-id").value = nextSheetId(creator.sheets());
    creator.say(entry.skin_ships
      ? `Added ship sheet ${id} as ${entry.asset}, a skin for the ${SHIPS[entry.skin_ships[0]]}. A zone shows it with [ShipVisual] ${SHIPS[entry.skin_ships[0]]}Sheet = <pack id>:${id}.`
      : `Added ship sheet ${id} as ${entry.asset}. A zone gives a ship this sheet and a bigger radius with [ShipVisual] as <pack id>:${id}.`, true);
  });

  $("sheet-skin").replaceChildren(new Option("Not a skin (a zone gives it a bigger radius)", ""),
    ...SHIPS.map((name, i) => new Option(`A skin for the ${name}`, String(i))));
  creator.onChange(() => renderList());
  $("sheet-id").value = nextSheetId(creator.sheets());
  renderList();
  draw();
}
