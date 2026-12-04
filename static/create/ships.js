// Ship sheets for the pack creator: turn a picture into a [[ship_sheet]] (ship-visual page of the
// extension spec). A sheet holds a ship's 40 rotation frames in 10 columns and 4 rows; frame n is
// at column n mod 10, row n div 10; frame 0 points up and the frames turn clockwise, 9 degrees
// apart. Load a finished sheet, or one picture of the ship pointing up, which is turned into the
// 40 frames here. Clicking the frame that points up makes it frame 0, keeping the clockwise order.
//
// The functions down to the DOM section are pure, for node tests.

export const COLS = 10, ROWS = 4, FRAMES = 40, STEP_DEGREES = 9;
export const MIN_FRAME = 8, MAX_FRAME = 1024;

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
      code.textContent = `id ${s.id}: ${s.asset}`;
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
    const asset = `assets/ship-${id}.png`;
    const others = creator.sheets().filter((s) => s.id !== id);
    creator.putFile(asset, await pngBytes(sheet));
    creator.setSheets([...others, { id, asset }].sort((a, b) => a.id - b.id));
    renderList();
    $("sheet-id").value = nextSheetId(creator.sheets());
    creator.say(`Added ship sheet ${id} as ${asset}. A zone gives a ship this sheet with SHIP_VISUAL as <pack id>:${id}.`, true);
  });

  creator.onChange(() => renderList());
  $("sheet-id").value = nextSheetId(creator.sheets());
  renderList();
  draw();
}
