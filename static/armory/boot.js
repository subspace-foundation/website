// My Armory's start (website#333): loaded before the ported Dare zone Armory (armory.js and its
// helpers in this folder). It answers the Dare page's API from the site service (api.js), and
// makes the Dare dropdowns (dropdown.js) upgrade only the selects the Armory marks with data-dd, as
// the Dare page's <body data-dropdowns="opt-in"> does, so this site's own controls stay as they are.
"use strict";
document.body.dataset.dropdowns = "opt-in";
window.DareArmoryApi.install(window);
