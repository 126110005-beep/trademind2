export const THEME_KEY = "theme";

/** Runs before first paint so a saved choice never flashes the other theme. */
export const preferenceScript = `(function(){var d=document.documentElement;try{\nd.dataset.theme=localStorage.getItem(\"${THEME_KEY}\")===\"light\"?\"light\":\"dark\";\n}catch(e){d.dataset.theme=\"dark\"}})()`;
