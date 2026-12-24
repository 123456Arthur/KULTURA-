// Studio visuel : composition d’une image de publication (carré, portrait ou story).
// Tout se passe dans le navigateur : le visuel est dessiné sur un canevas, puis téléchargé en PNG.
// Rien n’est envoyé au serveur.
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Download, ImagePlus, X } from 'lucide-react';
import { ChoixPage, useChoixPage } from '../expert/ChoixPage';
import type { ExpertDonnees } from '../expert/types';
import { Entete, Erreur, useDonnees } from '../ui';

type Style = { id: string; nom: string; fond: string; texte: string; discret: string; bandes: [string, string, string] };
type Format = { id: string; nom: string; largeur: number; hauteur: number };

const STYLES: Style[] = [
  { id: 'sobre', nom: 'Sobre', fond: '#f4f5f2', texte: '#17201c', discret: '#4f5d56', bandes: ['#1f5c46', '#c2553a', '#e0a83f'] },
  { id: 'foret', nom: 'Forêt', fond: '#173f32', texte: '#ffffff', discret: '#c9d8cf', bandes: ['#2f7a57', '#e0a83f', '#c2553a'] },
  { id: 'terracotta', nom: 'Terracotta', fond: '#c2553a', texte: '#ffffff', discret: '#f6dcd2', bandes: ['#173f32', '#e0a83f', '#f4f5f2'] },
  { id: 'soleil', nom: 'Soleil', fond: '#e0a83f', texte: '#17201c', discret: '#4a3a12', bandes: ['#1f5c46', '#c2553a', '#17201c'] },
  { id: 'nuit', nom: 'Nuit', fond: '#1d2a24', texte: '#f4f5f2', discret: '#b9c6be', bandes: ['#e0a83f', '#c2553a', '#2f7a57'] },
  { id: 'papier', nom: 'Papier', fond: '#fbf8f1', texte: '#17201c', discret: '#6d7a73', bandes: ['#1f5c46', '#c2553a', '#e0a83f'] },
];

const FORMATS: Format[] = [
  { id: 'carre', nom: 'Carré · 1080 × 1080', largeur: 1080, hauteur: 1080 },
  { id: 'portrait', nom: 'Portrait · 1080 × 1350', largeur: 1080, hauteur: 1350 },
  { id: 'story', nom: 'Story · 1080 × 1920', largeur: 1080, hauteur: 1920 },
];

const TITRE_LIGNES_MAX = 5;
const SOUS_TITRE_LIGNES_MAX = 4;
const ASCENDANT = 0.72; // distance approximative entre la ligne de base et le haut des capitales

type Visuel = { titre: string; sous: string; mention: string; style: Style; format: Format; image: HTMLImageElement | null };
type Police = (taille: number) => string;

const policeTitre: Police = (t) => `600 ${t}px "Newsreader Variable", Georgia, serif`;
const policeSousTitre: Police = (t) => `500 ${t}px "Inter Variable", system-ui, sans-serif`;
const policeMention: Police = (t) => `700 ${t}px "Inter Variable", system-ui, sans-serif`;

const premiereLigne = (texte: string) => (texte.trim().split('\n')[0] ?? '').trim().slice(0, 70);

/** « #112233 » + opacité → rgba(…). */
function hexVers(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Espacement entre lettres du canevas (ignoré par les navigateurs anciens). */
function espacer(ctx: CanvasRenderingContext2D, px: number) {
  (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${px}px`;
}

/** Découpe un texte en lignes qui tiennent dans la largeur donnée. */
function decouper(ctx: CanvasRenderingContext2D, texte: string, largeur: number): string[] {
  const mots = texte.split(/\s+/).filter(Boolean);
  const lignes: string[] = [];
  let courante = '';
  for (const mot of mots) {
    const essai = courante ? `${courante} ${mot}` : mot;
    if (!courante || ctx.measureText(essai).width <= largeur) {
      courante = essai;
    } else {
      lignes.push(courante);
      courante = mot;
    }
  }
  if (courante) lignes.push(courante);
  return lignes;
}

/** Plus grande taille qui tient en `max` lignes ; sinon, la taille minimale avec une fin « … ». */
function ajuster(
  ctx: CanvasRenderingContext2D,
  texte: string,
  largeur: number,
  tailleMax: number,
  tailleMin: number,
  police: Police,
  max: number,
): { taille: number; lignes: string[] } {
  for (let t = tailleMax; t >= tailleMin; t -= 4) {
    ctx.font = police(t);
    const lignes = decouper(ctx, texte, largeur);
    if (lignes.length <= max && lignes.every((l) => ctx.measureText(l).width <= largeur)) {
      return { taille: t, lignes };
    }
  }
  ctx.font = police(tailleMin);
  const lignes = decouper(ctx, texte, largeur).slice(0, max);
  const fin = lignes.length - 1;
  if (fin >= 0) {
    let dernier = lignes[fin] ?? '';
    while (dernier.length > 1 && ctx.measureText(`${dernier}…`).width > largeur) dernier = dernier.slice(0, -1);
    lignes[fin] = `${dernier.trimEnd()}…`;
  }
  return { taille: tailleMin, lignes };
}

/** Dessine le visuel complet sur le canevas. `annule` interrompt un dessin devenu périmé. */
async function dessiner(canvas: HTMLCanvasElement, v: Visuel, annule: () => boolean): Promise<void> {
  const { largeur: W, hauteur: H } = v.format;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Attendre les polices pour que le rendu corresponde à la page ; sinon, polices de secours.
  try {
    await Promise.all([document.fonts.load(policeTitre(100)), document.fonts.load(policeSousTitre(40)), document.fonts.load(policeMention(24))]);
  } catch {
    // Polices indisponibles : le visuel reste dessiné avec les polices de secours.
  }
  if (annule()) return;

  const { style } = v;
  const marge = Math.round(W * 0.085);
  const large = W - marge * 2;

  // Fond : photo recadrée et voilée, ou couleur unie avec un halo discret.
  ctx.fillStyle = style.fond;
  ctx.fillRect(0, 0, W, H);
  if (v.image) {
    const echelle = Math.max(W / v.image.width, H / v.image.height);
    const w = v.image.width * echelle;
    const h = v.image.height * echelle;
    ctx.drawImage(v.image, (W - w) / 2, (H - h) / 2, w, h);
    const voile = ctx.createLinearGradient(0, 0, 0, H);
    voile.addColorStop(0, hexVers(style.fond, 0.45));
    voile.addColorStop(0.5, hexVers(style.fond, 0.85));
    voile.addColorStop(1, hexVers(style.fond, 0.97));
    ctx.fillStyle = voile;
    ctx.fillRect(0, 0, W, H);
  } else {
    const halo = ctx.createRadialGradient(W * 0.92, H * 0.04, 0, W * 0.92, H * 0.04, W * 0.75);
    halo.addColorStop(0, hexVers(style.bandes[0], 0.2));
    halo.addColorStop(1, hexVers(style.bandes[0], 0));
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, W, H);
  }

  // Mention en haut : nom de la page, capitales espacées.
  const tailleMention = Math.round(W * 0.024);
  ctx.font = policeMention(tailleMention);
  ctx.fillStyle = style.discret;
  espacer(ctx, Math.round(W * 0.005));
  ctx.fillText(v.mention.toUpperCase(), marge, marge + tailleMention * ASCENDANT, large);
  espacer(ctx, 0);

  // Titre et accroche, centrés verticalement dans la zone utile.
  const titre = ajuster(ctx, v.titre.trim() || 'Votre titre', large, Math.round(W * 0.095), Math.round(W * 0.045), policeTitre, TITRE_LIGNES_MAX);
  const texteSous = v.sous.trim();
  const sous = texteSous
    ? ajuster(ctx, texteSous, large, Math.round(W * 0.038), Math.round(W * 0.024), policeSousTitre, SOUS_TITRE_LIGNES_MAX)
    : null;

  const regleH = Math.max(6, Math.round(H * 0.006));
  const regleL = Math.round(W * 0.09);
  const espaceRegle = Math.round(H * 0.03);
  const espaceTitreSous = Math.round(H * 0.035);
  const lhTitre = titre.taille * 1.08;
  const lhSous = sous ? sous.taille * 1.42 : 0;
  const bande = Math.max(10, Math.round(H * 0.012));
  const bloc =
    regleH +
    espaceRegle +
    ASCENDANT * titre.taille +
    (titre.lignes.length - 1) * lhTitre +
    (sous ? espaceTitreSous + ASCENDANT * sous.taille + (sous.lignes.length - 1) * lhSous : 0);
  const zoneHaute = marge * 2.6;
  const zoneBasse = H - marge * 1.8 - bande;
  const debut = zoneHaute + Math.max(0, (zoneBasse - zoneHaute - bloc) / 2);

  ctx.fillStyle = style.bandes[1];
  ctx.fillRect(marge, debut, regleL, regleH);

  let base = debut + regleH + espaceRegle + ASCENDANT * titre.taille;
  ctx.font = policeTitre(titre.taille);
  ctx.fillStyle = style.texte;
  for (const ligne of titre.lignes) {
    ctx.fillText(ligne, marge, base);
    base += lhTitre;
  }
  base -= lhTitre;

  if (sous) {
    let y = base + espaceTitreSous + ASCENDANT * sous.taille;
    ctx.font = policeSousTitre(sous.taille);
    ctx.fillStyle = style.discret;
    for (const ligne of sous.lignes) {
      ctx.fillText(ligne, marge, y);
      y += lhSous;
    }
  }

  // Bandeau en trois tiers, aux trois couleurs de la charte.
  style.bandes.forEach((couleur, i) => {
    ctx.fillStyle = couleur;
    ctx.fillRect(Math.round((W * i) / 3), H - bande, Math.ceil(W / 3), bande);
  });
}

const nomFichier = (v: Visuel) =>
  `visuel-${(v.titre || v.mention || 'publication')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'publication'}-${v.format.id}.png`;

export default function Studio() {
  const { liste, code, pages, choisir } = useChoixPage();
  const expert = useDonnees<ExpertDonnees>(code ? `/pages/${encodeURIComponent(code)}/expert` : null);
  const d = expert.donnees;
  const canevas = useRef<HTMLCanvasElement>(null);
  const [styleId, setStyleId] = useState('sobre');
  const [formatId, setFormatId] = useState('carre');
  const [titre, setTitre] = useState('');
  const [sous, setSous] = useState('');
  const [mention, setMention] = useState('');
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [erreurImage, setErreurImage] = useState<string | null>(null);
  const [enregistrement, setEnregistrement] = useState(false);

  const style = STYLES.find((s) => s.id === styleId) ?? STYLES[0];
  const format = FORMATS.find((f) => f.id === formatId) ?? FORMATS[0];
  const visuel: Visuel = { titre, sous, mention: mention.trim() || d?.page.nom || '', style, format, image };

  useEffect(() => {
    const c = canevas.current;
    if (!c) return;
    let annule = false;
    dessiner(c, visuel, () => annule).catch(() => undefined);
    return () => {
      annule = true;
    };
    // Le dessin ne dépend que de ces valeurs ; l’objet visuel est recréé à chaque rendu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [titre, sous, visuel.mention, styleId, formatId, image]);

  function choisirPhoto(e: ChangeEvent<HTMLInputElement>) {
    const fichier = e.target.files?.[0];
    e.target.value = '';
    if (!fichier) return;
    if (!/^image\/(jpeg|png|webp)$/.test(fichier.type)) {
      setErreurImage('Image invalide : JPEG, PNG ou WebP attendu.');
      return;
    }
    if (fichier.size > 15 * 1024 * 1024) {
      setErreurImage('Image trop lourde : 15 Mo maximum.');
      return;
    }
    const url = URL.createObjectURL(fichier);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      setErreurImage(null);
      setImage(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setErreurImage('Cette image ne peut pas être lue.');
    };
    img.src = url;
  }

  function telecharger() {
    const c = canevas.current;
    if (!c) return;
    setEnregistrement(true);
    c.toBlob(
      (blob) => {
        setEnregistrement(false);
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const lien = document.createElement('a');
        lien.href = url;
        lien.download = nomFichier(visuel);
        document.body.appendChild(lien);
        lien.click();
        lien.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      'image/png',
    );
  }

  return (
    <>
      <Entete
        eyebrow="Studio visuel"
        titre="Créez une image de publication en quelques secondes"
        sous="Titre, accroche, photo de fond et style : le visuel se dessine au fur et à mesure, puis se télécharge en PNG. Rien n’est envoyé au serveur."
      />
      {liste.length > 0 && <ChoixPage liste={liste} code={code} onChoisir={choisir} />}
      {pages.erreur && <Erreur texte={pages.erreur} />}

      <div className="studio">
        <section className="carte studio-commandes" aria-label="Réglages du visuel">
          <label className="champ">
            <span className="champ-etiquette">Titre</span>
            <input value={titre} onChange={(e) => setTitre(e.target.value)} maxLength={140} placeholder="Le message principal" />
          </label>

          <label className="champ">
            <span className="champ-etiquette">Accroche</span>
            <textarea
              value={sous}
              onChange={(e) => setSous(e.target.value)}
              maxLength={220}
              rows={3}
              placeholder="Une phrase qui donne envie de lire."
            />
          </label>

          <label className="champ">
            <span className="champ-etiquette">Mention</span>
            <input
              value={mention}
              onChange={(e) => setMention(e.target.value)}
              maxLength={60}
              placeholder={d?.page.nom ?? 'Nom de la page'}
            />
          </label>

          {d && d.top.length > 0 && (
            <div className="inspi">
              <p className="champ-etiquette">Titres inspirés de vos meilleures publications</p>
              <div className="inspi-liste">
                {d.top.slice(0, 3).map((t) => {
                  const debut = premiereLigne(t.publication.texte);
                  return (
                    <button key={t.publication.id} type="button" className="chip" disabled={!debut} onClick={() => setTitre(debut)}>
                      #{t.rang} · {debut || 'Publication sans texte'}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <p className="champ-etiquette">Style</p>
            <div className="styles-grille" role="group" aria-label="Style du visuel">
              {STYLES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="style-option"
                  aria-pressed={s.id === styleId}
                  onClick={() => setStyleId(s.id)}
                >
                  <span className="style-apercu" style={{ background: s.fond, color: s.texte }} aria-hidden="true">
                    <span className="style-apercu-titre">Aa</span>
                    <span className="style-apercu-bandes">
                      {s.bandes.map((c) => (
                        <i key={c} style={{ background: c }} />
                      ))}
                    </span>
                  </span>
                  {s.nom}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="champ-etiquette">Format</p>
            <div className="segments" role="group" aria-label="Format du visuel">
              {FORMATS.map((f) => (
                <button key={f.id} type="button" className="segment" aria-pressed={f.id === formatId} onClick={() => setFormatId(f.id)}>
                  {f.nom}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="champ-etiquette">Photo de fond (facultatif)</p>
            {image ? (
              <button type="button" className="chip" onClick={() => setImage(null)}>
                <X aria-hidden="true" /> Retirer la photo
              </button>
            ) : (
              <label className="chip studio-photo">
                <ImagePlus aria-hidden="true" /> Ajouter une photo
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={choisirPhoto} className="studio-fichier" />
              </label>
            )}
            {erreurImage && <p className="erreur">{erreurImage}</p>}
          </div>
        </section>

        <aside className="carte studio-apercu" aria-label="Aperçu du visuel">
          <div className="toile">
            <canvas
              ref={canevas}
              className="studio-canevas"
              role="img"
              aria-label={`Aperçu du visuel${titre ? ` : ${titre}` : ''}`}
              style={{ width: `min(100%, calc(62vh * ${format.largeur} / ${format.hauteur}))` }}
            />
          </div>
          <p className="discret studio-legende">{format.nom} · PNG</p>
          <button type="button" className="studio-telecharger" onClick={telecharger} disabled={enregistrement}>
            <Download aria-hidden="true" /> Télécharger le visuel
          </button>
        </aside>
      </div>
    </>
  );
}
