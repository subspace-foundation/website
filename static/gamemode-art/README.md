# Stock game-mode art

Pictures a game mode can show on screen or place on the map as LVZ images:

- timer digits, 0 to 9 and a colon, small (16×24) and large (32×48): `digit-s-*.bmp` and `digit-l-*.bmp`;
- countdowns, one frame a second, side by side: `countdown-10.bmp` (10 to 0), `countdown-5.bmp` and `countdown-go.bmp` (3, 2, 1, GO!);
- banners (256×56): GO!, VICTORY, DEFEAT, OVERTIME, FLAG TAKEN and GOAL!;
- team icons (24×24): a flag and a shield in red, blue, yellow and green;
- the Escort beacon, a map object: 20 frames of 64×64 side by side, 0.1 s each, turning once.

`index.js` lists each image with its size, what it is, its frames, and its LVZ image definition.

Each image is an 8-bit uncompressed BMP on pure black, which LVZ draws as see-through. Nothing
inside an image is pure black.

Everything here is drawn by `tools/make-gamemode-art.mjs`: the letters and digits from strokes
defined in the tool, and the icons and the beacon from small paths and gradients. No font, picture or game graphic is read.

These pictures are dedicated to the public domain under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/): use them for anything, with or
without credit.

`tests/gamemode/gamemode-art.test.mjs` checks that the committed files are exactly what the tool
writes. After changing a drawing, run `node tools/make-gamemode-art.mjs` and commit the result.
