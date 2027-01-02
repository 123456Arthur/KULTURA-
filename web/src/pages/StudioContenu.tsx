// Atelier de texte : ce qui a fait réagir les publications de chaque page, et la rédaction assistée.
// Le studio visuel a été retiré : il produisait des images génériques, sans lien avec les résultats des pages.
import { AtelierTextes } from '../atelier/AtelierTextes';

export default function StudioContenu({ role = 'lecteur' }: { role?: string }) {
  return <AtelierTextes role={role} />;
}
