export const themeStorageKey = "theme";

export const themeInitScript = `(function(){try{var t=localStorage.getItem('${themeStorageKey}');var d=t==='light'?false:t==='dark'?true:window.matchMedia('(prefers-color-scheme: dark)').matches;document.documentElement.classList.toggle('dark',d)}catch(e){}})()`;
