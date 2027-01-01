// Bandeau du tableau de bord : où en sont les 7 pages par rapport au rythme requis, et la priorité du moment.
import { Link } from 'react-router-dom';
import { Flag } from 'lucide-react';
import { useDonnees } from '../ui';

type PlanResume = {
  code: string;
  nom: string;
  objectif: { requis: number | null; observe: number | null; verdict: string };
  leviers: { id: string; niveau: string; titre: string }[];
};

const fmt = (v: number) => v.toLocaleString('fr-FR', { maximumFractionDigits: 0 });

export function BandeauCap() {
  const { donnees } = useDonnees<{ plans: PlanResume[] }>('/objectifs');
  if (!donnees || donnees.plans.length === 0) return null;
  const plans = donnees.plans;
  const compte = (...v: string[]) => plans.filter((p) => v.includes(p.objectif.verdict)).length;
  const bons = compte('atteint', 'en_avance', 'dans_le_rythme');
  const accelerer = compte('a_accelerer');
  const retard = compte('en_retard');
  // Priorité : la page qui tient la plus petite part de son rythme requis.
  const enRetard = plans
    .filter((p) => p.objectif.requis && p.objectif.observe !== null)
    .map((p) => ({ p, r: (p.objectif.observe as number) / (p.objectif.requis as number) }))
    .sort((a, b) => a.r - b.r)[0];
  // Le premier levier concret (le constat de retard est déjà dit par le pourcentage).
  const levier = enRetard?.p.leviers.find((l) => l.niveau !== 'succes' && l.id !== 'rythme');

  return (
    <Link to="/cap" className="bandeau-cap">
      <span className="bandeau-cap-icone" aria-hidden="true"><Flag /></span>
      <span className="bandeau-cap-texte">
        <strong>Cap 2027</strong>
        <span>
          {bons} page{bons > 1 ? 's' : ''} dans le rythme · {accelerer} à accélérer · {retard} en retard
        </span>
        {enRetard && enRetard.r < 0.9 && (
          <span className="bandeau-cap-priorite">
            Priorité : {enRetard.p.nom}, {fmt(Math.max(0, enRetard.r) * 100)} % du rythme requis{levier ? ` — ${levier.titre.toLowerCase()}` : ''}
          </span>
        )}
      </span>
      <span className="bandeau-cap-lien">Voir le plan →</span>
    </Link>
  );
}
