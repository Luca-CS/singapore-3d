// Identifiants de matière partagés par les générateurs de géométrie et le shader unique du monde.
export const M = {
  asphalt: 0, service: 1, sidewalk: 2, path: 3, plaza: 4, grass: 5, forest: 6, sand: 7, court: 8, plaster: 9, rooftile: 10, concrete: 11, wood: 12, metal: 13, bark: 14, flatroof: 15, peranakan: 16, brick: 17,
  paint: 20, gloss: 21, marking: 22, glass: 23, facade: 24, curtain: 25, light: 26, louvre: 27, goods: 28, screen: 29, dark: 30, shopfront: 31, steel: 32,
};
// Styles de façade. bay × fh : trame en mètres ; w, h, sill : fenêtre en fraction de la trame ; d : retrait ; t : type
// t : 0 fenêtre percée, 1 coursive ouverte, 2 mur-rideau, 3 parking ouvert, 4 volets de shophouse, 5 balcons, 6 bardage
export const STYLES = [
  { bay: 3.4, fh: 3.4, w: 0.5, h: 0.46, sill: 0.3, d: 0.16, t: 0 },   // 0 petit immeuble
  { bay: 1.75, fh: 3.9, w: 0.56, h: 0.6, sill: 0.14, d: 0.14, t: 4 }, // 1 shophouse
  { bay: 3.3, fh: 2.8, w: 0.54, h: 0.46, sill: 0.33, d: 0.14, t: 0 }, // 2 HDB, côté fenêtres
  { bay: 4.2, fh: 3.1, w: 0.72, h: 0.7, sill: 0.08, d: 0.2, t: 5 },   // 3 condominium
  { bay: 1.6, fh: 4.0, w: 0.94, h: 0.8, sill: 0.1, d: 0.05, t: 2 },   // 4 tour de verre
  { bay: 3.2, fh: 3.6, w: 0.78, h: 0.52, sill: 0.26, d: 0.3, t: 0 },  // 5 bureaux
  { bay: 7.0, fh: 5.2, w: 0.9, h: 0.6, sill: 0.16, d: 0.12, t: 0 },   // 6 centre commercial
  { bay: 3.4, fh: 4.8, w: 0.4, h: 0.62, sill: 0.16, d: 0.3, t: 0 },   // 7 colonial
  { bay: 3.6, fh: 3.1, w: 0.52, h: 0.46, sill: 0.3, d: 0.14, t: 0 },  // 8 maison
  { bay: 6.0, fh: 4.8, w: 0.7, h: 0.2, sill: 0.62, d: 0.08, t: 6 },   // 9 industrie
  { bay: 8.0, fh: 3.0, w: 0.94, h: 0.5, sill: 0.4, d: 0.8, t: 3 },    // 10 parking à étages
  { bay: 3.6, fh: 5.0, w: 0.45, h: 0.5, sill: 0.25, d: 0.2, t: 0 },   // 11 lieu de culte
  { bay: 4.0, fh: 4.0, w: 0, h: 0, sill: 0, d: 0, t: 6 },             // 12 toit seul
  { bay: 4.0, fh: 3.8, w: 0.8, h: 0.42, sill: 0.34, d: 0.2, t: 0 },   // 13 école
  { bay: 5.0, fh: 3.4, w: 0.92, h: 0.84, sill: 0.02, d: 0.8, t: 3 },  // 14 chantier
  { bay: 3.3, fh: 2.8, w: 1.0, h: 0.52, sill: 0.42, d: 1.2, t: 1 },   // 15 HDB, côté coursive
  // Façades des tours réelles (towers.js). w > 1 : bandeau continu ; h > 1 : fente continue. t 7 : verre de bureau, 8 : panneaux du Pinnacle@Duxton
  { bay: 3.0, fh: 4.0, w: 3, h: 0.5, sill: 0.3, d: 0.4, t: 7 },       // 16 bandeaux
  { bay: 2.35, fh: 4.0, w: 0.54, h: 0.5, sill: 0.26, d: 0.35, t: 7 }, // 17 granit percé (UOB)
  { bay: 3.0, fh: 4.0, w: 0.8, h: 0.6, sill: 0.2, d: 0.9, t: 7 },     // 18 grille profonde (One Raffles Place)
  { bay: 2.8, fh: 3.9, w: 0.44, h: 3, sill: -1, d: 0.22, t: 7 },      // 19 fentes verticales
  { bay: 3.5, fh: 3.05, w: 0.78, h: 0.6, sill: 0.32, d: 1.1, t: 7 },  // 20 balcons du Stamford
  { bay: 1.55, fh: 2.95, w: 0.9, h: 0.8, sill: 0.1, d: 0.12, t: 8 },  // 21 Pinnacle@Duxton
  { bay: 4.4, fh: 4.6, w: 0.34, h: 0.58, sill: 0.2, d: 0.35, t: 0 },  // 22 pierre classique
  { bay: 2.35, fh: 4.0, w: 0.2, h: 0.4, sill: 0.3, d: 0.3, t: 7 },    // 23 couronnement presque plein
  { bay: 3.0, fh: 4.0, w: 3, h: 0.48, sill: 0.32, d: 0.15, t: 7 },    // 24 granit brun et rubans (Republic Plaza)
  { bay: 3.0, fh: 4.1, w: 3, h: 0.58, sill: 0.22, d: 0.25, t: 7 },    // 25 Capital Tower
];
/** couleurs de volets : le générateur et le shader lointain prennent la même, par son numéro */
export const SHUTTERS = [0x3f6b5c, 0x2f5068, 0x7a3b2c, 0x5b7f86, 0x8a6a3a, 0xe9e2d0, 0x2fa3a8, 0x2c5fa8, 0xc2447e, 0xb8352e, 0x3f8f4e, 0xe0b83a, 0x5f3f7d, 0x6fb0d8, 0xd9743a, 0x8fbf8a];
