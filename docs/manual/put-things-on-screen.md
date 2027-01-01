# Put things on the screen

A design is made of elements: a piece of text, an image, a shape, a line, a panel or a kill feed. This page adds one, places it, and makes it look the way you want, on the editor's **Design** tab.

## Add an element

Above the stage, the **Add to** bar has a button for each kind of element. It's named after the layer it adds to, so it reads *Add to HUD* until you pick another layer. Its buttons are **Text**, **Image**, **Shape**, **Line**, **Panel** and **Feed**. Press **Text**. The new element appears on the stage and in the **Layers** list, and the **Inspector** below the stage shows its settings.

To change an element later, click it on the stage or in **Layers**.

## Layers: where it's drawn

**Layers** lists the places a pack can draw:

- **HUD**: on your own screen, over the game, like the game's own energy and score displays.
- **Panels**: boxes with a title, on your own screen.
- **World**: on the map, above ships. It moves with the map.
- **Under ships and names**: on the map, beneath ships and their names.
- **Ships** and **Names**: made on the **Skins** and **Name effects** tabs.

Each element in the list has **Hide**, a copy button (⧉), and two arrows: **↑** draws it later, on top of the next one, and **↓** draws it earlier, beneath.

## The inspector

The inspector shows only the settings the selected element can have. Each one has an **ⓘ** button that says what it does and what values it takes.

- **Selected**: the element's **Id**, with **Put in a group**, **Duplicate** and **Remove**.
- **Content**: what it shows and how it looks, such as **Text**, **Font**, **Size**, **Colour**, **Opacity**, **Blend**, **Outline** and **Shadow**.
- **Place**: where it sits and which way it turns.
- **Motion**: how it comes in, pulses, spins or shakes, and whether it's **Shown** all the time or only **When a rule shows it**.

## Keep it in place on every screen

Players' screens are different sizes. On the HUD, **Anchor** picks which of nine points of the screen (a corner, an edge, or the centre) the element holds to. **X** and **Y** then count from that point. An element anchored top right stays in the top right corner on any screen.

To check, use **Screen** above the stage. It shows the design at other screen sizes and UI scales.

## Text that changes as the game goes

Words in braces fill in while the game runs. Type `Kills: {me.kills}` into **Text**, and players see their own kill count. The **When** tab's list **What you can show** has every word you can use. Click one to put it into the text you were editing.

A pack shows only what the player can already see, where they see it. It can count your kills from the kill line, for example, but it can't show where an enemy you can't see is. [What packs can and can't do](what-packs-can-do) says more.

## Images and fonts

**Add images** (on the **Design** tab, under **Assets**) adds pictures to the pack: PNG or BMP. An **Image** element then draws one. A picture laid out as 16 × 6 letters can be a font for text: choose it in the text's **Font**.

The note under **Assets** gives the pack's size as you go. An arena that requires a pack makes players download it as they enter, so keep a pack under the size the note suggests.
