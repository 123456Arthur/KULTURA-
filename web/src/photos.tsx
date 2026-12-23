// Ajout de photos : redimensionnement en JPEG (3 Mo maximum, limite du serveur) et bouton réutilisable.
import { useRef, useState, type ChangeEvent } from 'react';
import { Camera } from 'lucide-react';
import { api } from './api';

const MAX_COTE = 1600;
const TAILLE_MAX_OCTETS = 3 * 1024 * 1024;

/** Redimensionne une capture et la convertit en JPEG (taille maximale 3 Mo, limite du serveur). */
export async function versJpeg(fichier: File): Promise<string> {
  const url = URL.createObjectURL(fichier);
  try {
    const img = await new Promise<HTMLImageElement>((ok, ko) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => ko(new Error('Ce fichier n’est pas une image lisible.'));
      i.src = url;
    });
    const echelle = Math.min(1, MAX_COTE / Math.max(img.naturalWidth, img.naturalHeight, 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * echelle));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * echelle));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Le traitement d’image n’est pas disponible dans ce navigateur.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const qualite of [0.86, 0.75, 0.6]) {
      const donnee = canvas.toDataURL('image/jpeg', qualite);
      if (donnee.length * 0.75 <= TAILLE_MAX_OCTETS) return donnee;
    }
    throw new Error('Image trop lourde, même compressée. Essayez une capture plus petite.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Seuls les éditeurs et les administrateurs peuvent ajouter ou remplacer une photo. */
export function peutEditer(role: string | undefined): boolean {
  return role === 'editeur' || role === 'administrateur';
}

/** Bouton « Ajouter une photo » : choisit un fichier (ou prend une photo sur téléphone), l'envoie, puis prévient le parent. */
export function AjoutPhoto({ chemin, libelle, onAjoutee, petit = false }: {
  chemin: string;
  libelle: string;
  onAjoutee?: () => void;
  petit?: boolean;
}) {
  const entree = useRef<HTMLInputElement>(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function quand(e: ChangeEvent<HTMLInputElement>) {
    const fichier = e.target.files?.[0];
    e.target.value = '';
    if (!fichier) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const image = await versJpeg(fichier);
      await api(chemin, { method: 'POST', body: JSON.stringify({ image }) });
      onAjoutee?.();
    } catch (err) {
      setErreur((err as Error).message);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <span className="ajout-photo">
      <button
        type="button"
        className={petit ? 'secondaire petit' : 'secondaire'}
        disabled={envoi}
        onClick={() => entree.current?.click()}
      >
        <Camera /> {envoi ? 'Envoi en cours…' : libelle}
      </button>
      <input ref={entree} type="file" accept="image/*" hidden onChange={quand} />
      {erreur && <span className="erreur">{erreur}</span>}
    </span>
  );
}
