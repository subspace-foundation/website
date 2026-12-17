// The LVZ studio page (/create/lvz/): mounts studio.js on [data-lvz-studio].
import { mount } from "./studio.js";

const root = document.querySelector("[data-lvz-studio]");
if (root) mount(root);
