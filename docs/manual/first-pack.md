# Your first pack in 10 minutes

You'll make a ship pack: a new look for one of the game's ships, with no code. It all happens on this site, in your browser. Nothing is uploaded, and you need no account.

## 1. Make a ship

Open the [Ship Lab](/create/lab/). Press **Random ship** until you see one you like. The Lab shows it turning and flying, so you can see it from every side.

## 2. Download the pack

Under **Download**:

1. Give the pack a name, like *Blue fleet*. The Lab makes the pack's id from it: *Blue fleet* becomes `ships.blue-fleet`.
2. In **For the**, choose which ship it is: Warbird, Javelin, and so on.
3. Leave **Sheet id** at 1.
4. Press **Download ship pack**.

You now have a zip file. That's a pack.

## 3. Look inside

Open the zip on your computer. It holds two things:

- `manifest.toml`: open it in any text editor. It has the pack's id, version and name, and a `[[ship_sheet]]` table that says which picture is the ship. Its `skin_ships` line names the ship you chose (0 is the Warbird, 7 the Shark): it makes the sheet a skin, which keeps the ship's size and only changes its look.
- `assets/ship-1.png`: the ship, drawn 40 times, each frame turned a little further, so the game can show it facing any way.

No scripts: this pack is all art.

## 4. Put it on a zone

A zone owner adds the pack in three steps. The zone must load the `extension` and `shipvisual` modules; the zone that comes with Open SubSpace loads both.

1. Put the zip in the zone's `packs/` folder.
2. List it in the arena's settings, so players get it: `Optional = ships.blue-fleet 1.0.0` under `[Packs]`.
3. Tell the server which ship uses it. The Ship Lab shows the lines to copy under **For your zone's arena.conf**, like `WarbirdSheet = ships.blue-fleet:1` under `[ShipVisual]`.

If you don't run a zone, send the zip to someone who does. The [Ship visuals](spec:ship-visual#ship-sheets) page has the rules for ship art, and [how a pack reaches players](how-packs-reach-players) explains `Optional`.

## What players see

Players whose game supports ship visuals and has the pack see your ship on the ship you chose (unless they've asked to see the stock ships). Everyone else, classic players among them, sees the ship as it always looked, and flies against it exactly as before: the pack changes how the ship looks, not how it plays.

## Where to go next

- Have a picture of your own? The [pack creator](/create/#pack) turns one picture of a ship, pointing up, into all 40 frames, and builds the pack around it.
- Want sounds, or to draw on the screen? Those need a script. The pack creator starts one for you, and the [Reference](reference) lists every hook and function a script can use.
