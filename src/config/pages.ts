// Périmètre des pages suivies. BTC est exclue formellement.
export interface PageConfig {
  code: string;
  nom: string;
  followersInitiaux: number;
  followersCibles: number;
  statut: 'actif' | 'en_attente_acces';
  url: string;
  /** Identifiant numérique Facebook. null = à résoudre via l'API à partir du nom d'utilisateur. */
  facebookPageId: string | null;
}

export const PAGES_PERIMETRE: readonly PageConfig[] = [
  { code: 'tetik-asako', nom: 'Tetik’asako', followersInitiaux: 2100, followersCibles: 6300, statut: 'en_attente_acces', url: 'https://web.facebook.com/profile.php?id=100067532443440', facebookPageId: '100067532443440' },
  { code: 'fanilon-mpandraharaha', nom: 'Fanilon’ny Mpandraharaha', followersInitiaux: 2300, followersCibles: 6900, statut: 'en_attente_acces', url: 'https://web.facebook.com/FaniloMpandraharaha', facebookPageId: null },
  { code: 'leadership-training-institute', nom: 'Leadership Training Institute', followersInitiaux: 20000, followersCibles: 40000, statut: 'en_attente_acces', url: 'https://web.facebook.com/profile.php?id=100068233783657', facebookPageId: '100068233783657' },
  { code: 'tanana-art-gallery', nom: 'Tanàna Art Gallery', followersInitiaux: 1800, followersCibles: 6300, statut: 'en_attente_acces', url: 'https://web.facebook.com/profile.php?id=100057105203790', facebookPageId: '100057105203790' },
  { code: 'tsidika', nom: 'Tsidika', followersInitiaux: 51000, followersCibles: 76500, statut: 'en_attente_acces', url: 'https://web.facebook.com/gazetytsidika', facebookPageId: null },
  { code: 'tatitra', nom: 'Tatitra', followersInitiaux: 26000, followersCibles: 39000, statut: 'en_attente_acces', url: 'https://web.facebook.com/profile.php?id=100064197696129', facebookPageId: '100064197696129' },
  { code: 'natiora-kely', nom: 'Natiora Kely', followersInitiaux: 1400, followersCibles: 6300, statut: 'actif', url: 'https://web.facebook.com/profile.php?id=100063752211696', facebookPageId: '100063752211696' },
];

// Liste d'exclusion : ces codes/noms ne doivent jamais être collectés, affichés, comptés ou proposés.
const EXCLUSIONS = ['btc'];

export function estExclue(codeOuNom: string): boolean {
  const normalise = codeOuNom.trim().toLowerCase();
  return EXCLUSIONS.some((e) => normalise === e || normalise.startsWith(e + ' ') || normalise.startsWith(e + '-'));
}

export function pagesAutorisees(): PageConfig[] {
  return PAGES_PERIMETRE.filter((p) => !estExclue(p.code) && !estExclue(p.nom));
}
