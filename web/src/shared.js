// Constantes communes au générateur et au jeu.
export const CELL = 256;
/** jeu à distance : « hote » sur le PC qui dessine et filme (?flux), « tel » sur le téléphone qui affiche la vidéo (tel.html) ; vide sinon */
export const FLUX = typeof document === 'undefined' ? '' : new URLSearchParams(location.search).has('flux') ? 'hote' : (document.documentElement.dataset.flux ?? '');
/** téléphone ou tablette sans souris (?tactile pour l'essayer sur un ordinateur) : commandes tactiles */
export const TOUCH = typeof document !== 'undefined' && (!!FLUX || new URLSearchParams(location.search).has('tactile') || (matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches));
/** le téléphone dessine lui-même la ville : qualité et textures réduites. En flux vidéo, c'est le PC qui dessine, donc non. */
export const LITE = TOUCH && !FLUX;
export const TILE = 1024;            // tuile de ville lointaine
export const ORIGIN = { lon: 103.8510, lat: 1.2840 };
export const M_LAT = 110574;
export const M_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);
export const toLocal = (lon, lat) => [(lon - ORIGIN.lon) * M_LON, (lat - ORIGIN.lat) * M_LAT];

export const KIND = { low: 0, shophouse: 1, hdb: 2, condo: 3, glass: 4, office: 5, mall: 6, colonial: 7, house: 8, industrial: 9, carpark: 10, temple: 11, roof: 12, school: 13, construction: 14 };
export const G = { road: 0, service: 1, sidewalk: 2, path: 3, plaza: 4, grass: 5, park: 6, sand: 7, pitch: 8, court: 9, pool: 10, forest: 11, dirt: 12, water: 13, paved: 14, track: 15 };
export const PROP = { lamp: 0, signal: 1, busstop: 2, bench: 3, bin: 4, hydrant: 5, post: 6, bike: 7, lampHigh: 8 };

export const hash = (n) => { let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16; return (x >>> 0) / 4294967296; };
