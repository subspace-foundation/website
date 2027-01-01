# Start a design

A design is a pack you build by pointing and clicking, with no code. This page starts one in the pack creator and shows where everything is. It all stays in your browser: nothing is uploaded, and you need no account.

## Start from nothing

1. Open the [pack creator](/create/2/).
2. Under **Make something**, press **Start a blank design**.
3. Give it a **Name**, like *Kill Counter*. The creator makes the **Pack id** from it. You can change the id, but keep a prefix of your own (your zone's name, or yours) so no other pack has the same id.
4. Press **Make the design**.

The design editor opens. If you only want ship skins and name effects, press **Start a cosmetic pack** instead, and press **Make the pack**: [Ship skins and name effects](skins-and-name-effects) explains what "cosmetic" means.

## Or start from a pack that works

You don't have to start from nothing:

- Recipes: under **Make something**, each recipe (a HUD timer, a streak banner, a team scoreboard) asks a few questions and leaves you an ordinary design to change.
- The gallery: each pack on this site has **Open and change**. You get a copy with your own pack id, so you can see how it's made and make it yours.
- Any pack zip: drop one on **Open a pack**. The creator checks it first and shows what's inside. A pack made here opens as a design; a pack written in Lua opens with its files.

## The editor's tabs

Along the top of the editor:

- **Details**: the pack's name, id, version, description, authors and licence. They go into the pack's `manifest.toml` when you download.
- **Design**: what the pack draws, and the stage that shows it. See [Put things on the screen](put-things-on-screen).
- **When**: rules, which make things happen during the game. See [Make things happen with rules](make-things-happen).
- **Look**: settings a zone or a player can change. See [Let zones and players change the look](let-zones-change-the-look).
- **Skins** and **Name effects**: see [Ship skins and name effects](skins-and-name-effects).
- **Files & Lua**: every file in the pack, and the Lua the creator writes for you. You don't need it to make a design.

**Undo** and **Redo** take back a change, or make it again.

## Saving and downloading

The creator saves your design in this browser as you work. It says **Saved in this browser** by the tabs. Next time, it's under **In this browser** on the pack creator's first page: press **Open**. Another browser or computer won't have it, so download anything you want to keep.

**Download** makes the pack's zip. That zip is the whole pack: [How a pack reaches players](how-packs-reach-players) explains what a zone does with it.

Before you give the zip to a zone, raise the **Version** in **Details**. A zone names a pack by its exact contents, so a changed pack needs a new version.
