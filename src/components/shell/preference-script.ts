export const THEME_KEY = "theme";
export const SIDEBAR_KEY = "sidebar";

/** Runs before first paint so a saved choice never flashes the other theme. */
export const preferenceScript = `(function(){var d=document.documentElement;try{
d.dataset.theme=localStorage.getItem("${THEME_KEY}")==="light"?"light":"dark";
if(localStorage.getItem("${SIDEBAR_KEY}")==="collapsed")d.dataset.sidebar="collapsed";
}catch(e){d.dataset.theme="dark"}})()`;
